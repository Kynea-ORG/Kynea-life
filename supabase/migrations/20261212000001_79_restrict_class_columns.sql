-- ── 79. CLASSES — EL PROFESOR NO PUEDE ESCRIBIR COLUMNAS INTERNAS ───────────
-- `classes_update` (migración 67) declaraba solo USING. En Postgres, USING
-- decide qué filas puede tocar un UPDATE, no qué columnas: cualquier
-- profesor/academia dueño de la clase podía hacer
-- `supabase.from('classes').update({ teacher_id: <otro perfil>, views_count: 9999,
-- created_by_superuser: true, series_id: ... })` con la anon key del bundle y
-- saltarse por completo la app. `lib/classes/updatePayload.ts` filtra el
-- payload en runtime del lado del servidor, pero un UPDATE directo a PostgREST
-- no pasa por ahí.
--
-- Dos capas, mismo criterio que las migraciones vecinas:
-- 1) WITH CHECK en la policy: el dueño no puede ceder la clase a otro perfil.
-- 2) Trigger procedural (patrón de protect_class_publish, migración 40):
--    mensaje legible para el resto de columnas internas.
--
-- Igual que protect_profile_is_admin (migración 31), el trigger deja pasar a
-- `postgres`/`service_role`/`supabase_admin`: el job de pg_cron
-- publish_due_series_copies() (migración 62) escribe auto_published_at y
-- auto_publish_error sin un auth.uid() de por medio y no puede quedar bloqueado.

DROP POLICY IF EXISTS "classes_update" ON public.classes;

CREATE POLICY "classes_update" ON public.classes
  FOR UPDATE USING (
    public.is_admin()
    OR (
      teacher_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role IN ('profesor', 'academia')
      )
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (
      teacher_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role IN ('profesor', 'academia')
      )
    )
  );

CREATE OR REPLACE FUNCTION public.protect_class_internal_columns()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF public.is_admin() OR current_user IN ('postgres', 'service_role', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  -- `IS DISTINCT FROM` en cada columna: un UPDATE que reenvía el mismo valor
  -- (p. ej. el formulario de edición) no debe bloquearse. auto_publish_at tiene
  -- su propio caso abajo: limpiarla a NULL es legítimo (cancelAutoPublish),
  -- fijar una fecha nueva no.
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
  -- por pg_cron sin pasar validateForPublish (el agujero del issue). La fecha
  -- legítima nace en el INSERT de createSeriesCopies; solo se permite limpiarla.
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

  IF NEW.external_organizer_name IS DISTINCT FROM OLD.external_organizer_name
     OR NEW.external_info_url IS DISTINCT FROM OLD.external_info_url
     OR NEW.external_whatsapp IS DISTINCT FROM OLD.external_whatsapp
     OR NEW.external_instagram IS DISTINCT FROM OLD.external_instagram THEN
    RAISE EXCEPTION 'No puedes modificar los datos del organizador externo.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_class_internal_columns_on_update ON public.classes;

CREATE TRIGGER protect_class_internal_columns_on_update
  BEFORE UPDATE ON public.classes
  FOR EACH ROW EXECUTE FUNCTION public.protect_class_internal_columns();
