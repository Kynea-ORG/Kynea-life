-- =============================================================================
-- 105 — RPC transaccional para sincronizar class_styles (KYN-23)
-- =============================================================================
-- Reemplaza el flujo no atómico en updateClassFromForm (degradar is_main,
-- upsert de estilos y delete de obsoletos en llamadas separadas) por una única
-- transacción en Postgres.
--
-- Garantías:
--  1. Bloquea la fila de la clase con SELECT ... FOR UPDATE para serializar
--     ediciones concurrentes sobre sus estilos.
--  2. Valida autorización: requiere usuario autenticado (auth.uid() IS NOT NULL)
--     que sea dueño real de la clase (teacher_id IS NOT NULL AND teacher_id =
--     auth.uid()) o administrador (public.is_admin(), para modo Superusuario).
--     Un usuario no admin nunca puede mutar una clase con teacher_id IS NULL.
--  3. Realiza atómicamente el swap de class_styles respetando el índice único
--     parcial class_styles_one_main_per_class_idx (migración 103):
--       a) Degrada is_main = false en el estilo principal anterior si cambia.
--       b) Inserta/actualiza los estilos seleccionados marcando exactamente el
--          nuevo principal con is_main = true.
--       c) Elimina solo estilos obsoletos cuyo dance_styles.deleted_at IS NULL,
--          preservando estilos archivados (soft-deleted).
--  4. Verifica que, habiendo estilos seleccionados, la clase quede con
--     exactamente un is_main = true; cualquier fallo revierte la transacción
--     completa.
--  5. SECURITY DEFINER con search_path fijo, revocada a PUBLIC y anon, y
--     concedida únicamente a authenticated.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.sync_class_styles(
  p_class_id      uuid,
  p_style_ids     integer[],
  p_main_style_id integer DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid           uuid;
  v_class         record;
  v_style_ids     smallint[];
  v_main_style_id smallint;
  v_main_count    integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para modificar los estilos de la clase.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Serializar ediciones concurrentes de la misma clase.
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
    public.is_admin()
    OR (v_class.teacher_id IS NOT NULL AND v_class.teacher_id = v_uid)
  ) THEN
    RAISE EXCEPTION 'No tienes permiso para modificar los estilos de esta clase.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Deduplicar preservando el orden original de selección y descartando NULLs.
  SELECT COALESCE(
    array_agg(s::smallint ORDER BY first_ord),
    ARRAY[]::smallint[]
  )
    INTO v_style_ids
    FROM (
      SELECT s, MIN(ord) AS first_ord
        FROM unnest(COALESCE(p_style_ids, ARRAY[]::integer[])) WITH ORDINALITY AS t(s, ord)
       WHERE s IS NOT NULL
       GROUP BY s
    ) dedup;

  -- Borrador sin estilos activos seleccionados: no tocar estilos actuales.
  IF cardinality(v_style_ids) = 0 THEN
    RETURN;
  END IF;

  IF p_main_style_id IS NOT NULL AND p_main_style_id::smallint = ANY(v_style_ids) THEN
    v_main_style_id := p_main_style_id::smallint;
  ELSE
    v_main_style_id := v_style_ids[1];
  END IF;

  -- 1. Degradar cualquier is_main anterior diferente al nuevo para respetar
  --    class_styles_one_main_per_class_idx antes del upsert.
  UPDATE public.class_styles
     SET is_main = false
   WHERE class_id = p_class_id
     AND is_main = true
     AND style_id <> v_main_style_id;

  -- 2. Upsert de los estilos seleccionados con el nuevo is_main.
  INSERT INTO public.class_styles (class_id, style_id, is_main)
  SELECT p_class_id, s, (s = v_main_style_id)
    FROM unnest(v_style_ids) AS s
  ON CONFLICT (class_id, style_id)
  DO UPDATE SET is_main = EXCLUDED.is_main;

  -- 3. Eliminar solo estilos activos obsoletos (preserva dance_styles archivados).
  DELETE FROM public.class_styles cs
   USING public.dance_styles ds
   WHERE cs.class_id = p_class_id
     AND cs.style_id = ds.id
     AND ds.deleted_at IS NULL
     AND NOT (cs.style_id = ANY(v_style_ids));

  -- 4. Invariante: debe quedar exactamente un estilo principal.
  SELECT COUNT(*)
    INTO v_main_count
    FROM public.class_styles
   WHERE class_id = p_class_id
     AND is_main = true;

  IF v_main_count <> 1 THEN
    RAISE EXCEPTION 'La clase debe quedar con exactamente un estilo principal (actual: %).', v_main_count
      USING ERRCODE = 'data_exception';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_class_styles(uuid, integer[], integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_class_styles(uuid, integer[], integer)
  TO authenticated;
