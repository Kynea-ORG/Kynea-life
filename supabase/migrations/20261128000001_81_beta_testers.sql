-- 81. Grupo global de Beta testers + herencia automática por flag.
--
-- Permite administrar un grupo global de usuarios "beta testers" (`public.beta_testers`)
-- que heredan acceso automáticamente a cualquier feature flag en estado `beta` que tenga
-- `beta_testers_auto_enabled = true`.
--
-- Precedencia actualizada (idéntica en SQL y en lib/flags/registry.ts):
--   1. status = 'off'                                          -> false (kill switch global)
--   2. override explícito enabled = false en feature_flag_users -> false (bloqueo puntual)
--   3. override explícito enabled = true en feature_flag_users  -> true  (habilitación puntual)
--   4. admins_auto_enabled AND profiles.is_admin               -> true  (herencia admin en beta/global)
--   5. status = 'beta' AND beta_testers_auto_enabled AND EXISTS(beta_testers) -> true
--   6. status = 'global' AND (allowed_roles = '{}' OR role = ANY(allowed_roles)) -> true
--   7. en cualquier otro caso                                  -> false

CREATE TABLE public.beta_testers (
  user_id    uuid        PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  note       text,
  granted_by uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX beta_testers_created_at_idx ON public.beta_testers (created_at DESC);

ALTER TABLE public.beta_testers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.beta_testers FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.beta_testers TO authenticated;

CREATE POLICY beta_testers_select_own_or_admin
  ON public.beta_testers
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY beta_testers_insert_admin
  ON public.beta_testers
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY beta_testers_update_admin
  ON public.beta_testers
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY beta_testers_delete_admin
  ON public.beta_testers
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Columna de herencia automática para beta testers por flag.
ALTER TABLE public.feature_flags
  ADD COLUMN IF NOT EXISTS beta_testers_auto_enabled boolean NOT NULL DEFAULT true;

-- ── Actualización de RPCs de evaluación ──────────────────────────────────────

CREATE OR REPLACE FUNCTION public.has_feature_flag(
  p_flag_key text,
  p_user_id  uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid              uuid := COALESCE(p_user_id, auth.uid());
  v_flag             public.feature_flags%ROWTYPE;
  v_override_enabled boolean;
  v_role             text;
  v_is_admin         boolean := false;
  v_is_beta_tester   boolean := false;
BEGIN
  IF p_user_id IS NOT NULL AND auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'No autorizado'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF v_uid IS NULL OR p_flag_key IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_flag
  FROM public.feature_flags
  WHERE key = p_flag_key;

  IF NOT FOUND OR v_flag.status = 'off' THEN
    RETURN false;
  END IF;

  SELECT ffu.enabled INTO v_override_enabled
  FROM public.feature_flag_users ffu
  WHERE ffu.flag_key = p_flag_key
    AND ffu.user_id = v_uid;

  IF v_override_enabled IS FALSE THEN
    RETURN false;
  END IF;

  IF v_override_enabled IS TRUE THEN
    RETURN true;
  END IF;

  SELECT p.role, COALESCE(p.is_admin, false)
  INTO v_role, v_is_admin
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_flag.admins_auto_enabled AND v_is_admin THEN
    RETURN true;
  END IF;

  IF v_flag.status = 'beta' AND v_flag.beta_testers_auto_enabled THEN
    SELECT EXISTS(
      SELECT 1 FROM public.beta_testers bt WHERE bt.user_id = v_uid
    ) INTO v_is_beta_tester;

    IF v_is_beta_tester THEN
      RETURN true;
    END IF;
  END IF;

  IF v_flag.status = 'global' THEN
    IF COALESCE(array_length(v_flag.allowed_roles, 1), 0) = 0 THEN
      RETURN true;
    END IF;
    RETURN v_role IS NOT NULL AND v_role = ANY(v_flag.allowed_roles);
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.has_feature_flag(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_feature_flag(text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_feature_flags()
RETURNS text[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid            uuid := auth.uid();
  v_role           text;
  v_is_admin       boolean := false;
  v_is_beta_tester boolean := false;
  v_flags          text[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN '{}'::text[];
  END IF;

  SELECT p.role, COALESCE(p.is_admin, false)
  INTO v_role, v_is_admin
  FROM public.profiles p
  WHERE p.id = v_uid;

  SELECT EXISTS(
    SELECT 1 FROM public.beta_testers bt WHERE bt.user_id = v_uid
  ) INTO v_is_beta_tester;

  SELECT COALESCE(array_agg(f.key ORDER BY f.key), '{}'::text[])
  INTO v_flags
  FROM public.feature_flags f
  LEFT JOIN public.feature_flag_users ffu
    ON ffu.flag_key = f.key
   AND ffu.user_id = v_uid
  WHERE f.status <> 'off'
    AND (
      CASE
        WHEN ffu.enabled IS FALSE THEN false
        WHEN ffu.enabled IS TRUE  THEN true
        WHEN f.admins_auto_enabled AND v_is_admin THEN true
        WHEN f.status = 'beta' AND f.beta_testers_auto_enabled AND v_is_beta_tester THEN true
        WHEN f.status = 'global' THEN (
          COALESCE(array_length(f.allowed_roles, 1), 0) = 0
          OR (v_role IS NOT NULL AND v_role = ANY(f.allowed_roles))
        )
        ELSE false
      END
    );

  RETURN v_flags;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_feature_flags() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_feature_flags() TO authenticated;

-- ── Actualización de RPCs de administración ──────────────────────────────────

-- Se elimina la firma previa para añadir `is_beta_tester` al RETURNS TABLE.
DROP FUNCTION IF EXISTS public.admin_search_users_for_flags(text, text, text, boolean, integer, integer);

CREATE OR REPLACE FUNCTION public.admin_search_users_for_flags(
  p_flag_key       text,
  p_search         text    DEFAULT NULL,
  p_role           text    DEFAULT NULL,
  p_only_overrides boolean DEFAULT false,
  p_page           integer DEFAULT 1,
  p_page_size      integer DEFAULT 20
)
RETURNS TABLE (
  id                  uuid,
  name                text,
  email               text,
  role                text,
  photo_url           text,
  is_admin            boolean,
  is_beta_tester      boolean,
  override_enabled    boolean,
  override_note       text,
  override_updated_at timestamptz,
  effective_enabled   boolean,
  total_count         bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_page      integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_term      text    := NULLIF(trim(coalesce(p_search, '')), '');
  v_like      text;
  v_role      text    := CASE WHEN p_role IN ('alumno', 'profesor', 'academia') THEN p_role ELSE NULL END;
  v_flag      public.feature_flags%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_flag
  FROM public.feature_flags ff
  WHERE ff.key = p_flag_key;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Flag no encontrado'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF v_term IS NOT NULL THEN
    v_like := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    u.email::text,
    p.role,
    p.photo_url,
    COALESCE(p.is_admin, false) AS is_admin,
    (bt.user_id IS NOT NULL) AS is_beta_tester,
    ffu.enabled AS override_enabled,
    ffu.note AS override_note,
    ffu.updated_at AS override_updated_at,
    (
      CASE
        WHEN v_flag.status = 'off' THEN false
        WHEN ffu.enabled IS FALSE THEN false
        WHEN ffu.enabled IS TRUE  THEN true
        WHEN v_flag.admins_auto_enabled AND COALESCE(p.is_admin, false) THEN true
        WHEN v_flag.status = 'beta' AND v_flag.beta_testers_auto_enabled AND (bt.user_id IS NOT NULL) THEN true
        WHEN v_flag.status = 'global' THEN (
          COALESCE(array_length(v_flag.allowed_roles, 1), 0) = 0
          OR (p.role IS NOT NULL AND p.role = ANY(v_flag.allowed_roles))
        )
        ELSE false
      END
    ) AS effective_enabled,
    count(*) OVER () AS total_count
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  LEFT JOIN public.beta_testers bt ON bt.user_id = p.id
  LEFT JOIN public.feature_flag_users ffu
    ON ffu.flag_key = p_flag_key
   AND ffu.user_id = p.id
  WHERE (v_role IS NULL OR p.role = v_role)
    AND (NOT coalesce(p_only_overrides, false) OR ffu.user_id IS NOT NULL)
    AND (
      v_like IS NULL
      OR coalesce(p.name, '') ILIKE v_like ESCAPE '\'
      OR coalesce(u.email::text, '') ILIKE v_like ESCAPE '\'
    )
  ORDER BY
    (ffu.enabled IS TRUE) DESC,
    (ffu.user_id IS NOT NULL) DESC,
    (bt.user_id IS NOT NULL) DESC,
    lower(coalesce(p.name, '')) ASC,
    p.id ASC
  LIMIT v_page_size
  OFFSET (v_page - 1) * v_page_size;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_users_for_flags(text, text, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_users_for_flags(text, text, text, boolean, integer, integer) TO authenticated;

-- Se reemplaza la firma previa para incluir `p_beta_testers_auto_enabled` sin sobrecarga ambigua en PostgREST.
DROP FUNCTION IF EXISTS public.admin_update_feature_flag(text, text, text[], boolean);

CREATE OR REPLACE FUNCTION public.admin_update_feature_flag(
  p_flag_key                  text,
  p_status                    text,
  p_allowed_roles             text[],
  p_admins_auto_enabled       boolean,
  p_beta_testers_auto_enabled boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_status NOT IN ('off', 'beta', 'global') THEN
    RAISE EXCEPTION 'Estado de flag inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_allowed_roles IS NULL OR NOT (p_allowed_roles <@ ARRAY['alumno', 'profesor', 'academia']::text[]) THEN
    RAISE EXCEPTION 'Roles permitidos inválidos'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  UPDATE public.feature_flags
  SET
    status                    = p_status,
    allowed_roles             = p_allowed_roles,
    admins_auto_enabled       = COALESCE(p_admins_auto_enabled, true),
    beta_testers_auto_enabled = COALESCE(p_beta_testers_auto_enabled, true),
    updated_by                = auth.uid(),
    updated_at                = now()
  WHERE key = p_flag_key;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Flag no encontrado'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_feature_flag(text, text, text[], boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_feature_flag(text, text, text[], boolean, boolean) TO authenticated;

-- Buscador global paginado para gestionar el grupo de Beta testers.
-- Expone auth.users.email: el guard public.is_admin() de la primera línea es obligatorio.
CREATE OR REPLACE FUNCTION public.admin_search_beta_testers(
  p_search       text    DEFAULT NULL,
  p_role         text    DEFAULT NULL,
  p_only_testers boolean DEFAULT false,
  p_page         integer DEFAULT 1,
  p_page_size    integer DEFAULT 20
)
RETURNS TABLE (
  id             uuid,
  name           text,
  email          text,
  role           text,
  photo_url      text,
  is_admin       boolean,
  is_beta_tester boolean,
  beta_note      text,
  granted_at     timestamptz,
  total_count    bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_page      integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 20), 1), 100);
  v_term      text    := NULLIF(trim(coalesce(p_search, '')), '');
  v_like      text;
  v_role      text    := CASE WHEN p_role IN ('alumno', 'profesor', 'academia') THEN p_role ELSE NULL END;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_term IS NOT NULL THEN
    v_like := '%' || replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    u.email::text,
    p.role,
    p.photo_url,
    COALESCE(p.is_admin, false) AS is_admin,
    (bt.user_id IS NOT NULL) AS is_beta_tester,
    bt.note AS beta_note,
    bt.created_at AS granted_at,
    count(*) OVER () AS total_count
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  LEFT JOIN public.beta_testers bt ON bt.user_id = p.id
  WHERE (v_role IS NULL OR p.role = v_role)
    AND (NOT coalesce(p_only_testers, false) OR bt.user_id IS NOT NULL)
    AND (
      v_like IS NULL
      OR coalesce(p.name, '') ILIKE v_like ESCAPE '\'
      OR coalesce(u.email::text, '') ILIKE v_like ESCAPE '\'
    )
  ORDER BY
    (bt.user_id IS NOT NULL) DESC,
    bt.created_at DESC NULLS LAST,
    lower(coalesce(p.name, '')) ASC,
    p.id ASC
  LIMIT v_page_size
  OFFSET (v_page - 1) * v_page_size;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_beta_testers(text, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_beta_testers(text, text, boolean, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_beta_tester(
  p_user_id uuid,
  p_enabled boolean,
  p_note    text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_enabled IS TRUE THEN
    INSERT INTO public.beta_testers (user_id, note, granted_by)
    VALUES (p_user_id, NULLIF(trim(coalesce(p_note, '')), ''), auth.uid())
    ON CONFLICT (user_id)
    DO UPDATE SET
      note       = EXCLUDED.note,
      granted_by = auth.uid();
  ELSE
    DELETE FROM public.beta_testers
    WHERE user_id = p_user_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_beta_tester(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_beta_tester(uuid, boolean, text) TO authenticated;
