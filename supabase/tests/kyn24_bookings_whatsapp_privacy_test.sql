-- ============================================================
-- KYN-24 pgTAP test: Privacidad de WhatsApp del alumno en reservas
--
-- Verifica:
--   1. Permisos REVOKE/GRANT: anon bloqueado en list_teacher_bookings,
--      reserve_booking y reserve_bookings.
--   2. show_whatsapp = false sin p_whatsapp: reserve_booking y reserve_bookings
--      guardan NULL en student_whatsapp y list_teacher_bookings devuelve NULL
--      (sin fallback a profiles.whatsapp).
--   3. p_whatsapp explícito con show_whatsapp = false: se conserva en la reserva,
--      respeta p_save_contact (false no escribe profiles.whatsapp; true sí cuando
--      está vacío) y list_teacher_bookings lo expone en reservas activas.
--   4. show_whatsapp = true sin p_whatsapp: reserve_booking / reserve_bookings
--      copian profiles.whatsapp, y list_teacher_bookings hace fallback a p.whatsapp
--      si b.student_whatsapp es NULL.
--   5. Reservas cancelled y expired: list_teacher_bookings devuelve NULL en
--      student_whatsapp incluso con b.student_whatsapp poblado y show_whatsapp = true.
--   6. Preservación de guards KYN-13: teacher_id IS NULL rechazado en
--      reserve_booking/reserve_bookings (CLASS_NOT_BOOKABLE) y oculto en
--      list_teacher_bookings para no-admin (visible solo para admin con p_include_all=true).
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(18);

-- ── Fixtures (se revierten por completo con ROLLBACK) ───────────────────────

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn24-teacher@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN24 Teacher","role":"profesor"}'::jsonb,
    now(), now()
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn24-student-private@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN24 Private","role":"alumno"}'::jsonb,
    now(), now()
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn24-student-public@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN24 Public","role":"alumno"}'::jsonb,
    now(), now()
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn24-student-empty@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN24 Empty","role":"alumno"}'::jsonb,
    now(), now()
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05'::uuid,
    '00000000-0000-0000-0000-000000000000'::uuid,
    'authenticated', 'authenticated', 'kyn24-admin@example.test', '', now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"name":"KYN24 Admin","role":"profesor"}'::jsonb,
    now(), now()
  );

-- Configurar perfiles y flags de privacidad
UPDATE public.profiles
   SET is_admin = false
 WHERE id IN (
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'::uuid,
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid,
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid,
   'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'::uuid
 );

UPDATE public.profiles
   SET whatsapp = '+51 900 111 222', show_whatsapp = false
 WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid;

UPDATE public.profiles
   SET whatsapp = '+51 900 333 444', show_whatsapp = true
 WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid;

UPDATE public.profiles
   SET whatsapp = NULL, show_whatsapp = false
 WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'::uuid;

UPDATE public.profiles
   SET is_admin = true
 WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05'::uuid;

-- Habilitar feature flag 'bookings' para todos los usuarios del test
INSERT INTO public.feature_flags (key, role_modes)
VALUES ('bookings', '{"alumno":"all","profesor":"all","academia":"all"}'::jsonb)
ON CONFLICT (key) DO UPDATE
SET role_modes = '{"alumno":"all","profesor":"all","academia":"all"}'::jsonb;

