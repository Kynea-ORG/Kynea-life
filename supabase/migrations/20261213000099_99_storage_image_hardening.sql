-- ── 99. HARDENING DE STORAGE: CLASS-IMAGES Y BLOG-IMAGES (KYN-16) ───────────
--
-- 1. Enforce MIME allowlist y límite de 5 MiB en ambos buckets (alineado con
--    `style-images` en migración 74 y `lib/classes/imageValidation.ts`).
-- 2. Cerrar INSERT directo a `authenticated`: las subidas pasan solo por
--    Server Actions / helpers server-side usando `createAdminClient()` tras
--    validar autenticación, rol, rate limit y magic bytes.
-- 3. Mantener SELECT público (`class_images_read`, `blog_images_read`) y
--    DELETE del dueño (`class_images_delete`, usado al reemplazar foto/portada
--    de perfil en PerfilClient).

UPDATE storage.buckets
SET
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp']
WHERE id IN ('class-images', 'blog-images');

DROP POLICY IF EXISTS "class_images_upload" ON storage.objects;
DROP POLICY IF EXISTS "blog_images_upload" ON storage.objects;
