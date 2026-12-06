-- 73. DESTACADOS E IMAGEN EN public.dance_styles
--
-- Traslada las listas fijas de estilos destacados e imágenes de categorías
-- (STYLE_IMAGES, HOME_CATEGORY_SLUGS, FOOTER_STYLE_SLUGS) desde código a la BD.

ALTER TABLE public.dance_styles
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS image_url text NULL;

UPDATE public.dance_styles AS ds
SET
  is_featured = true,
  image_url = COALESCE(ds.image_url, v.image_url)
FROM (
  VALUES
    ('salsa',         '/categorias/salsa.webp'),
    ('bachata',       '/categorias/bachata.webp'),
    ('heels',         '/categorias/hills.webp'),
    ('reggaeton',     '/categorias/Reggaeton.webp'),
    ('hip-hop',       '/categorias/hiphop.webp'),
    ('urbano',        '/categorias/urbano.webp'),
    ('contemporaneo', '/categorias/comtempo.webp'),
    ('ballet',        '/categorias/ballet.webp'),
    ('jazz-funk',     '/categorias/jazzfunk.webp')
) AS v(slug, image_url)
WHERE ds.slug = v.slug;
