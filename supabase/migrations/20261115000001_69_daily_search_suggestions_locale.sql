-- 69. SUGERENCIAS DIARIAS DE BÚSQUEDA POR LOCALE (daily_search_suggestions)
--
-- Agrega particionamiento por idioma (`locale`: 'es', 'en', 'pt') a la tabla
-- `daily_search_suggestions` y actualiza el constraint de unicidad y la RPC
-- `save_daily_search_suggestions` para soportar `p_locale`.

-- 1. Agregar columna locale con valor por defecto 'es'
ALTER TABLE public.daily_search_suggestions
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es';

-- 2. Eliminar constraint de unicidad anterior sobre (city, suggestion_date, suggestion_hour) si existe
ALTER TABLE public.daily_search_suggestions
  DROP CONSTRAINT IF EXISTS daily_search_suggestions_city_date_hour_key;

-- 3. Crear nuevo constraint de unicidad compuesto (city, suggestion_date, suggestion_hour, locale)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'daily_search_suggestions_city_date_hour_locale_key'
  ) THEN
    ALTER TABLE public.daily_search_suggestions
      ADD CONSTRAINT daily_search_suggestions_city_date_hour_locale_key
      UNIQUE (city, suggestion_date, suggestion_hour, locale);
  END IF;
END $$;

-- 4. Reemplazar la función RPC save_daily_search_suggestions con soporte para p_locale
DROP FUNCTION IF EXISTS public.save_daily_search_suggestions(date, text, jsonb, jsonb, text, integer);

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
BEGIN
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
    COALESCE(p_city, 'Lima'),
    COALESCE(p_hour, 0),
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

GRANT EXECUTE ON FUNCTION public.save_daily_search_suggestions(date, text, jsonb, jsonb, text, integer, text) TO anon, authenticated;
