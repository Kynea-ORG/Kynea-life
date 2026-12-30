-- 112. Una proyección privada para el índice léxico y la reconciliación semántica.
-- El documento nunca incluye contactos, enlaces ni datos de class_access (M81).
CREATE TABLE public.class_search_index (
  class_id uuid PRIMARY KEY REFERENCES public.classes(id) ON DELETE CASCADE,
  search_vector tsvector NOT NULL,
  embedding_input jsonb NOT NULL,
  content_version uuid NOT NULL DEFAULT gen_random_uuid(),
  embedding_version uuid,
  embedding_model text
);
ALTER TABLE public.class_search_index ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_search_index FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.class_search_index TO service_role;

CREATE FUNCTION search_internal.refresh_class(p_id uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  -- Serializar cambios concurrentes de la clase y sus relaciones antes de leer.
  PERFORM 1 FROM public.class_search_index WHERE class_id = p_id FOR UPDATE;

  INSERT INTO public.class_search_index AS idx (class_id, search_vector, embedding_input)
  SELECT c.id,
    setweight(to_tsvector('simple', search_internal.normalize_search_text(concat_ws(' ',
      c.title, array_to_string(s.names,' '), p.name, c.external_organizer_name))), 'A') ||
    setweight(to_tsvector('simple', search_internal.normalize_search_text(concat_ws(' ',
      l.name, c.modality, CASE c.modality WHEN 'Presencial' THEN 'in-person in person'
        WHEN 'Online' THEN 'virtual en línea remoto' END,
      c.type, CASE c.type
        WHEN 'taller' THEN 'workshop oficina'
        WHEN 'clase-suelta' THEN 'clase suelta drop-in single class aula avulsa'
        WHEN 'programa' THEN 'program programme curso course'
        WHEN 'masterclass' THEN 'master class clase magistral aula magna'
        WHEN 'evento' THEN 'event'
        WHEN 'workshop' THEN 'workshop' END,
      v.name, v.district, v.city))), 'B') ||
    setweight(to_tsvector('simple', search_internal.normalize_search_text(concat_ws(' ',
      array_to_string(c.requirements,' '), array_to_string(c.to_bring,' '),
      array_to_string(c.footwear,' '), c.clothing, array_to_string(c.what_you_learn,' '),
      c.for_whom, c.short_description, c.full_description, c.age_group))), 'C'),
    jsonb_build_object(
      'title', c.title, 'teacherName', p.name, 'externalOrganizerName', c.external_organizer_name,
      'styles', coalesce(s.names,'{}'), 'type', c.type, 'modality', c.modality, 'level', l.name,
      'venueName', v.name, 'district', v.district, 'city', v.city,
      'requirements', c.requirements, 'toBring', c.to_bring, 'footwear', c.footwear,
      'clothing', c.clothing, 'whatYouLearn', c.what_you_learn, 'forWhom', c.for_whom,
      'shortDescription', c.short_description, 'fullDescription', c.full_description,
      'ageGroup', c.age_group, 'price', c.price, 'currency', c.currency)
  FROM public.classes c
  LEFT JOIN public.public_profiles p ON p.id = c.teacher_id
  LEFT JOIN public.class_levels l ON l.id = c.level_id
  LEFT JOIN public.venues v ON v.id = c.venue_id
  LEFT JOIN LATERAL (
    SELECT array_agg(DISTINCT label ORDER BY label) AS names
    FROM public.class_styles cs JOIN public.dance_styles d ON d.id = cs.style_id
    CROSS JOIN LATERAL unnest(ARRAY[d.name, d.translations->>'es',
      d.translations->>'en', d.translations->>'pt']) label
    WHERE cs.class_id = c.id AND d.deleted_at IS NULL AND btrim(label) <> ''
  ) s ON true
  WHERE c.id = p_id
  ON CONFLICT (class_id) DO UPDATE SET search_vector = excluded.search_vector,
    embedding_input = excluded.embedding_input, content_version = gen_random_uuid()
  WHERE idx.embedding_input IS DISTINCT FROM excluded.embedding_input
     OR idx.search_vector IS DISTINCT FROM excluded.search_vector;
END
$$;
REVOKE ALL ON FUNCTION search_internal.refresh_class(uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION search_internal.refresh_related_classes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'classes' THEN PERFORM search_internal.refresh_class(NEW.id);
    WHEN 'class_styles' THEN
      IF TG_OP <> 'INSERT' THEN PERFORM search_internal.refresh_class(OLD.class_id); END IF;
      IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.class_id <> OLD.class_id) THEN
        PERFORM search_internal.refresh_class(NEW.class_id);
      END IF;
    WHEN 'dance_styles' THEN
      PERFORM search_internal.refresh_class(class_id) FROM public.class_styles
        WHERE style_id = NEW.id ORDER BY class_id;
    WHEN 'profiles' THEN
      PERFORM search_internal.refresh_class(id) FROM public.classes WHERE teacher_id = NEW.id ORDER BY id;
    WHEN 'venues' THEN
      PERFORM search_internal.refresh_class(id) FROM public.classes WHERE venue_id = NEW.id ORDER BY id;
    WHEN 'class_levels' THEN
      PERFORM search_internal.refresh_class(id) FROM public.classes WHERE level_id = NEW.id ORDER BY id;
  END CASE;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION search_internal.refresh_related_classes() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER class_search_insert AFTER INSERT ON public.classes
  FOR EACH ROW EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_update AFTER UPDATE OF title, teacher_id, external_organizer_name,
  type, modality, venue_id, level_id, requirements, to_bring, footwear, clothing, what_you_learn,
  for_whom, short_description, full_description, age_group, price, currency ON public.classes
  FOR EACH ROW WHEN (
    (OLD.title, OLD.teacher_id, OLD.external_organizer_name, OLD.type, OLD.modality, OLD.venue_id,
     OLD.level_id, OLD.requirements, OLD.to_bring, OLD.footwear, OLD.clothing, OLD.what_you_learn,
     OLD.for_whom, OLD.short_description, OLD.full_description, OLD.age_group, OLD.price, OLD.currency)
    IS DISTINCT FROM
    (NEW.title, NEW.teacher_id, NEW.external_organizer_name, NEW.type, NEW.modality, NEW.venue_id,
     NEW.level_id, NEW.requirements, NEW.to_bring, NEW.footwear, NEW.clothing, NEW.what_you_learn,
     NEW.for_whom, NEW.short_description, NEW.full_description, NEW.age_group, NEW.price, NEW.currency))
  EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_link AFTER INSERT OR DELETE ON public.class_styles
  FOR EACH ROW EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_move AFTER UPDATE OF class_id, style_id ON public.class_styles
  FOR EACH ROW WHEN ((OLD.class_id, OLD.style_id) IS DISTINCT FROM (NEW.class_id, NEW.style_id))
  EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_style AFTER UPDATE OF name, translations, deleted_at ON public.dance_styles
  FOR EACH ROW WHEN ((OLD.name, OLD.translations, OLD.deleted_at) IS DISTINCT FROM
                     (NEW.name, NEW.translations, NEW.deleted_at))
  EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_teacher AFTER UPDATE OF name, role ON public.profiles
  FOR EACH ROW WHEN ((OLD.name, OLD.role) IS DISTINCT FROM (NEW.name, NEW.role))
  EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_venue AFTER UPDATE OF name, district, city ON public.venues
  FOR EACH ROW WHEN ((OLD.name, OLD.district, OLD.city) IS DISTINCT FROM (NEW.name, NEW.district, NEW.city))
  EXECUTE FUNCTION search_internal.refresh_related_classes();
CREATE TRIGGER class_search_level AFTER UPDATE OF name ON public.class_levels
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION search_internal.refresh_related_classes();

DO $$ BEGIN
  PERFORM search_internal.refresh_class(id) FROM public.classes;
END $$;
CREATE INDEX class_search_vector_gin ON public.class_search_index USING gin (search_vector);

-- Construir prefijos AND desde lexemas ya parseados. Nunca interpretar operadores del usuario.
CREATE FUNCTION search_internal.class_query(q text) RETURNS tsquery
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT string_agg(quote_literal(word) || ':*', ' & ')::tsquery
  FROM unnest(tsvector_to_array(to_tsvector('simple', search_internal.normalize_search_text(left(q,120))))) word
$$;

-- Misma regla que hasNoRequirements: la opción del wizard "Sin experiencia
-- previa" no impone una condición, salvo que se haya marcado otra exigencia.
CREATE FUNCTION search_internal.no_requirements(items text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT NOT EXISTS (SELECT FROM unnest(items) item
    WHERE search_internal.normalize_search_text(item) NOT IN ('','sin requisitos','sin experiencia previa'))
$$;

-- Filtrar antes de paginar. El cliente hidrata sólo una página de IDs por vez con CLASS_SELECT.
CREATE FUNCTION public.search_published_class_ids(
  p_query text, p_filters jsonb DEFAULT '{}', p_offset int DEFAULT 0, p_limit int DEFAULT 100
) RETURNS TABLE(id uuid) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  RETURN QUERY
  WITH args AS (SELECT search_internal.class_query(p_query) AS q)
  SELECT c.id FROM args, public.class_search_index i
  JOIN public.classes c ON i.class_id = c.id
  LEFT JOIN public.venues v ON v.id = c.venue_id
  LEFT JOIN public.class_levels l ON l.id = c.level_id
  WHERE c.status = 'published'
    AND search_internal.class_is_current(c.id, c.end_date, now() AT TIME ZONE 'America/Lima')
    AND (p_query IS NULL OR i.search_vector @@ args.q)
    AND (jsonb_typeof(p_filters->'types') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_filters->'types') = 0
      OR p_filters->'types' ? c.type)
    AND (jsonb_typeof(p_filters->'modalities') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_filters->'modalities') = 0
      OR p_filters->'modalities' ? c.modality)
    AND (jsonb_typeof(p_filters->'levels') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_filters->'levels') = 0
      OR p_filters->'levels' ? l.name)
    AND (jsonb_typeof(p_filters->'styles') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_filters->'styles') = 0
      OR EXISTS (SELECT FROM public.class_styles cs
        JOIN public.dance_styles d ON cs.style_id = d.id
        WHERE cs.class_id = c.id AND d.deleted_at IS NULL AND p_filters->'styles' ? d.name))
    AND (jsonb_typeof(p_filters->'days') IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_filters->'days') = 0
      OR EXISTS (SELECT FROM public.class_schedules s
        WHERE s.class_id = c.id AND p_filters->'days' ? s.day_of_week::text))
    AND (nullif(btrim(p_filters->>'city'), '') IS NULL
      OR strpos(search_internal.normalize_search_text(coalesce(v.city, '')),
                search_internal.normalize_search_text(p_filters->>'city')) > 0)
    AND (nullif(btrim(p_filters->>'district'), '') IS NULL
      OR strpos(search_internal.normalize_search_text(coalesce(v.district, '')),
                search_internal.normalize_search_text(p_filters->>'district')) > 0)
    AND (nullif(btrim(p_filters->>'country'), '') IS NULL
      OR v.country_code = btrim(p_filters->>'country'))
    AND (p_filters->>'withSpots' IS DISTINCT FROM 'true' OR c.available_spots > 0)
    AND (p_filters->>'noRequirements' IS DISTINCT FROM 'true' OR search_internal.no_requirements(c.requirements))
    AND (p_filters->>'womenTeachers' IS DISTINCT FROM 'true' OR EXISTS (
      SELECT FROM public.public_profiles p WHERE p.id = c.teacher_id AND p.role = 'profesor' AND p.is_woman))
  ORDER BY ts_rank(i.search_vector, args.q) DESC NULLS LAST, c.published_at DESC NULLS LAST, c.id
  LIMIT least(greatest(p_limit,1),100) OFFSET greatest(p_offset,0);
