-- 78. REVOCAR EJECUCIÓN ANÓNIMA/AUTENTICADA DE save_daily_search_suggestions (KYN-2)
--
-- `save_daily_search_suggestions` es SECURITY DEFINER y tenía GRANT EXECUTE para
-- `anon` y `authenticated`, permitiendo que cualquier visitante con la anon key
-- sobrescribiera `quick_prompts` y `placeholders` globales del Home.
--
-- Esta migración:
-- 1. Añade validación de forma y tamaño de `p_quick_prompts` y `p_placeholders`
--    (defensa en profundidad sin modificar la firma).
-- 2. Revoca EXECUTE de PUBLIC, anon y authenticated, y lo restringe a service_role.

CREATE OR REPLACE FUNCTION public.save_daily_search_suggestions(
  p_date date,
  p_weekday text,
  p_quick_prompts jsonb,
  p_placeholders jsonb,
  p_city text DEFAULT 'Lima',
  p_hour integer DEFAULT 0,
  p_locale text DEFAULT 'es'
)
RETURNS public.daily_search_suggestions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_row public.daily_search_suggestions;
  v_locale text := CASE WHEN p_locale IN ('es', 'en', 'pt') THEN p_locale ELSE 'es' END;
  v_hour integer := COALESCE(p_hour, 0);
  v_city text := COALESCE(p_city, 'Lima');
BEGIN
  IF p_quick_prompts IS NULL OR jsonb_typeof(p_quick_prompts) <> 'array' THEN
    RAISE EXCEPTION 'p_quick_prompts must be a JSON array';
  END IF;

  IF p_placeholders IS NULL OR jsonb_typeof(p_placeholders) <> 'array' THEN
    RAISE EXCEPTION 'p_placeholders must be a JSON array';
  END IF;

  IF jsonb_array_length(p_quick_prompts) > 20 OR jsonb_array_length(p_placeholders) > 20 THEN
    RAISE EXCEPTION 'suggestions arrays exceed maximum allowed length (20)';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_quick_prompts) AS elem
    WHERE jsonb_typeof(elem) <> 'string' OR char_length(elem #>> '{}') > 200
  ) THEN
    RAISE EXCEPTION 'p_quick_prompts items must be strings of at most 200 characters';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_placeholders) AS elem
    WHERE jsonb_typeof(elem) <> 'string' OR char_length(elem #>> '{}') > 200
  ) THEN
    RAISE EXCEPTION 'p_placeholders items must be strings of at most 200 characters';
  END IF;

  IF v_hour < 0 OR v_hour > 23 THEN
    RAISE EXCEPTION 'p_hour must be between 0 and 23';
  END IF;

  INSERT INTO public.daily_search_suggestions (
    suggestion_date,
    weekday,
    quick_prompts,
    placeholders,
    city,
    suggestion_hour,
    locale,
    updated_at
  ) VALUES (
    p_date,
    p_weekday,
    p_quick_prompts,
    p_placeholders,
    v_city,
    v_hour,
    v_locale,
    now()
  )
  ON CONFLICT (city, suggestion_date, suggestion_hour, locale)
  DO UPDATE SET
    weekday = EXCLUDED.weekday,
    quick_prompts = EXCLUDED.quick_prompts,
    placeholders = EXCLUDED.placeholders,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_daily_search_suggestions(date, text, jsonb, jsonb, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_daily_search_suggestions(date, text, jsonb, jsonb, text, integer, text) TO service_role;
