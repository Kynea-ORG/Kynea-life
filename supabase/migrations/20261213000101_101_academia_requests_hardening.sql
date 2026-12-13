-- ============================================================
-- 101 — KYN-19: Endurecer INSERT en academia_requests y revocar acceso anon
--
-- Cierra dos brechas detectadas en auditoría de seguridad sobre
-- public.academia_requests (migración 39):
--
--   1. `academia_requests_insert` solo validaba `auth.uid() = profile_id`,
--      permitiendo a cualquier usuario autenticado insertar por PostgREST
--      filas con `status = 'approved'`, `reviewed_by` arbitrario y
--      `reviewed_at` no nulo (corrupción de auditoría/UI) o solicitudes
--      `pending` incoherentes con su rol que saturan `/dashboard/admin/academias`.
--   2. Los privilegios por defecto de Supabase otorgaban acceso a `anon`
--      sobre la tabla.
--
-- Flujos legítimos verificados:
--   - Alta directa (`kind = 'signup'`): `app/[locale]/onboarding/page.tsx`
--     inserta como `authenticated` (profile.role = 'academia',
--     academia_approved_at IS NULL) con status default `'pending'` y
--     `reviewed_by`/`reviewed_at` en NULL.
--   - Conversión (`kind = 'conversion'`): `requestAcademiaConversion()` en
--     `lib/profiles/actions.ts` inserta como `authenticated`
--     (profile.role = 'profesor') con status default `'pending'` y
--     `reviewed_by`/`reviewed_at` en NULL.
--   - Aprobación/rechazo: solo vía `public.approve_academia_request()`
--     (`SECURITY DEFINER`, dueño `postgres`, bypass RLS).
--   - `service_role`: conserva `ALL` y `BYPASSRLS`.
-- ============================================================

-- ── 1. PRIVILEGIOS DE TABLA ──────────────────────────────────────────────────

REVOKE ALL ON TABLE public.academia_requests FROM PUBLIC, anon;
REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.academia_requests FROM authenticated;
GRANT SELECT, INSERT ON TABLE public.academia_requests TO authenticated;
GRANT ALL ON TABLE public.academia_requests TO service_role;

-- ── 2. POLÍTICAS RLS ─────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "academia_requests_select" ON public.academia_requests;

CREATE POLICY "academia_requests_select" ON public.academia_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = profile_id OR public.is_admin());

DROP POLICY IF EXISTS "academia_requests_insert" ON public.academia_requests;

CREATE POLICY "academia_requests_insert" ON public.academia_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = profile_id
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND (
          (academia_requests.kind = 'conversion' AND p.role = 'profesor')
          OR (
            academia_requests.kind = 'signup'
            AND p.role = 'academia'
            AND p.academia_approved_at IS NULL
          )
        )
    )
  );