INSERT INTO public.feature_flag_users (flag_key, user_id, enabled) VALUES
  ('bookings', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'::uuid, true),
  ('bookings', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid, true),
  ('bookings', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid, true),
  ('bookings', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'::uuid, true)
ON CONFLICT (flag_key, user_id) DO UPDATE SET enabled = true;

-- Clases del profesor: una en modo 'class' y otra en modo 'session'
INSERT INTO public.classes (
  id, teacher_id, title, type, modality, price_type, price, currency,
  contact_mode, status, booking_mode, max_spots, start_date
) VALUES
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'::uuid,
    'Clase KYN-24 modo class',
    'taller', 'Online', 'Gratis', 0, 'PEN',
    'whatsapp', 'published', 'class', 20, current_date + 7
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01'::uuid,
    'Clase KYN-24 modo session',
    'regular', 'Online', 'Gratis', 0, 'PEN',
    'whatsapp', 'published', 'session', 20, current_date + 7
  );

-- Clase con teacher_id IS NULL (organizador externo, KYN-13)
INSERT INTO public.classes (
  id, teacher_id, created_by_superuser, external_organizer_name,
  title, type, modality, price_type, price, currency,
  contact_mode, status, booking_mode, max_spots, start_date
) VALUES (
  'cccccccc-cccc-4ccc-8ccc-cccccccccc03'::uuid,
  NULL, true, 'Organizador Externo KYN-24',
  'Clase KYN-24 sin teacher_id',
  'taller', 'Online', 'Gratis', 0, 'PEN',
  'web', 'published', 'class', 10, current_date + 7
);

-- Sesiones futuras para la clase modo 'session'
INSERT INTO public.class_sessions (
  id, class_id, session_date, start_time, end_time, capacity, status
) VALUES
  (
    'dddddddd-dddd-4ddd-8ddd-dddddddddd01'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    current_date + 7, '19:00'::time, '20:00'::time, 20, 'open'
  ),
  (
    'dddddddd-dddd-4ddd-8ddd-dddddddddd02'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    current_date + 8, '19:00'::time, '20:00'::time, 20, 'open'
  );

-- ── 1..3: Permisos REVOKE/GRANT para anon ───────────────────────────────────

SELECT ok(
  NOT has_function_privilege('anon', 'public.list_teacher_bookings(uuid, boolean)', 'EXECUTE'),
  'anon no tiene EXECUTE sobre list_teacher_bookings'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.reserve_booking(uuid, uuid, integer, text, text, text, boolean)', 'EXECUTE'),
  'anon no tiene EXECUTE sobre reserve_booking'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.reserve_bookings(uuid, uuid[], integer, text, text, text, boolean)', 'EXECUTE'),
  'anon no tiene EXECUTE sobre reserve_bookings'
);

-- ── 4..6: show_whatsapp = false sin p_whatsapp -> NULL en reserve_booking y reserve_bookings

-- Ejecutar reservas como student-private (show_whatsapp = false, whatsapp = '+51 900 111 222')
DO $$
DECLARE
  v_b1 uuid;
  v_bs uuid[];
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  -- Sin p_whatsapp en reserve_booking (modo class)
  v_b1 := public.reserve_booking(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid,
    NULL, 1, NULL, NULL, NULL, true
  );
  -- Sin p_whatsapp en reserve_bookings (modo session, sesión 1)
  v_bs := public.reserve_bookings(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    ARRAY['dddddddd-dddd-4ddd-8ddd-dddddddddd01'::uuid],
    1, NULL, '   ', NULL, true
  );
  -- Con p_whatsapp explícito en reserve_booking (sesión 2)
  PERFORM public.reserve_booking(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    'dddddddd-dddd-4ddd-8ddd-dddddddddd02'::uuid,
    1, NULL, '+51 999 888 777', NULL, false
  );

  RESET ROLE;
END $$;

SELECT is(
  (SELECT student_whatsapp FROM public.bookings
   WHERE user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid
     AND class_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid),
  NULL::text,
  'reserve_booking guarda NULL cuando show_whatsapp = false y p_whatsapp es NULL'
);

SELECT is(
  (SELECT student_whatsapp FROM public.bookings
   WHERE user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid
     AND session_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01'::uuid),
  NULL::text,
  'reserve_bookings guarda NULL cuando show_whatsapp = false y p_whatsapp es vacío'
);

SELECT is(
  (SELECT student_whatsapp FROM public.bookings
   WHERE user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid
     AND session_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02'::uuid),
  '+51 999 888 777',
  'reserve_booking conserva p_whatsapp explícito aunque show_whatsapp = false'
);

-- ── 7..8: p_save_contact respetado con p_whatsapp explícito ─────────────────

DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  -- p_save_contact = false: no escribe profiles.whatsapp
  PERFORM public.reserve_booking(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    'dddddddd-dddd-4ddd-8ddd-dddddddddd01'::uuid,
    1, NULL, '+51 911 222 333', NULL, false
  );

  RESET ROLE;
END $$;

SELECT is(
  (SELECT whatsapp FROM public.profiles WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'::uuid),
  NULL::text,
  'p_whatsapp explícito con p_save_contact = false no escribe profiles.whatsapp'
);

DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  -- p_save_contact = true: guarda p_whatsapp en profiles.whatsapp vacío
  PERFORM public.reserve_booking(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid,
    NULL, 1, NULL, '+51 911 222 333', NULL, true
  );

  RESET ROLE;
END $$;

SELECT is(
  (SELECT whatsapp FROM public.profiles WHERE id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04'::uuid),
  '+51 911 222 333',
  'p_whatsapp explícito con p_save_contact = true guarda en profiles.whatsapp vacío'
);

-- ── 9..10: show_whatsapp = true sin p_whatsapp -> copia v_profile.whatsapp ──

DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03","role":"authenticated"}', true);
  SET LOCAL ROLE authenticated;

  PERFORM public.reserve_booking(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid,
    NULL, 1, NULL, NULL, NULL, true
  );
  PERFORM public.reserve_bookings(
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    ARRAY['dddddddd-dddd-4ddd-8ddd-dddddddddd01'::uuid],
    1, NULL, NULL, NULL, true
  );

  RESET ROLE;
END $$;

SELECT is(
  (SELECT student_whatsapp FROM public.bookings
   WHERE user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid
     AND class_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid),
  '+51 900 333 444',
  'reserve_booking copia profiles.whatsapp cuando show_whatsapp = true y p_whatsapp es NULL'
);

SELECT is(
  (SELECT student_whatsapp FROM public.bookings
   WHERE user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid
     AND session_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddd01'::uuid),
  '+51 900 333 444',
  'reserve_bookings copia profiles.whatsapp cuando show_whatsapp = true y p_whatsapp es NULL'
);

-- ── 11..14: list_teacher_bookings privacidad y estados cancelled/expired ────

-- Reservas adicionales para probar fallback con student_whatsapp = NULL y estados cancelled/expired
INSERT INTO public.bookings (
  id, user_id, class_id, session_id, status, seats, price_amount, currency, payment_method, student_whatsapp
) VALUES
  -- show_whatsapp = true con student_whatsapp = NULL -> debe hacer fallback a p.whatsapp
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid,
    'dddddddd-dddd-4ddd-8ddd-dddddddddd02'::uuid,
    'confirmed', 1, 0, 'PEN', 'free', NULL
  ),
  -- cancelled con student_whatsapp poblado y show_whatsapp = true -> debe devolver NULL
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid,
    NULL, 'cancelled', 1, 0, 'PEN', 'free', '+51 999 000 111'
  ),
  -- expired con student_whatsapp poblado y show_whatsapp = true -> debe devolver NULL
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid,
    NULL, 'expired', 1, 0, 'PEN', 'free', '+51 999 000 222'
  ),
  -- reserva sobre clase con teacher_id IS NULL (KYN-13)
  (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04'::uuid,
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03'::uuid,
    'cccccccc-cccc-4ccc-8ccc-cccccccccc03'::uuid,
    NULL, 'confirmed', 1, 0, 'PEN', 'free', '+51 999 000 333'
  );

-- Consultar list_teacher_bookings como profesor dueño
DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01","role":"authenticated"}', true);
END $$;

SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT student_whatsapp FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid, false)
   WHERE student_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid AND status = 'confirmed'),
  NULL::text,
  'list_teacher_bookings no hace fallback a p.whatsapp cuando show_whatsapp = false'
);

