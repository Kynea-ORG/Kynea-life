-- ============================================================
-- KYN-25 pgTAP test: update_class_atomic transactional RPC
--
-- Verifica:
--   1. Permisos: bloqueada para anon, permitida para authenticated.
--   2. Autorización: otro profesor, no-admin sobre clase con teacher_id IS NULL,
--      y no-admin intentando mutar columnas de superusuario son rechazados con
--      insufficient_privilege (42501).
--   3. Actualización atómica feliz: actualiza `classes`, reemplaza `class_styles`
--      preservando soft-deleted, sincroniza `class_schedules` (upsert + delete
--      de obsoletos) y sincroniza `class_access` (upsert y borrado).
--   4. Atomicidad / rollback completo:
--      a) Si falla `sync_class_styles` (FK inexistente), se revierte el UPDATE
--         de `classes` (título/precio/status) y no se tocan horarios ni acceso.
--      b) Si falla `class_schedules` (day_of_week fuera de rango 0..6), se
--         revierte `classes` y `class_styles`.
--   5. Superusuario / admin: `public.is_admin()` puede actualizar clases ajenas
--      y clases de organizador externo (`teacher_id IS NULL`).
--   6. Borrado de `class_access` al pasar `p_access_link => NULL`.
--   7. Validación estricta de entero en `day_of_week` (rechaza decimales,
--      strings y booleanos con `invalid_parameter_value` / 22023 sin mutar).
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(25);

-- ── Fixtures ────────────────────────────────────────────────────────────────

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn25-owner@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN25 Owner","role":"profesor"}'::jsonb,
    now(), now()
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn25-other@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN25 Other","role":"profesor"}'::jsonb,
    now(), now()
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn25-admin@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN25 Admin","role":"profesor"}'::jsonb,
    now(), now()
  );

UPDATE public.profiles
   SET is_admin = true
 WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'::uuid;

INSERT INTO public.dance_styles (id, name, slug, deleted_at) VALUES
  (30011, 'KYN25 Salsa',     'kyn25-salsa',     NULL),
  (30012, 'KYN25 Bachata',   'kyn25-bachata',   NULL),
  (30013, 'KYN25 Timba',     'kyn25-timba',     NULL),
  (30014, 'KYN25 Archivada', 'kyn25-archivada', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.classes (
  id, teacher_id, title, type, modality, price_type, price, currency,
  contact_mode, status, booking_mode
) VALUES
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21'::uuid,
    'Clase KYN-25 Original',
    'taller', 'Online', 'Por clase', 50, 'PEN',
    'whatsapp', 'published', 'none'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb22'::uuid,
    NULL,
    'Clase KYN-25 Externa',
    'taller', 'Online', 'Gratis', 0, 'PEN',
    'whatsapp', 'published', 'none'
  );

INSERT INTO public.class_styles (class_id, style_id, is_main) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid, 30011, true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid, 30012, false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid, 30014, false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb22'::uuid, 30011, true);

INSERT INTO public.class_schedules (class_id, day_of_week, start_time, end_time) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid, 0, '19:00', '20:00'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid, 2, '19:00', '20:00');

INSERT INTO public.class_access (class_id, access_link) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid, 'https://zoom.us/j/original');

-- ── 1..2: Permisos ──────────────────────────────────────────────────────────

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.update_class_atomic(uuid, jsonb, integer[], integer, jsonb, boolean, text)',
    'EXECUTE'
  ),
  'anon no puede ejecutar update_class_atomic'
);

SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.update_class_atomic(uuid, jsonb, integer[], integer, jsonb, boolean, text)',
    'EXECUTE'
  ),
  'authenticated puede ejecutar update_class_atomic'
);

-- ── 3..5: Autorización ──────────────────────────────────────────────────────

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22', true);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"Hackeada"}'::jsonb,
      ARRAY[30012],
      30012,
      '[]'::jsonb,
      true,
      NULL
    );
  $test$,
  '42501',
  NULL,
  'otro profesor no puede editar una clase ajena'
);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb22'::uuid,
      '{"title":"Hackeada Externa"}'::jsonb,
      ARRAY[30012],
      30012,
      '[]'::jsonb,
      true,
      NULL
    );
  $test$,
  '42501',
  NULL,
  'un usuario no admin nunca puede editar una clase con teacher_id IS NULL'
);

SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', true);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"teacher_id":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa22"}'::jsonb,
      ARRAY[30011],
      30011,
      '[]'::jsonb,
      true,
      NULL
    );
  $test$,
  '42501',
  NULL,
  'un dueño no admin no puede mutar columnas exclusivas de superusuario'
);

-- ── 6..11: Actualización atómica completa como dueño ────────────────────────

SELECT lives_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"Clase KYN-25 Actualizada","price":75,"footwear":["Zapatillas"]}'::jsonb,
      ARRAY[30011, 30013],
      30013,
      '[{"day_of_week":0,"start_time":"19:00","end_time":"20:00"},{"day_of_week":4,"start_time":"20:00","end_time":"21:30"}]'::jsonb,
      true,
      'https://meet.google.com/new-link'
    );
  $test$,
  'el dueño puede actualizar clase, estilos, horarios y enlace atómicamente'
);

RESET ROLE;

