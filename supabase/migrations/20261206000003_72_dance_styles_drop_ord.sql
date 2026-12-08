-- 72. ELIMINAR COLUMNA ord DE public.dance_styles
--
-- Los estilos de baile se ordenan siempre alfabéticamente por name en todas las
-- consultas; la columna ord deja de existir junto con el índice idx_dance_styles_active_ord.

DROP INDEX IF EXISTS public.idx_dance_styles_active_ord;

ALTER TABLE public.dance_styles
  DROP COLUMN IF EXISTS ord;

CREATE INDEX IF NOT EXISTS idx_dance_styles_active_name
  ON public.dance_styles (name)
  WHERE deleted_at IS NULL;
