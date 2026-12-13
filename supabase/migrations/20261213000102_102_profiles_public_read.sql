-- ============================================================
-- 102 — KYN-17: Lectura pública enmascarada de perfiles (public_profiles)
--       y restricción de public.profiles a dueño y admin
--
-- Problema (auditoría de seguridad):
--   La policy `profiles_select` (migración 59) permitía
--   `role IN ('profesor', 'academia') OR auth.uid() = id OR public.is_admin()`.
--   Como RLS filtra filas y no columnas, cualquier visitante con la anon key
--   (o cualquier alumno autenticado) podía leer por PostgREST columnas
--   sensibles de profesores y academias: `whatsapp` real aunque
--   `show_whatsapp = false`, `is_admin`, `ruc` y `created_by`.
--
-- Decisión de diseño:
--   1. Vista `public.public_profiles` con `security_invoker = false`
--      (propietario `postgres`):
--      - Se elige VISTA sobre RPC `SECURITY DEFINER` porque PostgREST infiere
--        las relaciones FK desde `public_profiles.id -> profiles.id`, lo que
--        permite mantener embeds (`classes -> teacher:public_profiles!teacher_id`,
--        `bookings -> class -> teacher:public_profiles!teacher_id`,
--        `blog_posts -> author:public_profiles!author_id`,
--        `public_profiles -> profile_styles`, `public_profiles -> venues!inner`)
--        además de filtros, `.or()`, `.ilike()` y `count: 'exact'`.
--      - Filtra filas a `role IN ('profesor', 'academia')`.
--      - Expone únicamente campos públicos usados por la app y enmascara
--        `whatsapp = CASE WHEN show_whatsapp THEN whatsapp ELSE NULL END`.
--      - Excluye completamente `is_admin`, `ruc`, `created_by` y
--        `academia_welcome_seen_at`.
--      - Nota sobre ciudad/distrito: `profiles` no almacena ubicación desde la
--        migración 25; la ubicación pública de academias/clases vive en
--        `public.venues`, que sigue enlazándose vía `venues.owner_id`.
--   2. Tabla `public.profiles` restringida a dueño/admin:
--      - Se reemplaza `profiles_select` para exigir
--        `auth.uid() = id OR public.is_admin()` (solo rol `authenticated`).
--      - Se revoca acceso de `PUBLIC` y `anon` sobre `public.profiles`.
--      - No se revocan columnas a nivel global ni hace falta una RPC
--        `get_my_profile()`: el dueño (`auth.uid() = id`) y el admin
--        (`public.is_admin()`) siguen leyendo todas las columnas de sus
--        filas permitidas en `public.profiles` (`/dashboard`, `/dashboard/perfil`,
--        `/dashboard/configuracion`, `/dashboard/admin/*`, `getCurrentProfile()`).
--      - `service_role` conserva `ALL` y `BYPASSRLS` (correos, tokens, webhooks).
-- ============================================================

-- ── 1. VISTA PÚBLICA ENMASCARADA ─────────────────────────────────────────────

CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = false) AS
SELECT
  p.id,
  p.slug,
  p.name,
  p.role,
  p.photo_url,
  p.photo_position,
  p.photo_zoom,
  p.bio,
  p.years_experience,
  p.nationality,
  CASE WHEN p.show_whatsapp THEN p.whatsapp ELSE NULL END AS whatsapp,
  p.show_whatsapp,
  p.show_spots,
  p.instagram,
  p.tiktok,
  p.youtube,
  p.website,
  p.team_size,
  p.branch_count,
  p.cover_image_url,
  p.cover_image_position,
  p.cover_image_zoom,
  p.academia_approved_at,
  p.views_count,
  p.is_woman,
  p.created_at,
  p.updated_at
FROM public.profiles p
WHERE p.role IN ('profesor', 'academia');

COMMENT ON VIEW public.public_profiles IS
  'Proyección pública de perfiles de profesores y academias con whatsapp enmascarado según show_whatsapp y sin columnas sensibles (is_admin, ruc, created_by, academia_welcome_seen_at).';

REVOKE ALL ON public.public_profiles FROM PUBLIC;
GRANT SELECT ON public.public_profiles TO anon, authenticated, service_role;

-- ── 2. PRIVILEGIOS Y RLS DE public.profiles ──────────────────────────────────

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.profiles FROM authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;

DROP POLICY IF EXISTS "profiles_select" ON public.profiles;

CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = id
    OR public.is_admin()
  );
