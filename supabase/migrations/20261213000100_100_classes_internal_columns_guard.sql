-- ── 100. CLASSES — GUARD DE COLUMNAS INTERNAS EN INSERT Y UPDATE (KYN-18) ────
-- La migración 79 protegía columnas internas solo en `BEFORE UPDATE` y dejaba
-- fuera `contacts_count`, `saved_count`, `embedding`, `access_link` y
-- `available_spots`. Vía PostgREST directo un profesor/academia podía:
--   1) Insertar contadores (`views_count`, `contacts_count`, `saved_count`),
--      `embedding`, `auto_published_at`, `auto_publish_error` o `access_link`
--      arbitrarios.
--   2) Asociar un `venue_id` perteneciente a otra academia o a un organizador
--      externo (`owner_id IS NULL`).
--   3) Activar `booking_mode <> 'none'` sin tener habilitado el feature flag
--      `bookings`.
--   4) Modificar `contacts_count`, `saved_count`, `embedding`, `access_link` o
--      `available_spots` en `UPDATE`.
--
-- Decisiones de diseño y compatibilidad con flujos legítimos:
-- - La función se mantiene `SECURITY INVOKER` (igual que migración 79) para
--   que `current_user` refleje al invocador real:
--     · `postgres`/`service_role`/`supabase_admin` (pg_cron, RPCs y triggers
--       `SECURITY DEFINER` como `increment_class_views`,
--       `increment_class_contacts`, `sync_class_saved_count`,
--       `sync_class_available_spots`, `publish_due_series_copies`,
--       `admin_revoke_bookings_access`) hacen bypass directo.
--     · `public.is_admin()` (modo Superusuario y panel admin) hace bypass
--       directo.
--     · Para usuarios `authenticated` se invoca `public.has_feature_flag('bookings', auth.uid())`
--       (en migración 97 `_has_feature_flag` está revocada para `authenticated`,
--       mientras que `has_feature_flag` es `SECURITY DEFINER`, está concedida a
--       `authenticated` y delega en `_has_feature_flag` para `auth.uid()`).
-- - Orden de triggers `BEFORE` en `public.classes` (alfabético en PostgreSQL):
--   Se nombra `classes_01_protect_internal_columns` para que corra ANTES de
--   `classes_guard_bookings_trg` y `classes_keep_available_spots_trg` (mig. 84).
--   Así, cuando un profesor edita `max_spots` en una clase con reservas
--   (`booking_mode IN ('class', 'session')`), `updateClassFromForm` no envía
--   `available_spots`, este guard valida que el cliente no lo alteró, y recién
--   después `classes_keep_available_spots_trg` recalcula `NEW.available_spots`.
--   Cuando `NEW.booking_mode = 'none'`, `buildClassColumns` envía
--   `available_spots = max_spots`, por lo que se permite solo esa igualdad.
-- - En `UPDATE`, `booking_mode <> 'none'` solo exige el flag cuando cambia
--   `booking_mode` (`NEW.booking_mode IS DISTINCT FROM OLD.booking_mode`),
--   respetando `updateClassFromForm` (`lib/classes/actions.ts`) que preserva el
--   `booking_mode` previo para no bloquear ediciones de clases existentes si el
--   flag se desactiva temporalmente.
-- - `auto_publish_at` en `INSERT`: se conserva tal como lo envía el usuario
--   (la RLS `classes_insert` ya limita a `teacher_id = auth.uid()`) para no
--   romper `createSeriesCopies` (`lib/classes/seriesCopies.ts`). La frontera de
--   seguridad real al publicar es `protect_class_publish()` (mig. 67), por la
--   que pasa `publish_due_series_copies()` al cambiar `status` a `'published'`.
--   En cambio, las salidas del cron (`auto_published_at`, `auto_publish_error`)
--   sí se fuerzan a `NULL` en `INSERT`, y en `UPDATE` sigue bloqueado fijar un
--   `auto_publish_at` no nulo (solo se permite limpiarlo a `NULL` en
--   `cancelAutoPublish`).

CREATE OR REPLACE FUNCTION public.protect_class_internal_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_check_booking_flag boolean := false;
  v_check_venue_owner  boolean := false;