SELECT is(
  (SELECT title FROM public.classes WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  'Clase KYN-25 Actualizada',
  'el título de la clase se actualizó'
);

SELECT is(
  (SELECT price FROM public.classes WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  75.00::numeric(10,2),
  'el precio de la clase se actualizó'
);

SELECT is(
  (SELECT array_agg(style_id ORDER BY style_id) FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  ARRAY[30011, 30013, 30014]::smallint[],
  'estilos activos se reemplazan preservando el estilo archivado (30014)'
);

SELECT is(
  (SELECT array_agg(day_of_week ORDER BY day_of_week) FROM public.class_schedules WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  ARRAY[0, 4]::smallint[],
  'horarios obsoletos (día 2) se eliminan y los nuevos (día 4) se insertan conservando día 0'
);

SELECT is(
  (SELECT access_link FROM public.class_access WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  'https://meet.google.com/new-link',
  'class_access se actualizó con el nuevo enlace'
);

-- ── 12..14: Rollback atómico si falla sync_class_styles (FK inválida) ───────

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', true);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"No Debe Persistir","price":999}'::jsonb,
      ARRAY[30011, 32700],
      30011,
      '[{"day_of_week":1,"start_time":"10:00","end_time":"11:00"}]'::jsonb,
      true,
      NULL
    );
  $test$,
  '23503',
  NULL,
  'un style_id inexistente falla con FK violation (23503)'
);

RESET ROLE;

SELECT is(
  (SELECT title FROM public.classes WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  'Clase KYN-25 Actualizada',
  'rollback: el UPDATE de classes se revierte completamente si falla sync_class_styles'
);

SELECT is(
  (SELECT access_link FROM public.class_access WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  'https://meet.google.com/new-link',
  'rollback: class_access permanece intacto tras el fallo'
);

-- ── 15..17: Rollback atómico si falla class_schedules (CHECK day_of_week) ───

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', true);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"Tampoco Debe Persistir","status":"draft"}'::jsonb,
      ARRAY[30012],
      30012,
      '[{"day_of_week":9,"start_time":"10:00","end_time":"11:00"}]'::jsonb,
      true,
      NULL
    );
  $test$,
  '23514',
  NULL,
  'un horario con day_of_week fuera de rango falla con check_violation (23514)'
);

RESET ROLE;

SELECT is(
  (SELECT status FROM public.classes WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  'published',
  'rollback: classes.status no se muta si falla class_schedules'
);

SELECT is(
  (SELECT style_id FROM public.class_styles WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid AND is_main = true),
  30013::smallint,
  'rollback: class_styles conserva su is_main anterior si falla class_schedules'
);

-- ── 18..19: Superusuario / admin sobre clase externa (teacher_id IS NULL) ───

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', true);

SELECT lives_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb22'::uuid,
      '{"title":"Clase Externa Editada","external_organizer_name":"Festival Lima"}'::jsonb,
      ARRAY[30012],
      30012,
      '[{"day_of_week":5,"start_time":"18:00","end_time":"19:30"}]'::jsonb,
      true,
      NULL
    );
  $test$,
  'admin (is_admin = true) puede editar una clase externa atómicamente'
);

RESET ROLE;

SELECT is(
  (SELECT external_organizer_name FROM public.classes WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb22'::uuid),
  'Festival Lima',
  'la clase externa actualizada por admin refleja external_organizer_name'
);

-- ── 20..21: Borrado de class_access cuando p_access_link => NULL ───────────

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', true);

SELECT lives_ok(
  $test$
    SELECT public.update_class_atomic(
      p_class_id      => 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      p_updates       => '{"modality":"Presencial"}'::jsonb,
      p_style_ids     => ARRAY[30011, 30013],
      p_main_style_id => 30013,
      p_schedules     => '[{"day_of_week":0,"start_time":"19:00","end_time":"20:00"}]'::jsonb,
      p_sync_access   => true,
      p_access_link   => NULL
    );
  $test$,
  'pasar p_access_link => NULL se ejecuta sin error'
);

RESET ROLE;

SELECT is(
  (SELECT count(*) FROM public.class_access WHERE class_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  0::bigint,
  'p_access_link => NULL elimina el registro preexistente de class_access'
);

-- ── 22..25: Validación estricta de entero en day_of_week (migración 108) ───

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa21', true);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"No Debe Persistir Decimal"}'::jsonb,
      ARRAY[30011],
      30011,
      '[{"day_of_week":1.5,"start_time":"10:00","end_time":"11:00"}]'::jsonb,
      false,
      NULL
    );
  $test$,
  '22023',
  NULL,
  'day_of_week decimal (1.5) falla con invalid_parameter_value (22023)'
);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"No Debe Persistir String"}'::jsonb,
      ARRAY[30011],
      30011,
      '[{"day_of_week":"1","start_time":"10:00","end_time":"11:00"}]'::jsonb,
      false,
      NULL
    );
  $test$,
  '22023',
  NULL,
  'day_of_week string ("1") falla con invalid_parameter_value (22023)'
);

SELECT throws_ok(
  $test$
    SELECT public.update_class_atomic(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid,
      '{"title":"No Debe Persistir Bool"}'::jsonb,
      ARRAY[30011],
      30011,
      '[{"day_of_week":true,"start_time":"10:00","end_time":"11:00"}]'::jsonb,
      false,
      NULL
    );
  $test$,
  '22023',
  NULL,
  'day_of_week booleano (true) falla con invalid_parameter_value (22023)'
);

RESET ROLE;

SELECT is(
  (SELECT title FROM public.classes WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb21'::uuid),
  'Clase KYN-25 Actualizada',
  'rollback: classes.title permanece intacto tras rechazar day_of_week no entero'
);

SELECT * FROM finish();

ROLLBACK;
