-- ============================================================
-- KYN-23 pgTAP test: sync_class_styles atomic RPC
--
-- Verifica:
--   1. Permisos: bloqueada para anon, permitida para authenticated.
--   2. Autorización: otro profesor y no-admin sobre clase con teacher_id IS NULL
--      son rechazados con insufficient_privilege (42501).
--   3. Swap atómico: cambia is_main, agrega nuevos estilos, elimina obsoletos
--      activos y garantiza exactamente un is_main = true.
--   4. Preservación de soft-deleted: estilos con dance_styles.deleted_at IS NOT NULL
--      no se borran al editar estilos activos (incluso si antes eran is_main).
--   5. Superusuario / admin: public.is_admin() puede sincronizar clases ajenas y
--      clases de organizador externo (teacher_id IS NULL).
--   6. Atomicidad / rollback: si falla el INSERT/UPSERT (FK o trigger), el swap
--      completo se revierte y la clase conserva su is_main = true anterior.
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(15);

-- ── Fixtures ────────────────────────────────────────────────────────────────

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn23-owner@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN23 Owner","role":"profesor"}'::jsonb,
    now(), now()
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa12'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn23-other@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN23 Other","role":"profesor"}'::jsonb,
    now(), now()
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa13'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn23-admin@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN23 Admin","role":"profesor"}'::jsonb,
    now(), now()
  );

UPDATE public.profiles
   SET is_admin = true
 WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa13'::uuid;

-- Estilos dedicados para el test (ids altos en rango smallint)
INSERT INTO public.dance_styles (id, name, slug, deleted_at) VALUES
  (30001, 'KYN23 Salsa',    'kyn23-salsa',    NULL),
  (30002, 'KYN23 Bachata',  'kyn23-bachata',  NULL),
  (30003, 'KYN23 Timba',    'kyn23-timba',    NULL),
  (30004, 'KYN23 Archivada','kyn23-archivada', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.classes (
  id, teacher_id, title, type, modality, price_type, price, currency,
  contact_mode, status, booking_mode
) VALUES
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11'::uuid,
    'Clase KYN-23 Owner',
    'taller', 'Online', 'Gratis', 0, 'PEN',
    'whatsapp', 'draft', 'none'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12'::uuid,
    NULL,
    'Clase KYN-23 Externa',
    'taller', 'Online', 'Gratis', 0, 'PEN',
    'whatsapp', 'draft', 'none'
  );

INSERT INTO public.class_styles (class_id, style_id, is_main) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid, 30001, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid, 30002, false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid, 30004, false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12'::uuid, 30001, true);

-- ── 1..2: Permisos ──────────────────────────────────────────────────────────

SELECT ok(
  NOT has_function_privilege('anon', 'public.sync_class_styles(uuid, integer[], integer)', 'EXECUTE'),
  'anon no puede ejecutar sync_class_styles'
);

SELECT ok(
  has_function_privilege('authenticated', 'public.sync_class_styles(uuid, integer[], integer)', 'EXECUTE'),
  'authenticated puede ejecutar sync_class_styles'
);

-- ── 3..4: Autorización (otro usuario y teacher_id IS NULL) ──────────────────

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa12', true);

SELECT throws_ok(
  $test$
    SELECT public.sync_class_styles(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid,
      ARRAY[30002],
      30002
    );
  $test$,
  '42501',
  NULL,
  'otro profesor no puede modificar estilos de una clase ajena'
);

SELECT throws_ok(
  $test$
    SELECT public.sync_class_styles(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12'::uuid,
      ARRAY[30002],
      30002
    );
  $test$,
  '42501',
  NULL,
  'un usuario no admin nunca puede modificar una clase con teacher_id IS NULL'
);

-- ── 5..8: Swap atómico + preservación de soft-deleted como dueño ────────────

SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11', true);

SELECT lives_ok(
  $test$
    SELECT public.sync_class_styles(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid,
      ARRAY[30001, 30003],
      30003
    );
  $test$,
  'el dueño puede cambiar el estilo principal y reemplazar estilos activos'
);

RESET ROLE;

SELECT is(
  (SELECT style_id FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid AND is_main = true),
  30003::smallint,
  'el nuevo estilo principal (30003) queda marcado con is_main = true'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid AND is_main = true),
  1,
  'queda exactamente un estilo principal tras el swap'
);

SELECT is(
  (SELECT array_agg(style_id ORDER BY style_id) FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid),
  ARRAY[30001, 30003, 30004]::smallint[],
  'se borra el activo deseleccionado (30002) pero se preserva el archivado (30004)'
);

-- ── 9..10: Admin / Superusuario sobre clase externa (teacher_id IS NULL) ────

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa13', true);

SELECT lives_ok(
  $test$
    SELECT public.sync_class_styles(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12'::uuid,
      ARRAY[30002, 30003],
      30002
    );
  $test$,
  'admin (is_admin = true) puede sincronizar estilos de una clase con teacher_id IS NULL'
);

RESET ROLE;

SELECT is(
  (SELECT style_id FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb12'::uuid AND is_main = true),
  30002::smallint,
  'la clase externa actualizada por admin queda con 30002 como principal'
);

-- ── 11..15: Atomicidad / rollback si falla el upsert tras degradar is_main ──

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11', true);

SELECT throws_ok(
  $test$
    SELECT public.sync_class_styles(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid,
      ARRAY[30001, 32760],
      32760
    );
  $test$,
  '23503',
  NULL,
  'un style_id inexistente falla por FK tras degradar is_main'
);

RESET ROLE;

SELECT is(
  (SELECT style_id FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid AND is_main = true),
  30003::smallint,
  'tras el fallo por FK, la degradación se revierte y 30003 sigue siendo is_main = true'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid AND is_main = true),
  1,
  'tras el rollback, la clase sigue teniendo exactamente un estilo principal'
);

-- Simular también un fallo en trigger durante INSERT en class_styles
CREATE FUNCTION pg_temp.kyn23_fail_style_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.style_id = 30002 THEN
    RAISE EXCEPTION 'SIMULATED_STYLE_INSERT_FAILURE';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER kyn23_fail_style_insert_trg
  BEFORE INSERT ON public.class_styles
  FOR EACH ROW
  EXECUTE FUNCTION pg_temp.kyn23_fail_style_insert();

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa11', true);

SELECT throws_ok(
  $test$
    SELECT public.sync_class_styles(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid,
      ARRAY[30002],
      30002
    );
  $test$,
  'P0001',
  'SIMULATED_STYLE_INSERT_FAILURE',
  'un fallo en INSERT de class_styles propaga el error y revierte la transacción'
);

RESET ROLE;

SELECT is(
  (SELECT style_id FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb11'::uuid AND is_main = true),
  30003::smallint,
  'tras el fallo del trigger, 30003 permanece como is_main = true sin pérdida de principal'
);

DROP TRIGGER kyn23_fail_style_insert_trg ON public.class_styles;

SELECT * FROM finish();

ROLLBACK;
