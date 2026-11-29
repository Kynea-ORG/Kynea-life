-- 84. Acceso granular por rol (`role_modes`: none | selected | all) en feature_flags.
--
-- Reemplaza el modelo global status + allowed_roles por un modo explícito por rol:
--   - 'none'     -> Ninguno (nadie de este rol tiene acceso)
--   - 'selected' -> Solo elegidos (admins/beta testers si están activos + overrides manuales)
--   - 'all'      -> Todos (todos los usuarios de este rol, salvo bloqueo puntual)
--
-- Precedencia (idéntica en SQL y en lib/flags/registry.ts):
--   1. role_mode = 'none' (o flag/rol inexistente)             -> false
--   2. override explícito en feature_flag_users                -> override.enabled
--   3. role_mode = 'all'                                       -> true
--   4. role_mode = 'selected'                                  -> (admins_auto_enabled AND is_admin)
--                                                                 OR (beta_testers_auto_enabled AND is_beta_tester)
--   5. en cualquier otro caso                                  -> false
--
-- Compatibilidad: `status` se deriva automáticamente desde `role_modes`:
--   - 'off'    si los 3 roles están en 'none'
--   - 'global' si todos los roles activos (<> 'none') están en 'all'
--   - 'beta'   en caso contrario (al menos un rol en 'selected')

ALTER TABLE public.feature_flags
  ADD COLUMN IF NOT EXISTS role_modes jsonb NOT NULL
  DEFAULT '{"profesor":"selected","academia":"selected","alumno":"none"}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'feature_flags_role_modes_valid_chk'
      AND conrelid = 'public.feature_flags'::regclass
  ) THEN
    ALTER TABLE public.feature_flags
      ADD CONSTRAINT feature_flags_role_modes_valid_chk CHECK (
        jsonb_typeof(role_modes) = 'object'
        AND (role_modes ->> 'profesor') IN ('none', 'selected', 'all')
        AND (role_modes ->> 'academia') IN ('none', 'selected', 'all')
        AND (role_modes ->> 'alumno')   IN ('none', 'selected', 'all')
      );
  END IF;
END $$;

-- Inicialización de 'bookings': profesores/academias en 'selected', alumnos en 'all'.
UPDATE public.feature_flags
SET
  role_modes    = '{"profesor":"selected","academia":"selected","alumno":"all"}'::jsonb,
  status        = 'beta',
  allowed_roles = ARRAY['profesor', 'academia', 'alumno']::text[]
WHERE key = 'bookings';

-- ── Evaluación de flags con role_modes ───────────────────────────────────────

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
  v_role_mode        text;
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

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT p.role, COALESCE(p.is_admin, false)
  INTO v_role, v_is_admin
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  v_role_mode := COALESCE(v_flag.role_modes ->> v_role, 'none');

  -- 1. Rol desactivado ('none') -> false
  IF v_role_mode = 'none' THEN
    RETURN false;
  END IF;

  -- 2. Override explícito por usuario
  SELECT ffu.enabled INTO v_override_enabled
  FROM public.feature_flag_users ffu
  WHERE ffu.flag_key = p_flag_key
    AND ffu.user_id = v_uid;

  IF v_override_enabled IS NOT NULL THEN
    RETURN v_override_enabled;
  END IF;

  -- 3. Todos los usuarios de este rol ('all') -> true
  IF v_role_mode = 'all' THEN
    RETURN true;
  END IF;

  -- 4. Solo elegidos ('selected') -> admins y/o beta testers si están habilitados
  IF v_role_mode = 'selected' THEN
    IF v_flag.admins_auto_enabled AND v_is_admin THEN
      RETURN true;
    END IF;

    IF v_flag.beta_testers_auto_enabled THEN
      SELECT EXISTS(
        SELECT 1 FROM public.beta_testers bt WHERE bt.user_id = v_uid
      ) INTO v_is_beta_tester;

      IF v_is_beta_tester THEN
        RETURN true;
      END IF;
    END IF;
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

  IF v_role IS NULL THEN
    RETURN '{}'::text[];
  END IF;

  SELECT EXISTS(
    SELECT 1 FROM public.beta_testers bt WHERE bt.user_id = v_uid
  ) INTO v_is_beta_tester;

  SELECT COALESCE(array_agg(f.key ORDER BY f.key), '{}'::text[])
  INTO v_flags
  FROM public.feature_flags f
  LEFT JOIN public.feature_flag_users ffu
    ON ffu.flag_key = f.key
   AND ffu.user_id = v_uid
  WHERE COALESCE(f.role_modes ->> v_role, 'none') <> 'none'
    AND (
      CASE
        WHEN ffu.enabled IS NOT NULL THEN ffu.enabled
        WHEN COALESCE(f.role_modes ->> v_role, 'none') = 'all' THEN true
        WHEN COALESCE(f.role_modes ->> v_role, 'none') = 'selected' THEN (
          (f.admins_auto_enabled AND v_is_admin)
          OR (f.beta_testers_auto_enabled AND v_is_beta_tester)
        )
        ELSE false
      END
    );

  RETURN v_flags;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_feature_flags() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_feature_flags() TO authenticated;