END
$$;
REVOKE ALL ON FUNCTION public.search_published_class_ids(text,jsonb,int,int) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_published_class_ids(text,jsonb,int,int) TO anon, authenticated, service_role;

-- Si pgvector vive en extensions, el guard INVOKER de M100 necesita su
-- operador de igualdad para NEW.embedding IS DISTINCT FROM OLD.embedding.
-- Se conserva el guard completo, incluida la prohibición de reasignar series.
DO $migration$
BEGIN
  IF EXISTS (SELECT FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
             WHERE e.extname = 'vector' AND n.nspname = 'extensions') THEN
    ALTER FUNCTION public.protect_class_internal_columns() SET search_path = pg_catalog, public, extensions;
  END IF;
END
$migration$;

-- Preserva classes.updated_at cuando store_class_embedding solo escribe el vector,
-- sin modificar el trigger compartido set_updated_at_classes (M06) ni el guard M100.
CREATE FUNCTION search_internal.preserve_class_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user IN ('postgres', 'service_role', 'supabase_admin')
     AND current_setting('search_internal.skip_updated_at', true) = 'on' THEN
    NEW.updated_at := OLD.updated_at;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION search_internal.preserve_class_updated_at() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER z_classes_preserve_updated_at
  BEFORE UPDATE OF embedding ON public.classes
  FOR EACH ROW EXECUTE FUNCTION search_internal.preserve_class_updated_at();

