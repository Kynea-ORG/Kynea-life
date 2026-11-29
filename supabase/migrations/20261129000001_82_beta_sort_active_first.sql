-- 82. Ordenamiento global "habilitados primero + alfabético" en buscadores de Beta.
--
-- Corrige el ordenamiento para que ocurra en PostgreSQL ANTES de LIMIT/OFFSET
-- (garantizando orden global a través de todas las páginas, no solo por página):
--   1. admin_search_users_for_flags: effective_enabled DESC, nombre/email ASC, id ASC
--   2. admin_search_beta_testers:    is_beta_tester DESC,    nombre/email ASC, id ASC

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
      lower(coalesce(nullif(btrim(p.name), ''), u.email::text, '')) AS sort_label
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
    lower(coalesce(nullif(btrim(p.name), ''), u.email::text, '')) ASC,
    p.id ASC
  LIMIT v_page_size
  OFFSET (v_page - 1) * v_page_size;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_beta_testers(text, text, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_beta_testers(text, text, boolean, integer, integer) TO authenticated;
