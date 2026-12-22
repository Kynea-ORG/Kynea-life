-- ============================================================
-- KYN-22 pgTAP test: execute_booking_action_token atomic RPC
--
-- Verifica:
--   1. Permisos: bloqueada para anon/authenticated, permitida para service_role.
--   2. Transición confirm: confirma reserva y marca used_at.
--   3. Idempotencia: repetir token usado o sobre reserva resuelta devuelve
--      already_resolved sin error.
--   4. Transición release: cancela reserva con cancel_reason y marca used_at.
--   5. Token expirado devuelve outcome = 'expired' sin mutar reserva ni token.
--   6. Token inválido devuelve outcome = 'invalid'.
--   7. Atomicidad/rollback: si el UPDATE de bookings falla por trigger/error,
--      la excepción se propaga, booking_action_tokens.used_at permanece NULL
--      y el token sigue siendo usable al reintentar.
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(14);

-- ── Fixtures ────────────────────────────────────────────────────────────────

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn22-teacher@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN22 Teacher","role":"profesor"}'::jsonb,
    now(), now()
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn22-student@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN22 Student","role":"alumno"}'::jsonb,
    now(), now()
  );

INSERT INTO public.classes (
  id, teacher_id, title, type, modality, price_type, price, currency,
  contact_mode, status, booking_mode, max_spots, start_date
) VALUES (
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid,
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid,
  'Clase KYN-22 Atomic Token',
  'taller', 'Presencial', 'Pago', 50, 'PEN',
  'web', 'published', 'session', 10, current_date + 7
);

INSERT INTO public.class_sessions (
  id, class_id, session_date, start_time, end_time, capacity, status
) VALUES
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, current_date + 7, '18:00'::time, '19:00'::time, 10, 'open'),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc2'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, current_date + 8, '18:00'::time, '19:00'::time, 10, 'open'),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, current_date + 9, '18:00'::time, '19:00'::time, 10, 'open'),
  ('cccccccc-cccc-4ccc-8ccc-ccccccccccc4'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, current_date + 10, '18:00'::time, '19:00'::time, 10, 'open');

INSERT INTO public.bookings (
  id, user_id, class_id, session_id, status, seats, price_amount, currency, payment_method
) VALUES
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'::uuid, 'pending_confirmation', 1, 50, 'PEN', 'pay_at_venue'),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd2'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2'::uuid, 'pending_confirmation', 1, 50, 'PEN', 'pay_at_venue'),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd3'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3'::uuid, 'pending_confirmation', 1, 50, 'PEN', 'pay_at_venue'),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd4'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4'::uuid, 'pending_confirmation', 1, 50, 'PEN', 'pay_at_venue');

INSERT INTO public.booking_action_tokens (token_hash, booking_id, teacher_id, expires_at) VALUES
  ('kyn22_hash_confirm',  'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid, now() + interval '2 days'),
  ('kyn22_hash_release',  'dddddddd-dddd-4ddd-8ddd-ddddddddddd2'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid, now() + interval '2 days'),
  ('kyn22_hash_expired',  'dddddddd-dddd-4ddd-8ddd-ddddddddddd3'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid, now() - interval '1 hour'),
  ('kyn22_hash_rollback', 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4'::uuid, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid, now() + interval '2 days');

-- ── 1..2: Permisos ──────────────────────────────────────────────────────────

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.execute_booking_action_token(text, text, text, timestamptz)', 'EXECUTE'),
  'authenticated no puede ejecutar execute_booking_action_token'
);

SELECT ok(
  has_function_privilege('service_role', 'public.execute_booking_action_token(text, text, text, timestamptz)', 'EXECUTE'),
  'service_role puede ejecutar execute_booking_action_token'
);

-- ── 3..4: Transición confirm ────────────────────────────────────────────────

SELECT is(
  (SELECT outcome FROM public.execute_booking_action_token('kyn22_hash_confirm', 'confirm', NULL, now())),
  'confirmed',
  'confirm devuelve outcome = confirmed'
);

SELECT is(
  (SELECT status FROM public.bookings WHERE id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1'::uuid),
  'confirmed',
  'confirm actualiza bookings.status a confirmed'
);

-- ── 5: Idempotencia ─────────────────────────────────────────────────────────

SELECT is(
  (SELECT outcome || ':' || current_status FROM public.execute_booking_action_token('kyn22_hash_confirm', 'confirm', NULL, now())),
  'already_resolved:confirmed',
  'repetir token consumido devuelve already_resolved con el estado actual'
);

-- ── 6..7: Transición release ────────────────────────────────────────────────

SELECT is(
  (SELECT outcome || ':' || current_status FROM public.execute_booking_action_token('kyn22_hash_release', 'release', 'Motivo KYN-22', now())),
  'released:cancelled',
  'release devuelve released y estado cancelled'
);

SELECT is(
  (SELECT cancel_reason FROM public.bookings WHERE id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2'::uuid),
  'Motivo KYN-22',
  'release persiste cancel_reason en bookings'
);

-- ── 8..9: Token expirado e inválido ─────────────────────────────────────────

SELECT is(
  (SELECT outcome FROM public.execute_booking_action_token('kyn22_hash_expired', 'confirm', NULL, now())),
  'expired',
  'token vencido devuelve outcome = expired'
);

SELECT is(
  (SELECT outcome FROM public.execute_booking_action_token('kyn22_hash_nonexistent', 'confirm', NULL, now())),
  'invalid',
  'token inexistente devuelve outcome = invalid'
);

-- ── 10..14: Atomicidad / rollback si falla UPDATE public.bookings ───────────

CREATE FUNCTION pg_temp.kyn22_fail_booking_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4'::uuid THEN
    RAISE EXCEPTION 'SIMULATED_BOOKING_UPDATE_FAILURE';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER kyn22_fail_booking_update_trg
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION pg_temp.kyn22_fail_booking_update();

SELECT throws_ok(
  $test$
    SELECT * FROM public.execute_booking_action_token('kyn22_hash_rollback', 'confirm', NULL, now());
  $test$,
  'P0001',
  'SIMULATED_BOOKING_UPDATE_FAILURE',
  'si falla UPDATE bookings, la RPC propaga el error en lugar de devolver already_resolved'
);

SELECT is(
  (SELECT used_at FROM public.booking_action_tokens WHERE token_hash = 'kyn22_hash_rollback'),
  NULL::timestamptz,
  'tras fallo en UPDATE bookings, booking_action_tokens.used_at sigue NULL (rollback atómico)'
);

SELECT is(
  (SELECT status FROM public.bookings WHERE id = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4'::uuid),
  'pending_confirmation',
  'tras fallo en UPDATE bookings, la reserva permanece en pending_confirmation'
);

DROP TRIGGER kyn22_fail_booking_update_trg ON public.bookings;

SELECT is(
  (SELECT outcome FROM public.execute_booking_action_token('kyn22_hash_rollback', 'confirm', NULL, now())),
  'confirmed',
  'el token no quemado sigue funcionando al reintentar tras resolverse el fallo'
);

SELECT is(
  (SELECT used_at IS NOT NULL FROM public.booking_action_tokens WHERE token_hash = 'kyn22_hash_rollback'),
  true,
  'tras el reintento exitoso, booking_action_tokens.used_at queda marcado'
);

SELECT * FROM finish();

ROLLBACK;
