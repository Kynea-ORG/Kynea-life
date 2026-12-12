-- 80. Sistema de Beta / Feature Flags por usuario.
--
-- Catálogo cerrado en código (lib/flags/registry.ts) sincronizado con esta tabla.
-- Precedencia (idéntica en SQL y en lib/flags/registry.ts):
--   1. status = 'off'                          -> false (kill switch global)
--   2. override explícito enabled = false      -> false (bloqueo puntual)
--   3. override explícito enabled = true       -> true  (habilitación beta/override)
--   4. admins_auto_enabled AND profiles.is_admin -> true (herencia automática admin)
--   5. status = 'global' AND (allowed_roles = '{}' OR role = ANY(allowed_roles)) -> true
--   6. en cualquier otro caso (beta sin override) -> false

CREATE TABLE public.feature_flags (
  key                 text        PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{2,64}$'),
  name                text        NOT NULL,
  description         text,
  status              text        NOT NULL DEFAULT 'off' CHECK (status IN ('off', 'beta', 'global')),
  allowed_roles       text[]      NOT NULL DEFAULT ARRAY['profesor', 'academia']::text[]
                                  CHECK (allowed_roles <@ ARRAY['alumno', 'profesor', 'academia']::text[]),
  admins_auto_enabled boolean     NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  updated_by          uuid        REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE public.feature_flag_users (
  flag_key   text        NOT NULL REFERENCES public.feature_flags(key) ON DELETE CASCADE,
  user_id    uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  enabled    boolean     NOT NULL DEFAULT true,
  note       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  PRIMARY KEY (flag_key, user_id)
);

CREATE INDEX feature_flag_users_user_id_idx ON public.feature_flag_users (user_id);
CREATE INDEX feature_flag_users_flag_enabled_idx ON public.feature_flag_users (flag_key, enabled);

CREATE OR REPLACE FUNCTION public.touch_feature_flags_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER touch_feature_flags_updated_at
  BEFORE UPDATE ON public.feature_flags
  FOR EACH ROW EXECUTE FUNCTION public.touch_feature_flags_updated_at();

CREATE TRIGGER touch_feature_flag_users_updated_at
  BEFORE UPDATE ON public.feature_flag_users
  FOR EACH ROW EXECUTE FUNCTION public.touch_feature_flags_updated_at();

-- ── RLS y privilegios ────────────────────────────────────────────────────────

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feature_flag_users ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.feature_flags FROM PUBLIC, anon;
GRANT SELECT ON public.feature_flags TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.feature_flags TO authenticated;

CREATE POLICY feature_flags_select_all
  ON public.feature_flags
  FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY feature_flags_insert_admin
  ON public.feature_flags
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY feature_flags_update_admin
  ON public.feature_flags
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY feature_flags_delete_admin
  ON public.feature_flags
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- feature_flag_users contiene overrides por usuario y notas internas de admin:
-- nunca expuesto a anon.
REVOKE ALL ON public.feature_flag_users FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.feature_flag_users TO authenticated;

CREATE POLICY feature_flag_users_select_own_or_admin
  ON public.feature_flag_users
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY feature_flag_users_insert_admin
  ON public.feature_flag_users
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

CREATE POLICY feature_flag_users_update_admin
  ON public.feature_flag_users
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY feature_flag_users_delete_admin
  ON public.feature_flag_users
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ── RPCs SECURITY DEFINER ────────────────────────────────────────────────────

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
  v_uid      uuid := auth.uid();
  v_role     text;
  v_is_admin boolean := false;
  v_flags    text[];
BEGIN
  IF v_uid IS NULL THEN
    RETURN '{}'::text[];
  END IF;

  SELECT p.role, COALESCE(p.is_admin, false)
  INTO v_role, v_is_admin
  FROM public.profiles p
  WHERE p.id = v_uid;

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

-- Buscador global paginado de usuarios para el panel /dashboard/admin/beta.
-- Expone auth.users.email: el guard public.is_admin() de la primera línea es
-- obligatorio e innegociable (ver migración 33).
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
    ffu.enabled AS override_enabled,
    ffu.note AS override_note,
    ffu.updated_at AS override_updated_at,
    (
      CASE
        WHEN v_flag.status = 'off' THEN false
        WHEN ffu.enabled IS FALSE THEN false
        WHEN ffu.enabled IS TRUE  THEN true
        WHEN v_flag.admins_auto_enabled AND COALESCE(p.is_admin, false) THEN true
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
    lower(coalesce(p.name, '')) ASC,
    p.id ASC
  LIMIT v_page_size
  OFFSET (v_page - 1) * v_page_size;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_users_for_flags(text, text, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_users_for_flags(text, text, text, boolean, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_feature_flag(
  p_flag_key            text,
  p_status              text,
  p_allowed_roles       text[],
  p_admins_auto_enabled boolean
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
    status              = p_status,
    allowed_roles       = p_allowed_roles,
    admins_auto_enabled = COALESCE(p_admins_auto_enabled, true),
    updated_by          = auth.uid(),
    updated_at          = now()
  WHERE key = p_flag_key;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Flag no encontrado'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_feature_flag(text, text, text[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_feature_flag(text, text, text[], boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_user_feature_flag(
  p_flag_key text,
  p_user_id  uuid,
  p_enabled  boolean,
  p_note     text DEFAULT NULL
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

  IF p_enabled IS NULL THEN
    DELETE FROM public.feature_flag_users
    WHERE flag_key = p_flag_key
      AND user_id = p_user_id;
    RETURN;
  END IF;

  INSERT INTO public.feature_flag_users (flag_key, user_id, enabled, note, updated_by, updated_at)
  VALUES (p_flag_key, p_user_id, p_enabled, NULLIF(trim(coalesce(p_note, '')), ''), auth.uid(), now())
  ON CONFLICT (flag_key, user_id)
  DO UPDATE SET
    enabled    = EXCLUDED.enabled,
    note       = EXCLUDED.note,
    updated_by = auth.uid(),
    updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user_feature_flag(text, uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user_feature_flag(text, uuid, boolean, text) TO authenticated;

-- ── Seed inicial (idempotente) ───────────────────────────────────────────────

INSERT INTO public.feature_flags (key, name, description, status, allowed_roles, admins_auto_enabled)
VALUES (
  'bookings',
  'Reservas en Kynea',
  'Controla la habilitación y gestión de reservas para profesores y academias (configuración en clases y panel Reservas recibidas). Las clases con reservas habilitadas siguen abiertas para cualquier alumno.',
  'beta',
  ARRAY['profesor', 'academia']::text[],
  true
)
ON CONFLICT (key) DO NOTHING;
