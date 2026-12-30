-- 111. Predictor público. Antes de desplegar, verificar que PostgREST no
-- exponga search_internal. No mover extensiones ya instaladas en otro esquema.
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA IF NOT EXISTS search_internal;
REVOKE CREATE ON SCHEMA search_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA search_internal TO PUBLIC;

CREATE OR REPLACE FUNCTION search_internal.strip_controls_and_trim(p_input text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
SET search_path = pg_catalog AS $$
  SELECT btrim(regexp_replace(p_input, '[[:cntrl:]]+', ' ', 'g'))
$$;

DO $migration$
DECLARE
  ua name;
  trgm name;
  ua_func regprocedure;
  actor name;
BEGIN
  SELECT n.nspname INTO ua FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'unaccent';
  SELECT n.nspname INTO trgm FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm';
  IF ua IS NULL OR trgm IS NULL THEN
    RAISE EXCEPTION '111: faltan esquemas de unaccent o pg_trgm';
  END IF;
  ua_func := to_regprocedure(format('%I.unaccent(regdictionary,text)', ua));
  IF ua_func IS NULL OR NOT EXISTS (SELECT FROM pg_ts_dict WHERE dictnamespace = ua::regnamespace AND dictname = 'unaccent') THEN
    RAISE EXCEPTION '111: falta la función o diccionario unaccent en %', ua;
  END IF;
  IF NOT EXISTS (
    SELECT FROM pg_opclass op JOIN pg_am am ON am.oid = op.opcmethod
    WHERE op.opcnamespace = trgm::regnamespace AND op.opcname = 'gin_trgm_ops' AND am.amname = 'gin'
  ) THEN
    RAISE EXCEPTION '111: no existe %.gin_trgm_ops', trgm;
  END IF;

  -- M108 es INVOKER. M32 y el mantenimiento de los índices pueden correr
  -- con propietarios diferentes al rol de la migración.
  FOR actor IN
    SELECT unnest(ARRAY['anon','authenticated','service_role',current_user]::name[])
    UNION SELECT pg_get_userbyid(relowner) FROM pg_class
      WHERE oid IN ('public.classes'::regclass, 'public.profiles'::regclass)
    UNION SELECT pg_get_userbyid(proowner) FROM pg_proc
      WHERE pronamespace = 'public'::regnamespace AND proname IN ('handle_new_user','update_class_atomic')
  LOOP
    IF NOT has_schema_privilege(actor, ua, 'USAGE') OR NOT has_function_privilege(actor, ua_func, 'EXECUTE') THEN
      RAISE EXCEPTION '111: % necesita USAGE en % y EXECUTE en %.unaccent(regdictionary,text)', actor, ua, ua;
    END IF;
    IF actor IN ('anon','authenticated','service_role') AND has_schema_privilege(actor,'search_internal','CREATE') THEN
      RAISE EXCEPTION '111: % no debe poder crear objetos en search_internal', actor;
    END IF;
  END LOOP;

  -- El diccionario debe mantenerse fijo. Si cambian sus reglas o esta función,
  -- reconstruir AMBOS índices con REINDEX antes de volver a servir búsquedas.
  EXECUTE format($ddl$
    CREATE OR REPLACE FUNCTION search_internal.normalize_search_text(p_input text)
    RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
    SET search_path = pg_catalog AS $fn$
      SELECT btrim(regexp_replace(search_internal.strip_controls_and_trim(
        %I.unaccent(%L::regdictionary, lower(p_input))), '[[:space:]]+', ' ', 'g'))
    $fn$
  $ddl$, ua, format('%I.unaccent', ua));

  EXECUTE format($ddl$
    CREATE INDEX IF NOT EXISTS idx_classes_published_title_trgm ON public.classes
    USING gin (search_internal.normalize_search_text(title) %I.gin_trgm_ops)
    WHERE status = 'published'
  $ddl$, trgm);
  EXECUTE format($ddl$
    CREATE INDEX IF NOT EXISTS idx_profiles_public_name_trgm ON public.profiles
    USING gin (search_internal.normalize_search_text(name) %I.gin_trgm_ops)
    WHERE role IN ('profesor','academia')
  $ddl$, trgm);
END
$migration$;

-- M109 es exclusiva de service_role. Usar el mismo minuto HH:mm que
-- isClassExpired y cualquiera de los turnos nocturnos del último día.
CREATE OR REPLACE FUNCTION search_internal.class_is_current(
  p_id uuid, p_end date, p_now_lima timestamp
) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog AS $$
  SELECT p_end IS NULL OR p_end >= p_now_lima::date OR (
    p_end = p_now_lima::date - 1 AND EXISTS (
      SELECT FROM public.class_schedules cs
      WHERE cs.class_id = p_id AND cs.day_of_week = extract(isodow FROM p_end)::int - 1
        AND date_trunc('minute', cs.end_time) < date_trunc('minute', cs.start_time)
        AND date_trunc('minute', p_now_lima::time) < date_trunc('minute', cs.end_time)
    )
  )
$$;

GRANT EXECUTE ON FUNCTION search_internal.strip_controls_and_trim(text),
  search_internal.normalize_search_text(text),
  search_internal.class_is_current(uuid,date,timestamp) TO PUBLIC;

CREATE OR REPLACE FUNCTION public.suggest_home_search(
  p_query text, p_class_limit int DEFAULT 4, p_profile_limit int DEFAULT 3
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public
SET plan_cache_mode = force_custom_plan
AS $$
DECLARE
  empty_result constant jsonb := '{"classes":[],"profiles":[]}';
  v_now_lima timestamp := now() AT TIME ZONE 'America/Lima';
  v_class_limit int := least(greatest(coalesce(p_class_limit, 4), 1), 8);
  v_profile_limit int := least(greatest(coalesce(p_profile_limit, 3), 1), 6);
  v_q text;
  v_escaped_q text;
  v_prefix text;
  v_word text;
  v_contains text;
  v_classes jsonb;
  v_profiles jsonb;
BEGIN
  IF p_query IS NULL OR octet_length(p_query) > 512 THEN RETURN empty_result; END IF;
  v_q := search_internal.normalize_search_text(p_query);
  IF char_length(v_q) NOT BETWEEN 2 AND 120 THEN RETURN empty_result; END IF;
  v_escaped_q := replace(replace(replace(v_q, '!', '!!'), '%', '!%'), '_', '!_');
  v_prefix := v_escaped_q || '%';
  v_word := '% ' || v_prefix;
  v_contains := '%' || v_prefix;

  -- La aprobación se exige al sugerir perfiles. Para clases rigen M67 y RLS,
  -- incluidos los organizadores externos sin teacher_id.
  SELECT coalesce(jsonb_agg(r.item ORDER BY r.rank_prio, r.views_count DESC NULLS LAST,
    r.published_at DESC NULLS LAST, r.id), '[]'::jsonb) INTO v_classes
  FROM (
    SELECT c.id, c.views_count, c.published_at,
      CASE WHEN n.title = v_q THEN 0 WHEN n.title LIKE v_prefix ESCAPE '!' THEN 1
           WHEN n.title LIKE v_word ESCAPE '!' THEN 2 ELSE 3 END AS rank_prio,
      jsonb_build_object(
        'id', c.id, 'slug', search_internal.strip_controls_and_trim(c.slug),
        'title', search_internal.strip_controls_and_trim(c.title), 'type', c.type,
        'teacher_id', c.teacher_id, 'style_slug', s.slug,
        'main_style', CASE WHEN s.deleted_at IS NULL THEN jsonb_build_object(
          'name', s.name, 'slug', s.slug, 'translations', s.translations) END
      ) AS item
    FROM public.classes c
    CROSS JOIN LATERAL (SELECT search_internal.normalize_search_text(c.title) AS title) n
    LEFT JOIN LATERAL (
      SELECT ds.name, search_internal.strip_controls_and_trim(ds.slug) AS slug,
        ds.translations, ds.deleted_at
      FROM public.class_styles cs JOIN public.dance_styles ds ON ds.id = cs.style_id
      WHERE cs.class_id = c.id ORDER BY cs.is_main DESC, ds.id ASC LIMIT 1
    ) s ON true
    WHERE c.status = 'published'
      AND nullif(search_internal.strip_controls_and_trim(c.slug), '') IS NOT NULL
      AND nullif(search_internal.strip_controls_and_trim(c.title), '') IS NOT NULL
      AND nullif(s.slug, '') IS NOT NULL
      AND search_internal.class_is_current(c.id, c.end_date, v_now_lima)
      AND ((char_length(v_q) = 2 AND (n.title LIKE v_prefix ESCAPE '!' OR n.title LIKE v_word ESCAPE '!'))
        OR (char_length(v_q) >= 3 AND n.title LIKE v_contains ESCAPE '!'))
    ORDER BY rank_prio, c.views_count DESC NULLS LAST, c.published_at DESC NULLS LAST, c.id
    LIMIT v_class_limit
  ) r;

  SELECT coalesce(jsonb_agg(r.item ORDER BY r.rank_prio, r.views_count DESC NULLS LAST,
    r.name, r.id), '[]'::jsonb) INTO v_profiles
  FROM (
    SELECT p.id, p.views_count, p.name,
      CASE WHEN n.name = v_q THEN 0 WHEN n.name LIKE v_prefix ESCAPE '!' THEN 1
           WHEN n.name LIKE v_word ESCAPE '!' THEN 2 ELSE 3 END AS rank_prio,
      jsonb_build_object('id', p.id, 'slug', search_internal.strip_controls_and_trim(p.slug),
        'name', search_internal.strip_controls_and_trim(p.name), 'role', p.role,
        'photo_url', p.photo_url) AS item
    FROM public.public_profiles p
    CROSS JOIN LATERAL (SELECT search_internal.normalize_search_text(p.name) AS name) n
    WHERE (p.role = 'profesor' OR (p.role = 'academia' AND p.academia_approved_at IS NOT NULL))
      AND nullif(search_internal.strip_controls_and_trim(p.slug), '') IS NOT NULL
      AND nullif(search_internal.strip_controls_and_trim(p.name), '') IS NOT NULL
      AND ((char_length(v_q) = 2 AND (n.name LIKE v_prefix ESCAPE '!' OR n.name LIKE v_word ESCAPE '!'))
        OR (char_length(v_q) >= 3 AND n.name LIKE v_contains ESCAPE '!'))
    ORDER BY rank_prio, p.views_count DESC NULLS LAST, p.name, p.id
    LIMIT v_profile_limit
  ) r;
  RETURN jsonb_build_object('classes', v_classes, 'profiles', v_profiles);
END
$$;

REVOKE ALL ON FUNCTION public.suggest_home_search(text,int,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.suggest_home_search(text,int,int) TO anon, authenticated, service_role;
