-- ============================================================
-- pgTAP test: migration 110 — profiles.show_whatsapp DEFAULT false
--
-- Verifica:
--   1. El DEFAULT de public.profiles.show_whatsapp es false.
--   2. Un usuario nuevo creado en auth.users (vía handle_new_user) nace
--      con show_whatsapp = false.
--   3. Un perfil con show_whatsapp = true explícito conserva true.
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(3);

SELECT col_default_is(
  'public', 'profiles', 'show_whatsapp', 'false',
  'profiles.show_whatsapp tiene DEFAULT false'
);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa110'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'authenticated', 'authenticated', 'mig110-default-false@example.test', '', now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"name":"Profe OptIn","role":"profesor"}'::jsonb,
  now(), now()
);

SELECT is(
  (SELECT show_whatsapp FROM public.profiles WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa110'::uuid),
  false,
  'handle_new_user crea el perfil con show_whatsapp = false por defecto'
);

UPDATE public.profiles
   SET whatsapp = '+51987654321', show_whatsapp = true
 WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa110'::uuid;

SELECT is(
  (SELECT show_whatsapp FROM public.profiles WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa110'::uuid),
  true,
  'Opt-in explícito permite guardar show_whatsapp = true'
);

SELECT * FROM finish();

ROLLBACK;