SELECT is(
  (SELECT student_whatsapp FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid, false)
   WHERE student_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02'::uuid AND session_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddd02'::uuid),
  '+51 999 888 777',
  'list_teacher_bookings devuelve student_whatsapp explícito en reserva activa aunque show_whatsapp = false'
);

SELECT is(
  (SELECT student_whatsapp FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc02'::uuid, false)
   WHERE booking_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01'::uuid),
  '+51 900 333 444',
  'list_teacher_bookings hace fallback a p.whatsapp cuando show_whatsapp = true y student_whatsapp es NULL'
);

SELECT is(
  (SELECT student_whatsapp FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid, false)
   WHERE booking_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02'::uuid),
  NULL::text,
  'list_teacher_bookings devuelve NULL para student_whatsapp en reserva cancelled'
);

SELECT is(
  (SELECT student_whatsapp FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc01'::uuid, false)
   WHERE booking_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03'::uuid),
  NULL::text,
  'list_teacher_bookings devuelve NULL para student_whatsapp en reserva expired'
);

-- ── 15..17: Preservación de guards KYN-13 (teacher_id IS NULL e is_admin()) ─

SELECT is(
  (SELECT count(*)::integer FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc03'::uuid, true)),
  0,
  'list_teacher_bookings oculta clases con teacher_id IS NULL a usuario no-admin incluso con p_include_all = true'
);

RESET ROLE;

SELECT throws_ok(
  $test$
    DO $t$
    BEGIN
      PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03', true);
      PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03","role":"authenticated"}', true);
      SET LOCAL ROLE authenticated;
      PERFORM public.reserve_booking('cccccccc-cccc-4ccc-8ccc-cccccccccc03'::uuid);
      RESET ROLE;
    EXCEPTION WHEN OTHERS THEN
      RESET ROLE;
      RAISE;
    END
    $t$;
  $test$,
  '22023',
  'CLASS_NOT_BOOKABLE',
  'reserve_booking rechaza clase con teacher_id IS NULL (KYN-13)'
);

DO $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05', true);
  PERFORM set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05","role":"authenticated"}', true);
END $$;

SET LOCAL ROLE authenticated;

SELECT is(
  (SELECT count(*)::integer FROM public.list_teacher_bookings('cccccccc-cccc-4ccc-8ccc-cccccccccc03'::uuid, true)),
  1,
  'list_teacher_bookings permite a admin listar clases con teacher_id IS NULL cuando p_include_all = true'
);

RESET ROLE;

SELECT * FROM finish();

ROLLBACK;
