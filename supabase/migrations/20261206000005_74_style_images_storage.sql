-- 74. STORAGE BUCKET PARA IMÁGENES DE CATEGORÍAS (dance_styles)
--
-- Bucket público dedicado para imágenes de estilos/categorías de baile.
-- Sin políticas de INSERT/UPDATE/DELETE para usuarios autenticados:
-- las subidas/reemplazos se ejecutan solo desde el Server Action de admin
-- usando createAdminClient() (service role) tras validar fetchIsAdmin().

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'style-images',
  'style-images',
  true,
  5242880,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "style_images_read" ON storage.objects;

CREATE POLICY "style_images_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'style-images');