BEGIN
  -- Bypass para admins/superuser y procesos internos / service_role.
  IF public.is_admin()
     OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  -- ── 1. Reglas específicas de INSERT: sanitizar columnas internas a 0/NULL ──
  IF TG_OP = 'INSERT' THEN
    NEW.views_count             := 0;
    NEW.contacts_count          := 0;
    NEW.saved_count             := 0;
    NEW.embedding               := NULL;
    NEW.auto_published_at       := NULL;
    NEW.auto_publish_error      := NULL;
    NEW.access_link             := NULL;
    NEW.created_by_superuser    := false;
    NEW.external_organizer_name := NULL;
    NEW.external_info_url       := NULL;
    NEW.external_whatsapp       := NULL;
    NEW.external_instagram      := NULL;
    NEW.available_spots         := NEW.max_spots;
    NEW.created_at              := now();
    NEW.updated_at              := now();

    v_check_booking_flag := COALESCE(NEW.booking_mode, 'none') <> 'none';
    v_check_venue_owner  := NEW.venue_id IS NOT NULL;

  -- ── 2. Reglas específicas de UPDATE: bloquear mutación de columnas internas ─
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.created_by_superuser IS DISTINCT FROM OLD.created_by_superuser THEN
      RAISE EXCEPTION 'No puedes cambiar el origen de esta clase.';
    END IF;

    IF NEW.teacher_id IS DISTINCT FROM OLD.teacher_id THEN
      RAISE EXCEPTION 'No puedes cambiar el profesor o academia asignada a esta clase.';
    END IF;

    IF NEW.series_id IS DISTINCT FROM OLD.series_id THEN
      RAISE EXCEPTION 'No puedes reasignar esta clase a otra serie.';
    END IF;

    IF NEW.auto_published_at IS DISTINCT FROM OLD.auto_published_at THEN
      RAISE EXCEPTION 'No puedes modificar la marca de publicación automática.';
    END IF;

    -- Fijar una fecha nueva desde UPDATE dejaría que un profesor se auto-publique
    -- por pg_cron sin pasar validateForPublish; solo se permite limpiarla a NULL
    -- (cancelAutoPublish).
    IF NEW.auto_publish_at IS NOT NULL
       AND NEW.auto_publish_at IS DISTINCT FROM OLD.auto_publish_at THEN
      RAISE EXCEPTION 'No puedes programar la publicación automática de esta clase.';
    END IF;

    IF NEW.auto_publish_error IS DISTINCT FROM OLD.auto_publish_error THEN
      RAISE EXCEPTION 'No puedes modificar el resultado de la publicación automática.';
    END IF;

    IF NEW.views_count IS DISTINCT FROM OLD.views_count THEN
      RAISE EXCEPTION 'No puedes modificar las vistas de la clase.';
    END IF;

    IF NEW.contacts_count IS DISTINCT FROM OLD.contacts_count THEN
      RAISE EXCEPTION 'No puedes modificar el contador de contactos de la clase.';
    END IF;

    IF NEW.saved_count IS DISTINCT FROM OLD.saved_count THEN
      RAISE EXCEPTION 'No puedes modificar el contador de guardados de la clase.';
    END IF;

    IF NEW.embedding IS DISTINCT FROM OLD.embedding THEN
      RAISE EXCEPTION 'No puedes modificar el embedding de búsqueda de la clase.';
    END IF;

    IF NEW.access_link IS DISTINCT FROM OLD.access_link THEN
      RAISE EXCEPTION 'No puedes modificar el enlace de acceso en esta tabla.';
    END IF;

    -- En clases con reservas activas (`class`/`session`) `available_spots` lo
    -- mantiene la base de datos (`classes_keep_available_spots_trg` y
    -- `sync_class_available_spots`). En `booking_mode = 'none'`, `buildClassColumns`
    -- sincroniza `available_spots = max_spots`, único cambio permitido al dueño.
    IF NEW.available_spots IS DISTINCT FROM OLD.available_spots THEN
      IF NOT (
        COALESCE(NEW.booking_mode, 'none') = 'none'
        AND NEW.available_spots IS NOT DISTINCT FROM NEW.max_spots
      ) THEN
        RAISE EXCEPTION 'No puedes modificar los cupos disponibles directamente.';
      END IF;
    END IF;

    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'No puedes modificar la fecha de creación de la clase.';
    END IF;

    IF NEW.external_organizer_name IS DISTINCT FROM OLD.external_organizer_name
       OR NEW.external_info_url IS DISTINCT FROM OLD.external_info_url
       OR NEW.external_whatsapp IS DISTINCT FROM OLD.external_whatsapp
       OR NEW.external_instagram IS DISTINCT FROM OLD.external_instagram THEN
      RAISE EXCEPTION 'No puedes modificar los datos del organizador externo.';
    END IF;

    v_check_booking_flag := COALESCE(NEW.booking_mode, 'none') <> 'none'
                            AND NEW.booking_mode IS DISTINCT FROM OLD.booking_mode;
    v_check_venue_owner  := NEW.venue_id IS NOT NULL
                            AND NEW.venue_id IS DISTINCT FROM OLD.venue_id;
  END IF;

  -- ── 3. Gate de feature flag 'bookings' (INSERT y cambio en UPDATE) ──────────
  IF v_check_booking_flag THEN
    IF NOT public.has_feature_flag('bookings', auth.uid()) THEN
      RAISE EXCEPTION 'No tienes habilitadas las reservas en Kynea.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- ── 4. Propiedad del local (venue_id) en INSERT y cambio en UPDATE ──────────
  IF v_check_venue_owner THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.venues v
      WHERE v.id = NEW.venue_id
        AND v.owner_id = auth.uid()
    ) THEN
      RAISE EXCEPTION 'El local seleccionado no pertenece a tu cuenta.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Reemplaza el trigger previo (solo UPDATE) por el guard completo INSERT + UPDATE.
DROP TRIGGER IF EXISTS protect_class_internal_columns_on_update ON public.classes;
DROP TRIGGER IF EXISTS classes_01_protect_internal_columns ON public.classes;

CREATE TRIGGER classes_01_protect_internal_columns
  BEFORE INSERT OR UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.protect_class_internal_columns();
