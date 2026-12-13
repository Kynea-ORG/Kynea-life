-- ============================================================
-- KYN-13 pgTAP test: null teacher_id guard in 6 booking RPCs
--
-- Verifica que cuando classes.teacher_id IS NULL, un usuario
-- autenticado no-admin no puede operar sobre la clase, sus
-- sesiones ni reservas ajenas en las 6 RPCs afectadas:
--   1. generate_class_sessions (también exige auth.uid() IS NOT NULL)
--   2. cancel_booking (conserva permiso del dueño de la reserva)
--   3. cancel_class_session
--   4. confirm_booking
--   5. set_booking_attendance
--   6. close_class_attendance
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(9);

-- ── Fixtures (se revierten por completo con ROLLBACK) ───────────────────────

INSERT INTO auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
) VALUES
  (
    '11111111-1111-4111-8111-111111111111'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated',
    'authenticated',
    'kyn13-attacker@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN13 Attacker","role":"alumno"}'::jsonb,
    now(),
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222222'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated',
    'authenticated',
    'kyn13-student@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN13 Student","role":"alumno"}'::jsonb,
    now(),
    now()
  );

-- Asegurar explícitamente que ninguno es admin.
UPDATE public.profiles
SET is_admin = false
WHERE id IN (
  '11111111-1111-4111-8111-111111111111'::uuid,
  '22222222-2222-4222-8222-222222222222'::uuid
);

-- Clase con teacher_id IS NULL (organizador externo, migración 67).
INSERT INTO public.classes (
  id,
  teacher_id,
  created_by_superuser,
  external_organizer_name,
  title,
  type,
  modality,
  price_type,
  price,
  currency,
  contact_mode,
  status,
  booking_mode,
  max_spots,
  start_date
) VALUES (
  '33333333-3333-4333-8333-333333333333'::uuid,
  NULL,
  true,
  'Organizador Externo KYN-13',
  'Clase KYN-13 sin teacher_id',
  'taller',
  'Online',
  'Gratis',
  0,
  'PEN',
  'web',
  'draft',
  'session',
  10,
  current_date + 7
);

-- Sesión abierta de la clase.
INSERT INTO public.class_sessions (
  id,
  class_id,
  session_date,
  start_time,
  end_time,
  capacity,
  status
) VALUES (
  '44444444-4444-4444-8444-444444444444'::uuid,
  '33333333-3333-4333-8333-333333333333'::uuid,
  current_date + 7,
  '18:00'::time,
  '19:00'::time,
  10,
  'open'
);

-- Dos reservas del alumno dueño (una pending_confirmation en sesión y otra confirmed en clase)
-- para llegar al guard de propiedad en todas las RPCs sin chocar con el índice único activo.
INSERT INTO public.bookings (
  id,
  user_id,
  class_id,
  session_id,
  status,
  seats,
  price_amount,
  currency,
  payment_method
) VALUES
  (
    '55555555-5555-4555-8555-555555555555'::uuid,
    '22222222-2222-4222-8222-222222222222'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid,
    '44444444-4444-4444-8444-444444444444'::uuid,
    'pending_confirmation',
    1,
    0,
    'PEN',
    'free'
  ),
  (
    '66666666-6666-4666-8666-666666666666'::uuid,
    '22222222-2222-4222-8222-222222222222'::uuid,
    '33333333-3333-4333-8333-333333333333'::uuid,
    NULL,
    'confirmed',
    1,
    0,
    'PEN',
    'free'
  );

-- ── 1..6: Atacante autenticado no-admin bloqueado en las 6 RPCs ─────────────

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.generate_class_sessions('33333333-3333-4333-8333-333333333333'::uuid);
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_ALLOWED',
  'generate_class_sessions rechaza a usuario autenticado no-admin si teacher_id IS NULL'
);

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.cancel_booking('55555555-5555-4555-8555-555555555555'::uuid, 'bypass attempt');
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_ALLOWED',
  'cancel_booking rechaza a usuario autenticado no-admin ajeno si teacher_id IS NULL'
);

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.cancel_class_session('44444444-4444-4444-8444-444444444444'::uuid, 'bypass attempt');
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_ALLOWED',
  'cancel_class_session rechaza a usuario autenticado no-admin si teacher_id IS NULL'
);

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.confirm_booking('55555555-5555-4555-8555-555555555555'::uuid);
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_ALLOWED',
  'confirm_booking rechaza a usuario autenticado no-admin si teacher_id IS NULL'
);

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.set_booking_attendance('66666666-6666-4666-8666-666666666666'::uuid, 'attended');
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_ALLOWED',
  'set_booking_attendance rechaza a usuario autenticado no-admin si teacher_id IS NULL'
);

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.close_class_attendance(
        '33333333-3333-4333-8333-333333333333'::uuid,
        '44444444-4444-4444-8444-444444444444'::uuid
      );
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_ALLOWED',
  'close_class_attendance rechaza a usuario autenticado no-admin si teacher_id IS NULL'
);

-- ── 7: generate_class_sessions exige auth.uid() IS NOT NULL ─────────────────

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '', true);
      PERFORM set_config('request.jwt.claims', '{}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.generate_class_sessions('33333333-3333-4333-8333-333333333333'::uuid);
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '42501',
  'NOT_AUTHENTICATED',
  'generate_class_sessions exige v_uid IS NOT NULL'
);

-- ── 8..9: Regresión — dueño de reserva sigue pudiendo cancelarla ────────────

SELECT lives_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.cancel_booking('55555555-5555-4555-8555-555555555555'::uuid, 'owner cancel');
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  'cancel_booking sigue permitiendo al alumno dueño cancelar su reserva cuando teacher_id IS NULL'
);

SELECT is(
  (SELECT status FROM public.bookings WHERE id = '55555555-5555-4555-8555-555555555555'::uuid),
  'cancelled',
  'la reserva cancelada por su dueño pasa a estado cancelled'
);

SELECT * FROM finish();

ROLLBACK;