-- ── Buscador global con role_modes + orden habilitados primero ───────────────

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
  v_role      text    := CASE
    WHEN p_role IN ('alumno', 'profesor', 'academia', 'creators') THEN p_role
    ELSE NULL
  END;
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
  WITH evaluated AS (
    SELECT
      p.id,
      p.name,
      u.email::text AS email,
      p.role,
      p.photo_url,
      COALESCE(p.is_admin, false) AS is_admin,
      (bt.user_id IS NOT NULL) AS is_beta_tester,
      ffu.enabled AS override_enabled,
      ffu.note AS override_note,
      ffu.updated_at AS override_updated_at,
      (
        CASE
          WHEN p.role IS NULL OR COALESCE(v_flag.role_modes ->> p.role, 'none') = 'none' THEN false
          WHEN ffu.enabled IS NOT NULL THEN ffu.enabled
          WHEN COALESCE(v_flag.role_modes ->> p.role, 'none') = 'all' THEN true
          WHEN COALESCE(v_flag.role_modes ->> p.role, 'none') = 'selected' THEN (
            (v_flag.admins_auto_enabled AND COALESCE(p.is_admin, false))
            OR (v_flag.beta_testers_auto_enabled AND (bt.user_id IS NOT NULL))
          )
          ELSE false
        END
      ) AS effective_enabled,
      lower(coalesce(nullif(btrim(p.name), ''), u.email::text, '')) AS sort_label
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.id
    LEFT JOIN public.beta_testers bt ON bt.user_id = p.id
    LEFT JOIN public.feature_flag_users ffu
      ON ffu.flag_key = p_flag_key
     AND ffu.user_id = p.id
    WHERE (
        v_role IS NULL
        OR (v_role = 'creators' AND p.role IN ('profesor', 'academia'))
        OR (v_role <> 'creators' AND p.role = v_role)
      )
      AND (NOT coalesce(p_only_overrides, false) OR ffu.user_id IS NOT NULL)
      AND (
        v_like IS NULL
        OR coalesce(p.name, '') ILIKE v_like ESCAPE '\'
        OR coalesce(u.email::text, '') ILIKE v_like ESCAPE '\'
      )
  )
  SELECT
    e.id,
    e.name,
    e.email,
    e.role,
    e.photo_url,
    e.is_admin,
    e.is_beta_tester,
    e.override_enabled,
    e.override_note,
    e.override_updated_at,
    e.effective_enabled,
    count(*) OVER () AS total_count
  FROM evaluated e
  ORDER BY
    e.effective_enabled DESC,
    e.sort_label ASC,
    e.id ASC
  LIMIT v_page_size
  OFFSET (v_page - 1) * v_page_size;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_users_for_flags(text, text, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_users_for_flags(text, text, text, boolean, integer, integer) TO authenticated;

-- ── Actualización de flag por role_modes (derivando status y allowed_roles) ──

DROP FUNCTION IF EXISTS public.admin_update_feature_flag(text, text, text[], boolean, boolean);

CREATE OR REPLACE FUNCTION public.admin_update_feature_flag(
  p_flag_key                  text,
  p_role_modes                jsonb,
  p_admins_auto_enabled       boolean,
  p_beta_testers_auto_enabled boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_profesor_mode text;
  v_academia_mode text;
  v_alumno_mode   text;
  v_normalized    jsonb;
  v_status        text;
  v_allowed_roles text[];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_role_modes IS NULL OR jsonb_typeof(p_role_modes) <> 'object' THEN
    RAISE EXCEPTION 'role_modes inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  v_profesor_mode := p_role_modes ->> 'profesor';
  v_academia_mode := p_role_modes ->> 'academia';
  v_alumno_mode   := p_role_modes ->> 'alumno';

  IF v_profesor_mode NOT IN ('none', 'selected', 'all')
     OR v_academia_mode NOT IN ('none', 'selected', 'all')
     OR v_alumno_mode   NOT IN ('none', 'selected', 'all') THEN
    RAISE EXCEPTION 'Modo de acceso por rol inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  v_normalized := jsonb_build_object(
    'profesor', v_profesor_mode,
    'academia', v_academia_mode,
    'alumno',   v_alumno_mode
  );

  -- Derivar status compatible:
  -- 'off' si los 3 son 'none'; 'beta' si alguno es 'selected'; 'global' si todos los activos son 'all'.
  IF v_profesor_mode = 'none' AND v_academia_mode = 'none' AND v_alumno_mode = 'none' THEN
    v_status := 'off';
  ELSIF v_profesor_mode = 'selected' OR v_academia_mode = 'selected' OR v_alumno_mode = 'selected' THEN
    v_status := 'beta';
  ELSE
    v_status := 'global';
  END IF;

  v_allowed_roles := ARRAY[]::text[];
  IF v_profesor_mode <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'profesor'); END IF;
  IF v_academia_mode <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'academia'); END IF;
  IF v_alumno_mode   <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'alumno');   END IF;

  UPDATE public.feature_flags
  SET
    role_modes                = v_normalized,
    status                    = v_status,
    allowed_roles             = v_allowed_roles,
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

REVOKE ALL ON FUNCTION public.admin_update_feature_flag(text, jsonb, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_feature_flag(text, jsonb, boolean, boolean) TO authenticated;
