-- =============================================================================
-- 107 — RPC transaccional para actualización atómica de clases
-- =============================================================================
-- Reemplaza el flujo no atómico en updateClassFromForm (UPDATE en `classes`
-- seguido de llamadas independientes a `sync_class_styles`, upsert/delete en
-- `class_schedules` y upsert/delete en `class_access`) por una única
-- transacción en PostgreSQL.
--
-- Garantías:
--  1. SECURITY INVOKER + search_path fijo (`pg_catalog, public`):
--     - Todas las políticas RLS de `classes`, `class_schedules` y `class_access`
--       se ejecutan como el invocador real (`authenticated`).
--     - El trigger `classes_01_protect_internal_columns` (migración 100) ve
--       `current_user = 'authenticated'` (nunca hace bypass de `postgres`),
--       manteniendo intactos los guards de columnas internas, `venue_id` y
--       feature flag `bookings`, así como `classes_guard_bookings_trg` y
--       `classes_keep_available_spots_trg`.
--  2. Bloquea la fila de `classes` con `SELECT ... FOR UPDATE` para serializar
--     ediciones concurrentes.
--  3. Valida autenticación (`auth.uid() IS NOT NULL`), autorización explícita
--     (dueño real con `teacher_id IS NOT NULL` o `public.is_admin()`), allowlist
--     de columnas editables (separando columnas exclusivas de superusuario) y
--     formato de `p_updates` / `p_schedules`.
--  4. Ejecuta atómicamente en una sola transacción:
--       a) `UPDATE public.classes` (solo columnas presentes en `p_updates`).
--       b) `public.sync_class_styles` (preservando `dance_styles` con
--          `deleted_at IS NOT NULL` e invariante de exactamente un `is_main`).
--       c) Sincronización de `public.class_schedules` (upsert de nuevos y
--          delete de obsoletos sin desajuste de formato `HH:MM` vs `HH:MM:SS`).
--       d) Sincronización de `public.class_access` (upsert si hay enlace o
--          delete si está vacío / presencial).
--     Si cualquiera falla (FK, CHECK, RLS, trigger), PostgreSQL revierte la
--     transacción completa sin dejar `classes` parcialmente guardada.
--  5. Revocada a PUBLIC y anon; concedida únicamente a authenticated.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.update_class_atomic(
  p_class_id      uuid,
  p_updates       jsonb,
  p_style_ids     integer[] DEFAULT NULL,
  p_main_style_id integer   DEFAULT NULL,
  p_schedules     jsonb     DEFAULT '[]'::jsonb,
  p_sync_access   boolean   DEFAULT true,
  p_access_link   text      DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid           uuid;
  v_is_admin      boolean;
  v_class         record;
  v_bad_key       text;
  v_access_link   text;
  v_elem          jsonb;

  c_teacher_keys  constant text[] := ARRAY[
    'type', 'title', 'slug', 'level_id', 'venue_id',
    'short_description', 'full_description', 'recurrence',
    'start_date', 'end_date', 'price_type', 'price', 'offer_price',
    'currency', 'max_spots', 'available_spots', 'modality', 'platform',
    'footwear', 'requirements', 'clothing', 'age_group', 'to_bring',
    'contact_mode', 'booking_mode', 'cancellation_policy',
    'reminder_hours_before', 'status', 'cover_image',
    'cover_image_position', 'cover_image_zoom', 'published_at'
  ];
  c_superuser_keys constant text[] := ARRAY[
    'teacher_id', 'external_organizer_name', 'external_info_url',
    'external_whatsapp', 'external_instagram'
  ];
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para editar esta clase.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_is_admin := public.is_admin();

  IF p_updates IS NULL OR jsonb_typeof(p_updates) <> 'object' THEN
    RAISE EXCEPTION 'Los datos de actualización de la clase son inválidos.'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_schedules IS NULL OR jsonb_typeof(p_schedules) <> 'array' THEN
    RAISE EXCEPTION 'El formato de los horarios es inválido.'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Validar allowlist de columnas antes de tocar la tabla.
  IF NOT v_is_admin THEN
    SELECT k INTO v_bad_key
      FROM jsonb_object_keys(p_updates) AS k
     WHERE k = ANY(c_superuser_keys)
     LIMIT 1;
    IF v_bad_key IS NOT NULL THEN
      RAISE EXCEPTION 'No tienes permiso para modificar la columna %.', v_bad_key
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  SELECT k INTO v_bad_key
    FROM jsonb_object_keys(p_updates) AS k
   WHERE NOT (k = ANY(c_teacher_keys) OR k = ANY(c_superuser_keys))
   LIMIT 1;
  IF v_bad_key IS NOT NULL THEN
    RAISE EXCEPTION 'Columna no permitida en actualización de clase: %.', v_bad_key
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_updates ? 'status'
     AND (p_updates->>'status' IS NULL OR p_updates->>'status' NOT IN ('draft', 'published', 'archived')) THEN
    RAISE EXCEPTION 'Estado de clase inválido.'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Validar estructura de cada horario antes de escribir.
  FOR v_elem IN SELECT value FROM jsonb_array_elements(p_schedules)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR NOT (v_elem ? 'day_of_week' AND v_elem ? 'start_time' AND v_elem ? 'end_time')
       OR jsonb_typeof(v_elem->'day_of_week') <> 'number'
       OR jsonb_typeof(v_elem->'start_time') <> 'string'
       OR jsonb_typeof(v_elem->'end_time') <> 'string' THEN
      RAISE EXCEPTION 'El formato de los horarios es inválido.'
        USING ERRCODE = 'invalid_parameter_value';
    END IF;
  END LOOP;

  -- Serializar ediciones concurrentes sobre la clase.
  SELECT c.id, c.teacher_id
    INTO v_class
    FROM public.classes c
   WHERE c.id = p_class_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clase no encontrada.'
      USING ERRCODE = 'no_data_found';
  END IF;

  -- Autorización: dueño real (nunca teacher_id IS NULL) o admin (modo Superusuario).
  IF NOT (
    v_is_admin
    OR (v_class.teacher_id IS NOT NULL AND v_class.teacher_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para editar esta clase.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- 1. Actualizar public.classes (solo las claves presentes en p_updates).
  UPDATE public.classes
     SET type = CASE
           WHEN p_updates ? 'type' THEN p_updates->>'type'
           ELSE type
         END,
         title = CASE
           WHEN p_updates ? 'title' THEN p_updates->>'title'
           ELSE title
         END,
         slug = CASE
           WHEN p_updates ? 'slug' THEN p_updates->>'slug'
           ELSE slug
         END,
         level_id = CASE
           WHEN p_updates ? 'level_id' THEN
             CASE WHEN jsonb_typeof(p_updates->'level_id') = 'null' THEN NULL
                  ELSE (p_updates->>'level_id')::smallint END
           ELSE level_id
         END,
         venue_id = CASE
           WHEN p_updates ? 'venue_id' THEN
             CASE WHEN jsonb_typeof(p_updates->'venue_id') = 'null' THEN NULL
                  ELSE (p_updates->>'venue_id')::uuid END
           ELSE venue_id
         END,
         short_description = CASE
           WHEN p_updates ? 'short_description' THEN p_updates->>'short_description'
           ELSE short_description
         END,
         full_description = CASE
           WHEN p_updates ? 'full_description' THEN p_updates->>'full_description'
           ELSE full_description
         END,
         recurrence = CASE
           WHEN p_updates ? 'recurrence' THEN p_updates->>'recurrence'
           ELSE recurrence
         END,
         start_date = CASE
           WHEN p_updates ? 'start_date' THEN
             CASE WHEN jsonb_typeof(p_updates->'start_date') = 'null' THEN NULL
                  ELSE (p_updates->>'start_date')::date END
           ELSE start_date
         END,
         end_date = CASE
           WHEN p_updates ? 'end_date' THEN
             CASE WHEN jsonb_typeof(p_updates->'end_date') = 'null' THEN NULL
                  ELSE (p_updates->>'end_date')::date END
           ELSE end_date
         END,
         price_type = CASE
           WHEN p_updates ? 'price_type' THEN p_updates->>'price_type'
           ELSE price_type
         END,
         price = CASE
           WHEN p_updates ? 'price' THEN (p_updates->>'price')::numeric(10,2)
           ELSE price
         END,
         offer_price = CASE
           WHEN p_updates ? 'offer_price' THEN
             CASE WHEN jsonb_typeof(p_updates->'offer_price') = 'null' THEN NULL
                  ELSE (p_updates->>'offer_price')::numeric(10,2) END
           ELSE offer_price
         END,
         currency = CASE
           WHEN p_updates ? 'currency' THEN p_updates->>'currency'
           ELSE currency
         END,
         max_spots = CASE
           WHEN p_updates ? 'max_spots' THEN
             CASE WHEN jsonb_typeof(p_updates->'max_spots') = 'null' THEN NULL
                  ELSE (p_updates->>'max_spots')::integer END
           ELSE max_spots
         END,
         available_spots = CASE
           WHEN p_updates ? 'available_spots' THEN
             CASE WHEN jsonb_typeof(p_updates->'available_spots') = 'null' THEN NULL
                  ELSE (p_updates->>'available_spots')::integer END
           ELSE available_spots
         END,
         modality = CASE
           WHEN p_updates ? 'modality' THEN p_updates->>'modality'
           ELSE modality
         END,
         platform = CASE
           WHEN p_updates ? 'platform' THEN p_updates->>'platform'
           ELSE platform
         END,
         footwear = CASE
           WHEN p_updates ? 'footwear' THEN
             CASE WHEN jsonb_typeof(p_updates->'footwear') = 'null' THEN NULL
                  ELSE ARRAY(SELECT jsonb_array_elements_text(p_updates->'footwear')) END
           ELSE footwear
         END,
         requirements = CASE
           WHEN p_updates ? 'requirements' THEN
             CASE WHEN jsonb_typeof(p_updates->'requirements') = 'null' THEN NULL
                  ELSE ARRAY(SELECT jsonb_array_elements_text(p_updates->'requirements')) END
           ELSE requirements
         END,
         clothing = CASE
           WHEN p_updates ? 'clothing' THEN p_updates->>'clothing'
           ELSE clothing
         END,
         age_group = CASE
           WHEN p_updates ? 'age_group' THEN p_updates->>'age_group'
           ELSE age_group
         END,
         to_bring = CASE
           WHEN p_updates ? 'to_bring' THEN
             CASE WHEN jsonb_typeof(p_updates->'to_bring') = 'null' THEN '{}'::text[]
                  ELSE ARRAY(SELECT jsonb_array_elements_text(p_updates->'to_bring')) END
           ELSE to_bring
         END,
         contact_mode = CASE
           WHEN p_updates ? 'contact_mode' THEN p_updates->>'contact_mode'
           ELSE contact_mode
         END,
         booking_mode = CASE
           WHEN p_updates ? 'booking_mode' THEN p_updates->>'booking_mode'
           ELSE booking_mode
         END,
         cancellation_policy = CASE
           WHEN p_updates ? 'cancellation_policy' THEN p_updates->>'cancellation_policy'
           ELSE cancellation_policy
         END,
         reminder_hours_before = CASE
           WHEN p_updates ? 'reminder_hours_before' THEN
             CASE WHEN jsonb_typeof(p_updates->'reminder_hours_before') = 'null' THEN reminder_hours_before
                  ELSE (p_updates->>'reminder_hours_before')::smallint END
           ELSE reminder_hours_before
         END,
         status = CASE
           WHEN p_updates ? 'status' THEN p_updates->>'status'
           ELSE status
         END,
         cover_image = CASE
           WHEN p_updates ? 'cover_image' THEN p_updates->>'cover_image'
           ELSE cover_image
         END,
         cover_image_position = CASE
           WHEN p_updates ? 'cover_image_position' THEN p_updates->>'cover_image_position'
           ELSE cover_image_position
         END,
         cover_image_zoom = CASE
           WHEN p_updates ? 'cover_image_zoom' THEN (p_updates->>'cover_image_zoom')::numeric
           ELSE cover_image_zoom
         END,
         published_at = CASE
           WHEN p_updates ? 'published_at' THEN
             CASE WHEN jsonb_typeof(p_updates->'published_at') = 'null' THEN NULL
                  ELSE (p_updates->>'published_at')::timestamptz END
           ELSE published_at
         END,
         teacher_id = CASE
           WHEN v_is_admin AND p_updates ? 'teacher_id' THEN
             CASE WHEN jsonb_typeof(p_updates->'teacher_id') = 'null' THEN NULL
                  ELSE (p_updates->>'teacher_id')::uuid END
           ELSE teacher_id
         END,
         external_organizer_name = CASE
           WHEN v_is_admin AND p_updates ? 'external_organizer_name' THEN p_updates->>'external_organizer_name'
           ELSE external_organizer_name
         END,
         external_info_url = CASE
           WHEN v_is_admin AND p_updates ? 'external_info_url' THEN p_updates->>'external_info_url'
           ELSE external_info_url
         END,
         external_whatsapp = CASE
           WHEN v_is_admin AND p_updates ? 'external_whatsapp' THEN p_updates->>'external_whatsapp'
           ELSE external_whatsapp
         END,
         external_instagram = CASE
           WHEN v_is_admin AND p_updates ? 'external_instagram' THEN p_updates->>'external_instagram'
           ELSE external_instagram
         END
   WHERE id = p_class_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tienes permiso para editar esta clase.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- 2. Sincronizar class_styles atómicamente (preserva dance_styles archivados).
  IF p_style_ids IS NOT NULL THEN
    PERFORM public.sync_class_styles(p_class_id, p_style_ids, p_main_style_id);
  END IF;

  -- 3. Sincronizar class_schedules: upsert de horarios nuevos y borrado de obsoletos.
  INSERT INTO public.class_schedules (class_id, day_of_week, start_time, end_time)
  SELECT DISTINCT
    p_class_id,
    (elem->>'day_of_week')::smallint,
    (elem->>'start_time')::time,
    (elem->>'end_time')::time
  FROM jsonb_array_elements(p_schedules) AS elem
  ON CONFLICT (class_id, day_of_week, start_time, end_time) DO NOTHING;

  DELETE FROM public.class_schedules cs
   WHERE cs.class_id = p_class_id
     AND NOT EXISTS (
       SELECT 1
         FROM jsonb_array_elements(p_schedules) AS elem
        WHERE cs.day_of_week = (elem->>'day_of_week')::smallint
          AND cs.start_time  = (elem->>'start_time')::time
          AND cs.end_time    = (elem->>'end_time')::time
     );

  -- 4. Sincronizar class_access (enlace online privado o borrado si presencial/vacío).
  IF p_sync_access THEN
    v_access_link := NULLIF(btrim(COALESCE(p_access_link, '')), '');
    IF v_access_link IS NOT NULL THEN
      INSERT INTO public.class_access (class_id, access_link)
      VALUES (p_class_id, v_access_link)
      ON CONFLICT (class_id)
      DO UPDATE SET access_link = EXCLUDED.access_link;
    ELSE
      DELETE FROM public.class_access
       WHERE class_id = p_class_id;
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_class_atomic(uuid, jsonb, integer[], integer, jsonb, boolean, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_class_atomic(uuid, jsonb, integer[], integer, jsonb, boolean, text)
  TO authenticated;
