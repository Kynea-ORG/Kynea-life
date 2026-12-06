-- 71. SOFT DELETE EN ESTILOS DE BAILE (dance_styles.deleted_at)
--
-- Permite desactivar (soft delete) y restaurar categorías/estilos desde el
-- panel admin sin romper referencias históricas en class_styles o profile_styles.

ALTER TABLE public.dance_styles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_dance_styles_active_ord
  ON public.dance_styles (ord, name)
  WHERE deleted_at IS NULL;
