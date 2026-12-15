-- =============================================================================
-- 103 — Garantía de un único estilo principal por clase en class_styles
-- =============================================================================
-- Con la selección múltiple de estilos de baile, una clase puede tener varios
-- registros en public.class_styles y el usuario elige cuál es el principal
-- (is_main = true), el cual define la categoría en la URL canónica
-- /{categoria}/{tipo}/{slug}.
--
-- Este índice único parcial garantiza a nivel de base de datos que ninguna
-- clase pueda tener más de una fila con is_main = true al mismo tiempo.
-- Antes de crear el índice, se ejecuta una limpieza defensiva para degradar
-- a secundario cualquier duplicado histórico con is_main = true (conservando
-- el menor style_id de forma determinista).
-- =============================================================================

WITH ranked_main AS (
  SELECT
    class_id,
    style_id,
    ROW_NUMBER() OVER (PARTITION BY class_id ORDER BY style_id ASC) AS rn
  FROM public.class_styles
  WHERE is_main = true
)
UPDATE public.class_styles cs
SET is_main = false
FROM ranked_main rm
WHERE cs.class_id = rm.class_id
  AND cs.style_id = rm.style_id
  AND rm.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS class_styles_one_main_per_class_idx
  ON public.class_styles (class_id)
  WHERE is_main;
