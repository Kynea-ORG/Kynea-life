-- ============================================================
-- pgTAP test: migration 109 — _class_effective_end_time overnight ordering
--
-- Verifica:
--   1. Cuando un mismo day_of_week tiene bloques 14:00-16:00 y 22:00-03:00,
--      _class_effective_end_time devuelve 03:00:00 (termina +1 día), no 16:00:00.
--   2. Cuando un mismo day_of_week tiene dos bloques diurnos (10:00-12:00 y
--      18:00-20:00), sigue devolviendo 20:00:00.
--   3. Prioriza los bloques del día de la semana de p_end_date por encima de
--      otros días.
--
-- Ejecutar con: supabase test db
-- ============================================================

BEGIN;

SELECT plan(4);

INSERT INTO auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa99'::uuid,
  '00000000-0000-0000-0000-000000000000'::uuid,
  'authenticated', 'authenticated', 'm4-overnight@example.test', '', now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"name":"M4 Teacher","role":"profesor"}'::jsonb,
  now(), now()
);

INSERT INTO public.classes (
  id, teacher_id, title, type, modality, price_type, price, currency,
  contact_mode, status, booking_mode
) VALUES
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa99'::uuid,
    'Social Doble Turno',
    'evento', 'Presencial', 'Por clase', 40, 'PEN',
    'whatsapp', 'published', 'class'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb92'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa99'::uuid,
    'Taller Diurno Doble',
    'taller', 'Presencial', 'Por clase', 40, 'PEN',
    'whatsapp', 'published', 'class'
  );

-- Sábado = day_of_week 5 (2026-11-21 es sábado; 2026-11-20 es viernes = 4)
INSERT INTO public.class_schedules (class_id, day_of_week, start_time, end_time) VALUES
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid, 5, '14:00:00', '16:00:00'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid, 5, '22:00:00', '03:00:00'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid, 4, '18:00:00', '20:00:00'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb92'::uuid, 5, '10:00:00', '12:00:00'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb92'::uuid, 5, '18:00:00', '20:00:00');

SELECT is(
  public._class_effective_end_time('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid, DATE '2026-11-21'),
  TIME '03:00:00',
  'Mismo día con 14:00-16:00 y 22:00-03:00 elige 03:00:00 (+1 día)'
);

SELECT is(
  public._class_effective_end_time('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid, DATE '2026-11-20'),
  TIME '20:00:00',
  'Prioriza el día exacto de p_end_date (viernes 18:00-20:00)'
);

SELECT is(
  public._class_effective_end_time('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb92'::uuid, DATE '2026-11-21'),
  TIME '20:00:00',
  'Dos bloques diurnos el mismo día eligen el más tardío (20:00:00)'
);

SELECT is(
  public._class_effective_end_time('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb91'::uuid, NULL),
  TIME '03:00:00',
  'Sin p_end_date elige el último day_of_week y su fin efectivo más tardío (03:00:00)'
);

SELECT * FROM finish();

ROLLBACK;