-- M100 impide escribir embeddings al cliente. El worker compara y escribe bajo
-- bloqueo, en el mismo orden que el trigger de classes. Una edición gana siempre.
CREATE FUNCTION public.store_class_embedding(p_id uuid, p_version uuid, p_model text, p_embedding vector(768))
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM 1 FROM public.classes WHERE id = p_id AND status = 'published' FOR UPDATE;
  IF NOT FOUND OR p_embedding IS NULL THEN RETURN false; END IF;
  UPDATE public.class_search_index SET embedding_version = p_version, embedding_model = p_model
    WHERE class_id = p_id AND content_version = p_version;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM set_config('search_internal.skip_updated_at', 'on', true);
  UPDATE public.classes SET embedding = p_embedding WHERE id = p_id;
  IF NOT FOUND THEN
    PERFORM set_config('search_internal.skip_updated_at', 'off', true);
    RAISE EXCEPTION 'No se actualizó el embedding';
  END IF;
  PERFORM set_config('search_internal.skip_updated_at', 'off', true);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION public.store_class_embedding(uuid,uuid,text,vector) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.store_class_embedding(uuid,uuid,text,vector) TO service_role;

DROP FUNCTION public.match_classes_hybrid(vector,text,text,text,numeric,int[],text,text,text,float,int);
CREATE FUNCTION public.match_classes_hybrid(
  query_embedding vector(768) DEFAULT NULL, filter_style text DEFAULT NULL,
  filter_district text DEFAULT NULL, filter_city text DEFAULT NULL, filter_max_price numeric DEFAULT NULL,
  filter_days int[] DEFAULT NULL, filter_modality text DEFAULT NULL, filter_level text DEFAULT NULL,
  filter_age_group text DEFAULT NULL, match_threshold float DEFAULT 0.0, match_count int DEFAULT 20,
  p_query text DEFAULT NULL, filter_type text DEFAULT NULL, filter_no_requirements boolean DEFAULT false,
  p_model text DEFAULT NULL
) RETURNS TABLE(id uuid, similarity float)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, extensions
SET plan_cache_mode = force_custom_plan AS $$
BEGIN
  RETURN QUERY
  WITH args AS (SELECT search_internal.class_query(p_query) AS q),
  scored AS MATERIALIZED (
    SELECT c.id, c.views_count, c.created_at,
      CASE WHEN i.search_vector @@ args.q THEN ts_rank(i.search_vector, args.q) END AS lexical,
      CASE WHEN query_embedding IS NOT NULL AND c.embedding IS NOT NULL
        AND i.content_version = i.embedding_version AND (p_model IS NULL OR i.embedding_model = p_model)
        THEN nullif(1 - (c.embedding <=> query_embedding), 'NaN'::float8) END AS cosine
    FROM args, public.classes c
    JOIN public.class_search_index i ON i.class_id = c.id
    LEFT JOIN public.venues v ON c.venue_id = v.id
    LEFT JOIN public.class_levels l ON l.id = c.level_id
    WHERE c.status = 'published'
      AND search_internal.class_is_current(c.id, c.end_date, now() AT TIME ZONE 'America/Lima')
      AND (filter_type IS NULL OR c.type = filter_type)
      AND (NOT coalesce(filter_no_requirements, false) OR search_internal.no_requirements(c.requirements))
      AND (filter_max_price IS NULL OR c.price <= filter_max_price)
      AND (filter_modality IS NULL OR lower(c.modality) = lower(filter_modality))
      AND (filter_age_group IS NULL OR c.age_group ILIKE '%' || filter_age_group || '%')
      AND (filter_city IS NULL OR v.city ILIKE '%' || filter_city || '%')
      AND (filter_district IS NULL OR v.district ILIKE '%' || filter_district || '%')
      AND (filter_style IS NULL OR EXISTS (
        SELECT FROM jsonb_array_elements_text(i.embedding_input->'styles') s
        WHERE strpos(search_internal.normalize_search_text(s),search_internal.normalize_search_text(filter_style)) > 0))
      AND (filter_level IS NULL OR l.name ILIKE '%' || filter_level || '%')
      AND (filter_days IS NULL OR EXISTS (SELECT FROM public.class_schedules sched
        WHERE sched.class_id = c.id AND sched.day_of_week = ANY(filter_days)))
      AND (query_embedding IS NOT NULL OR p_query IS NULL OR i.search_vector @@ args.q)
  ), ranked AS (
    SELECT s.*,
      CASE WHEN lexical IS NOT NULL THEN row_number() OVER (ORDER BY lexical DESC NULLS LAST, s.id) END AS lr,
      CASE WHEN cosine >= match_threshold THEN
        row_number() OVER (ORDER BY cosine DESC NULLS LAST, s.id) END AS vr
    FROM scored s
    WHERE lexical IS NOT NULL OR cosine >= match_threshold
      OR (p_query IS NULL AND query_embedding IS NULL)
  )
  SELECT r.id, r.cosine FROM ranked r
  ORDER BY coalesce(1.0/(60+r.lr),0) + coalesce(1.0/(60+r.vr),0) DESC,
    r.cosine DESC NULLS LAST, r.views_count DESC, r.created_at DESC, r.id
  LIMIT greatest(coalesce(match_count,20),0);
END
$$;
REVOKE ALL ON FUNCTION public.match_classes_hybrid(vector,text,text,text,numeric,int[],text,text,text,float,int,text,text,boolean,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.match_classes_hybrid(vector,text,text,text,numeric,int[],text,text,text,float,int,text,text,boolean,text)
  TO anon, authenticated, service_role;
