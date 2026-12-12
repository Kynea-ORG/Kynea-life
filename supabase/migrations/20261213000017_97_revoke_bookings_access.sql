-- ============================================================
-- 97 — KYN-10: Revocación transaccional del acceso a reservas
--
--  1. Gate en base:
--     - _has_feature_flag(p_flag_key, p_user_id): evaluador interno SECURITY DEFINER
--       con la misma precedencia que has_feature_flag (migración 96), reutilizable
--       desde RPCs invocadas por alumnos o cron sin exponer flags ajenos por RPC directa.
--     - has_feature_flag(p_flag_key, p_user_id): conserva su guard is_admin() y delega
--       en _has_feature_flag.
--     - reserve_booking y reserve_bookings: validan el flag 'bookings' tanto del alumno
--       (BOOKINGS_DISABLED) como del dueño de la clase (TEACHER_BOOKINGS_DISABLED).
--     - _refresh_class_sessions, refresh_all_class_sessions y list_class_sessions:
--       solo operan sobre clases cuyo dueño tiene activo el flag 'bookings'.
--  2. Auditoría:
--     - bookings_access_revocations: registra actor, target, alcance, fecha y conteos
--       de clases desactivadas, reservas canceladas y correos encolados.
--  3. Revocación transaccional (todo o nada):
--     - preview_revoke_bookings_access(p_user_id): conteo previo de N clases y M reservas vigentes.
--     - revoke_bookings_access(p_user_id, p_remove_beta_tester DEFAULT false):
--       cancela reservas vigentes (hold, pending_payment, pending_confirmation, confirmed
--       con fecha >= hoy Lima o sin fecha) con cancel_reason = 'access_revoked',
--       encola booking_cancelled en email_outbox, pone booking_mode = 'none' tras cancelar
--       (sin chocar con classes_guard_bookings), revoca acceso (quita override true /
--       quita beta_tester / aplica override false según corresponda) e inserta auditoría.
--     - preview_revoke_role_bookings_access(p_role) y admin_revoke_role_bookings_access(...):
--       cambio masivo por rol ('profesor' / 'academia') con límite seguro de lote; si excede
--       el límite se bloquea y exige revocación individual.
--     - No toca reservas pasadas ni asistencia (attended / no_show / pasadas).
-- ============================================================

-- ── 1. TABLA DE AUDITORÍA DE REVOCACIONES ────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.bookings_access_revocations (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id     uuid        NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_user_id      uuid        REFERENCES public.profiles(id) ON DELETE SET NULL,
  scope              text        NOT NULL DEFAULT 'user'
                                 CHECK (scope IN ('user', 'role_bulk')),
  target_role        text        CHECK (target_role IS NULL OR target_role IN ('profesor', 'academia', 'alumno')),
  classes_disabled   integer     NOT NULL DEFAULT 0 CHECK (classes_disabled >= 0),
  bookings_cancelled integer     NOT NULL DEFAULT 0 CHECK (bookings_cancelled >= 0),
  emails_enqueued    integer     NOT NULL DEFAULT 0 CHECK (emails_enqueued >= 0),
  access_action      text        NOT NULL
                                 CHECK (access_action IN (
                                   'override_false',
                                   'override_removed',
                                   'beta_tester_removed',
                                   'role_none',
                                   'already_disabled'
                                 )),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS bookings_access_revocations_target_idx
  ON public.bookings_access_revocations (target_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS bookings_access_revocations_created_idx
  ON public.bookings_access_revocations (created_at DESC);

ALTER TABLE public.bookings_access_revocations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.bookings_access_revocations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bookings_access_revocations TO authenticated;
GRANT ALL ON public.bookings_access_revocations TO service_role;

DROP POLICY IF EXISTS bookings_access_revocations_select_admin ON public.bookings_access_revocations;
CREATE POLICY bookings_access_revocations_select_admin
  ON public.bookings_access_revocations
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ── 2. EVALUADOR INTERNO DE FEATURE FLAGS + has_feature_flag ─────────────────

CREATE OR REPLACE FUNCTION public._has_feature_flag(
  p_flag_key text,
  p_user_id  uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_flag             public.feature_flags%ROWTYPE;
  v_override_enabled boolean;
  v_role             text;
  v_role_mode        text;
  v_is_admin         boolean := false;
  v_is_beta_tester   boolean := false;
BEGIN
  IF p_user_id IS NULL OR p_flag_key IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_flag
  FROM public.feature_flags
  WHERE key = p_flag_key;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT p.role, COALESCE(p.is_admin, false)
  INTO v_role, v_is_admin
  FROM public.profiles p
  WHERE p.id = p_user_id;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  v_role_mode := COALESCE(v_flag.role_modes ->> v_role, 'none');

  -- 1. Rol desactivado ('none') -> false
  IF v_role_mode = 'none' THEN
    RETURN false;
  END IF;

  -- 2. Override explícito por usuario
  SELECT ffu.enabled INTO v_override_enabled
  FROM public.feature_flag_users ffu
  WHERE ffu.flag_key = p_flag_key
    AND ffu.user_id = p_user_id;

  IF v_override_enabled IS NOT NULL THEN
    RETURN v_override_enabled;
  END IF;

  -- 3. Todos los usuarios de este rol ('all') -> true
  IF v_role_mode = 'all' THEN
    RETURN true;
  END IF;

  -- 4. Solo elegidos ('selected') -> admins y/o beta testers si están habilitados
  IF v_role_mode = 'selected' THEN
    IF v_flag.admins_auto_enabled AND v_is_admin THEN
      RETURN true;
    END IF;

    IF v_flag.beta_testers_auto_enabled THEN
      SELECT EXISTS(
        SELECT 1 FROM public.beta_testers bt WHERE bt.user_id = p_user_id
      ) INTO v_is_beta_tester;

      IF v_is_beta_tester THEN
        RETURN true;
      END IF;
    END IF;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public._has_feature_flag(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._has_feature_flag(text, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.has_feature_flag(
  p_flag_key text,
  p_user_id  uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid uuid := COALESCE(p_user_id, auth.uid());
BEGIN
  IF p_user_id IS NOT NULL AND auth.uid() IS NOT NULL AND p_user_id IS DISTINCT FROM auth.uid() THEN
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'No autorizado'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN public._has_feature_flag(p_flag_key, v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.has_feature_flag(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_feature_flag(text, uuid) TO authenticated, service_role;

-- ── 3. GATE EN BASE: SESIONES Y RESERVAS ─────────────────────────────────────

CREATE OR REPLACE FUNCTION public._refresh_class_sessions(p_class_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_class record;
  v_today date := (now() AT TIME ZONE 'America/Lima')::date;
  v_from  date;
  v_to    date;
  v_count integer;
BEGIN
  SELECT id, teacher_id, booking_mode, start_date, end_date, max_spots
    INTO v_class FROM public.classes WHERE id = p_class_id;
  IF NOT FOUND
     OR v_class.booking_mode <> 'session'
     OR v_class.teacher_id IS NULL
     OR NOT public._has_feature_flag('bookings', v_class.teacher_id) THEN
    RETURN 0;
  END IF;

  v_from := GREATEST(COALESCE(v_class.start_date, v_today), v_today);
  v_to   := LEAST(COALESCE(v_class.end_date, v_from + 90), v_from + 120);

  INSERT INTO public.class_sessions (class_id, session_date, start_time, end_time, capacity)
  SELECT p_class_id, d::date, s.start_time, s.end_time, v_class.max_spots
  FROM generate_series(v_from, v_to, interval '1 day') AS d
  JOIN public.class_schedules s
    ON s.class_id = p_class_id
   AND s.day_of_week = (EXTRACT(ISODOW FROM d)::int - 1)
  ON CONFLICT (class_id, session_date, start_time) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  DELETE FROM public.class_sessions cs
  WHERE cs.class_id = p_class_id
    AND cs.session_date >= v_today
    AND NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.session_id = cs.id)
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.class_schedules s
        WHERE s.class_id = p_class_id
          AND s.day_of_week = (EXTRACT(ISODOW FROM cs.session_date)::int - 1)
          AND s.start_time = cs.start_time
      )
      OR (v_class.start_date IS NOT NULL AND cs.session_date < v_class.start_date)
      OR (v_class.end_date   IS NOT NULL AND cs.session_date > v_class.end_date)
    );

  UPDATE public.class_sessions cs
  SET status = 'cancelled'
  WHERE cs.class_id = p_class_id
    AND cs.status = 'open'
    AND cs.session_date >= v_today
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.session_id = cs.id
        AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
    )
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.class_schedules s
        WHERE s.class_id = p_class_id
          AND s.day_of_week = (EXTRACT(ISODOW FROM cs.session_date)::int - 1)
          AND s.start_time = cs.start_time
      )
      OR (v_class.start_date IS NOT NULL AND cs.session_date < v_class.start_date)
      OR (v_class.end_date   IS NOT NULL AND cs.session_date > v_class.end_date)
    );

  UPDATE public.class_sessions cs
  SET capacity = v_class.max_spots,
      end_time = COALESCE((
        SELECT s.end_time FROM public.class_schedules s
        WHERE s.class_id = p_class_id
          AND s.day_of_week = (EXTRACT(ISODOW FROM cs.session_date)::int - 1)
          AND s.start_time = cs.start_time
        LIMIT 1), cs.end_time)
  WHERE cs.class_id = p_class_id
    AND cs.status = 'open'
    AND cs.session_date >= v_today
    AND NOT EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.session_id = cs.id
        AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show')
    );

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public._refresh_class_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._refresh_class_sessions(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_all_class_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id    uuid;
  v_total integer := 0;
BEGIN
  FOR v_id IN
    SELECT id
    FROM public.classes
    WHERE booking_mode = 'session'
      AND status = 'published'
      AND teacher_id IS NOT NULL
      AND public._has_feature_flag('bookings', teacher_id)
      AND (end_date IS NULL OR end_date >= (now() AT TIME ZONE 'America/Lima')::date)
  LOOP
    v_total := v_total + public._refresh_class_sessions(v_id);
  END LOOP;
  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_all_class_sessions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_all_class_sessions() TO service_role;

CREATE OR REPLACE FUNCTION public.list_class_sessions(p_class_id uuid)
RETURNS TABLE (
  id             uuid,
  session_date   date,
  start_time     time,
  end_time       time,
  capacity       integer,
  taken          integer,
  already_booked boolean
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT s.id,
         s.session_date,
         s.start_time,
         s.end_time,
         s.capacity,
         COALESCE((
           SELECT SUM(b.seats)::integer
           FROM public.bookings b
           WHERE b.session_id = s.id
             AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show')
         ), 0),
         CASE
           WHEN auth.uid() IS NULL THEN false
           ELSE EXISTS (
             SELECT 1
             FROM public.bookings ub
             WHERE ub.user_id = auth.uid()
               AND ub.class_id = p_class_id
               AND ub.session_id = s.id
               AND ub.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show')
           )
         END
  FROM public.class_sessions s
  JOIN public.classes c ON c.id = s.class_id
  WHERE s.class_id = p_class_id
    AND c.status = 'published'
    AND c.booking_mode = 'session'
    AND c.teacher_id IS NOT NULL
    AND public._has_feature_flag('bookings', c.teacher_id)
    AND s.status = 'open'
    AND ((s.session_date + s.start_time) AT TIME ZONE 'America/Lima') > now()
  ORDER BY s.session_date, s.start_time;
$$;

REVOKE ALL ON FUNCTION public.list_class_sessions(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_class_sessions(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.reserve_booking(
  p_class_id     uuid,
  p_session_id   uuid    DEFAULT NULL,
  p_seats        integer DEFAULT 1,
  p_note         text    DEFAULT NULL,
  p_whatsapp     text    DEFAULT NULL,
  p_instagram    text    DEFAULT NULL,
  p_save_contact boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid           uuid := auth.uid();
  v_today         date := (now() AT TIME ZONE 'America/Lima')::date;
  v_class         record;
  v_session       record;
  v_profile       record;
  v_start_time    time;
  v_capacity      integer;
  v_taken         integer;
  v_unit          numeric(10,2);
  v_total         numeric(10,2);
  v_status        text;
  v_confirmed_at  timestamptz;
  v_wa            text;
  v_ig            text;
  v_id            uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_seats IS NULL OR p_seats < 1 OR p_seats > 10 THEN
    RAISE EXCEPTION 'INVALID_SEATS' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT public._has_feature_flag('bookings', v_uid) THEN
    RAISE EXCEPTION 'BOOKINGS_DISABLED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT id, teacher_id, status, booking_mode, price_type, price, offer_price, currency,
         max_spots, start_date, end_date, external_organizer_name
    INTO v_class
    FROM public.classes WHERE id = p_class_id FOR UPDATE;

  IF NOT FOUND
     OR v_class.status <> 'published'
     OR v_class.booking_mode = 'none'
     OR v_class.teacher_id IS NULL
     OR v_class.external_organizer_name IS NOT NULL THEN
    RAISE EXCEPTION 'CLASS_NOT_BOOKABLE' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT public._has_feature_flag('bookings', v_class.teacher_id) THEN
    RAISE EXCEPTION 'TEACHER_BOOKINGS_DISABLED' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_class.teacher_id = v_uid THEN
    RAISE EXCEPTION 'OWN_CLASS' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF v_class.booking_mode = 'class' THEN
    IF p_session_id IS NOT NULL THEN
      RAISE EXCEPTION 'CLASS_NOT_BOOKABLE' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF v_class.start_date IS NOT NULL THEN
      v_start_time := public._class_initial_start_time(p_class_id, v_class.start_date);
      IF v_start_time IS NOT NULL THEN
        IF ((v_class.start_date + v_start_time) AT TIME ZONE 'America/Lima') <= now() THEN
          RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
        END IF;
      ELSIF v_class.start_date < v_today THEN
        RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
      END IF;
    ELSIF v_class.end_date IS NOT NULL AND v_class.end_date < v_today THEN
      RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_capacity := v_class.max_spots;
  ELSE
    SELECT id, session_date, start_time, capacity, status INTO v_session
      FROM public.class_sessions WHERE id = p_session_id AND class_id = p_class_id FOR UPDATE;
    IF NOT FOUND OR v_session.status <> 'open' THEN
      RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
    END IF;
    IF ((v_session.session_date + v_session.start_time) AT TIME ZONE 'America/Lima') <= now() THEN
      RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    v_capacity := v_session.capacity;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings
    WHERE user_id = v_uid AND class_id = p_class_id
      AND session_id IS NOT DISTINCT FROM p_session_id
      AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show')
  ) THEN
    RAISE EXCEPTION 'ALREADY_BOOKED' USING ERRCODE = 'unique_violation';
  END IF;

  SELECT COALESCE(SUM(seats), 0) INTO v_taken
  FROM public.bookings
  WHERE class_id = p_class_id
    AND session_id IS NOT DISTINCT FROM p_session_id
    AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show');

  IF v_capacity IS NOT NULL AND v_taken + p_seats > v_capacity THEN
    RAISE EXCEPTION 'SOLD_OUT' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT whatsapp, instagram INTO v_profile FROM public.profiles WHERE id = v_uid;
  v_wa := COALESCE(NULLIF(left(btrim(COALESCE(p_whatsapp, '')), 40), ''), NULLIF(btrim(COALESCE(v_profile.whatsapp, '')), ''));
  v_ig := COALESCE(NULLIF(left(btrim(COALESCE(p_instagram, '')), 100), ''), NULLIF(btrim(COALESCE(v_profile.instagram, '')), ''));

  IF COALESCE(p_save_contact, true) AND (v_wa IS NOT NULL OR v_ig IS NOT NULL) THEN
    UPDATE public.profiles
    SET whatsapp  = COALESCE(NULLIF(btrim(whatsapp), ''), v_wa),
        instagram = COALESCE(NULLIF(btrim(instagram), ''), v_ig)
    WHERE id = v_uid
      AND (
        (v_wa IS NOT NULL AND NULLIF(btrim(COALESCE(whatsapp, '')), '') IS NULL)
        OR (v_ig IS NOT NULL AND NULLIF(btrim(COALESCE(instagram, '')), '') IS NULL)
      );
  END IF;

  v_unit := CASE
    WHEN v_class.price_type = 'Gratis' THEN 0
    ELSE COALESCE(NULLIF(v_class.offer_price, 0), v_class.price, 0)
  END;
  v_total := v_unit * p_seats;

  IF v_total = 0 THEN
    v_status := 'confirmed';
    v_confirmed_at := now();
  ELSE
    v_status := 'pending_confirmation';
    v_confirmed_at := NULL;
  END IF;

  INSERT INTO public.bookings (
    user_id, class_id, session_id, status, confirmed_at, seats,
    price_amount, currency, payment_method, student_note,
    student_whatsapp, student_instagram
  )
  VALUES (
    v_uid, p_class_id, p_session_id, v_status, v_confirmed_at, p_seats,
    v_total, COALESCE(v_class.currency, 'PEN'),
    CASE WHEN v_total = 0 THEN 'free' ELSE 'pay_at_venue' END,
    NULLIF(left(btrim(COALESCE(p_note, '')), 500), ''),
    v_wa, v_ig
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_booking(uuid, uuid, integer, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_booking(uuid, uuid, integer, text, text, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.reserve_bookings(
  p_class_id     uuid,
  p_session_ids  uuid[]  DEFAULT NULL,
  p_seats        integer DEFAULT 1,
  p_note         text    DEFAULT NULL,
  p_whatsapp     text    DEFAULT NULL,
  p_instagram    text    DEFAULT NULL,
  p_save_contact boolean DEFAULT true
)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid           uuid := auth.uid();
  v_today         date := (now() AT TIME ZONE 'America/Lima')::date;
  v_class         record;
  v_session       record;
  v_profile       record;
  v_start_time    time;
  v_taken         integer;
  v_unit          numeric(10,2);
  v_total         numeric(10,2);
  v_currency      text;
  v_payment       text;
  v_status        text;
  v_confirmed_at  timestamptz;
  v_clean_note    text;
  v_wa            text;
  v_ig            text;
  v_id            uuid;
  v_unique_ids    uuid[];
  v_found         integer := 0;
  v_session_id    uuid;
  v_created_ids   uuid[] := ARRAY[]::uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_seats IS NULL OR p_seats < 1 OR p_seats > 10 THEN
    RAISE EXCEPTION 'INVALID_SEATS' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT public._has_feature_flag('bookings', v_uid) THEN
    RAISE EXCEPTION 'BOOKINGS_DISABLED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT id, teacher_id, status, booking_mode, price_type, price, offer_price, currency,
         max_spots, start_date, end_date, external_organizer_name
    INTO v_class
    FROM public.classes WHERE id = p_class_id FOR UPDATE;

  IF NOT FOUND
     OR v_class.status <> 'published'
     OR v_class.booking_mode = 'none'
     OR v_class.teacher_id IS NULL
     OR v_class.external_organizer_name IS NOT NULL THEN
    RAISE EXCEPTION 'CLASS_NOT_BOOKABLE' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT public._has_feature_flag('bookings', v_class.teacher_id) THEN
    RAISE EXCEPTION 'TEACHER_BOOKINGS_DISABLED' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_class.teacher_id = v_uid THEN
    RAISE EXCEPTION 'OWN_CLASS' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT whatsapp, instagram INTO v_profile FROM public.profiles WHERE id = v_uid;
  v_wa := COALESCE(NULLIF(left(btrim(COALESCE(p_whatsapp, '')), 40), ''), NULLIF(btrim(COALESCE(v_profile.whatsapp, '')), ''));
  v_ig := COALESCE(NULLIF(left(btrim(COALESCE(p_instagram, '')), 100), ''), NULLIF(btrim(COALESCE(v_profile.instagram, '')), ''));

  IF COALESCE(p_save_contact, true) AND (v_wa IS NOT NULL OR v_ig IS NOT NULL) THEN
    UPDATE public.profiles
    SET whatsapp  = COALESCE(NULLIF(btrim(whatsapp), ''), v_wa),
        instagram = COALESCE(NULLIF(btrim(instagram), ''), v_ig)
    WHERE id = v_uid
      AND (
        (v_wa IS NOT NULL AND NULLIF(btrim(COALESCE(whatsapp, '')), '') IS NULL)
        OR (v_ig IS NOT NULL AND NULLIF(btrim(COALESCE(instagram, '')), '') IS NULL)
      );
  END IF;

  v_unit := CASE
    WHEN v_class.price_type = 'Gratis' THEN 0
    ELSE COALESCE(NULLIF(v_class.offer_price, 0), v_class.price, 0)
  END;
  v_total        := v_unit * p_seats;
  v_currency     := COALESCE(v_class.currency, 'PEN');
  v_payment      := CASE WHEN v_total = 0 THEN 'free' ELSE 'pay_at_venue' END;
  v_status       := CASE WHEN v_total = 0 THEN 'confirmed' ELSE 'pending_confirmation' END;
  v_confirmed_at := CASE WHEN v_total = 0 THEN now() ELSE NULL END;
  v_clean_note   := NULLIF(left(btrim(COALESCE(p_note, '')), 500), '');

  IF v_class.booking_mode = 'class' THEN
    IF p_session_ids IS NOT NULL AND COALESCE(array_length(p_session_ids, 1), 0) > 0 THEN
      RAISE EXCEPTION 'CLASS_NOT_BOOKABLE' USING ERRCODE = 'invalid_parameter_value';
    END IF;

    IF v_class.start_date IS NOT NULL THEN
      v_start_time := public._class_initial_start_time(p_class_id, v_class.start_date);
      IF v_start_time IS NOT NULL THEN
        IF ((v_class.start_date + v_start_time) AT TIME ZONE 'America/Lima') <= now() THEN
          RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
        END IF;
      ELSIF v_class.start_date < v_today THEN
        RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
      END IF;
    ELSIF v_class.end_date IS NOT NULL AND v_class.end_date < v_today THEN
      RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.bookings
      WHERE user_id = v_uid AND class_id = p_class_id AND session_id IS NULL
        AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show')
    ) THEN
      RAISE EXCEPTION 'ALREADY_BOOKED' USING ERRCODE = 'unique_violation';
    END IF;

    SELECT COALESCE(SUM(seats), 0) INTO v_taken
    FROM public.bookings
    WHERE class_id = p_class_id AND session_id IS NULL
      AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show');

    IF v_class.max_spots IS NOT NULL AND v_taken + p_seats > v_class.max_spots THEN
      RAISE EXCEPTION 'SOLD_OUT' USING ERRCODE = 'invalid_parameter_value';
    END IF;

    INSERT INTO public.bookings (
      user_id, class_id, session_id, status, confirmed_at, seats,
      price_amount, currency, payment_method, student_note,
      student_whatsapp, student_instagram
    )
    VALUES (
      v_uid, p_class_id, NULL, v_status, v_confirmed_at, p_seats,
      v_total, v_currency, v_payment, v_clean_note,
      v_wa, v_ig
    )
    RETURNING id INTO v_id;

    RETURN ARRAY[v_id];
  END IF;

  IF p_session_ids IS NULL OR COALESCE(array_length(p_session_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_session_ids) AS x WHERE x IS NULL) THEN
    RAISE EXCEPTION 'INVALID_SESSIONS' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_unique_ids FROM unnest(p_session_ids) AS x;
  IF array_length(v_unique_ids, 1) <> array_length(p_session_ids, 1)
     OR array_length(v_unique_ids, 1) > 20 THEN
    RAISE EXCEPTION 'INVALID_SESSIONS' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  FOR v_session IN
    SELECT id, session_date, start_time, capacity, status
    FROM public.class_sessions
    WHERE class_id = p_class_id
      AND id = ANY(v_unique_ids)
    ORDER BY id
    FOR UPDATE
  LOOP
    v_found := v_found + 1;
    IF v_session.status <> 'open' THEN
      RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
    END IF;
    IF ((v_session.session_date + v_session.start_time) AT TIME ZONE 'America/Lima') <= now() THEN
      RAISE EXCEPTION 'PAST_DATE' USING ERRCODE = 'invalid_parameter_value';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.bookings
      WHERE user_id = v_uid
        AND class_id = p_class_id
        AND session_id = v_session.id
        AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show')
    ) THEN
      RAISE EXCEPTION 'ALREADY_BOOKED' USING ERRCODE = 'unique_violation';
    END IF;

    SELECT COALESCE(SUM(seats), 0) INTO v_taken
    FROM public.bookings
    WHERE class_id = p_class_id
      AND session_id = v_session.id
      AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed', 'attended', 'no_show');

    IF v_session.capacity IS NOT NULL AND v_taken + p_seats > v_session.capacity THEN
      RAISE EXCEPTION 'SOLD_OUT' USING ERRCODE = 'invalid_parameter_value';
    END IF;
  END LOOP;

  IF v_found <> array_length(v_unique_ids, 1) THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  FOR v_session_id IN
    SELECT x FROM unnest(p_session_ids) WITH ORDINALITY AS t(x, ord) ORDER BY ord
  LOOP
    INSERT INTO public.bookings (
      user_id, class_id, session_id, status, confirmed_at, seats,
      price_amount, currency, payment_method, student_note,
      student_whatsapp, student_instagram
    )
    VALUES (
      v_uid, p_class_id, v_session_id, v_status, v_confirmed_at, p_seats,
      v_total, v_currency, v_payment, v_clean_note,
      v_wa, v_ig
    )
    RETURNING id INTO v_id;
    v_created_ids := array_append(v_created_ids, v_id);
  END LOOP;

  RETURN v_created_ids;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_bookings(uuid, uuid[], integer, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_bookings(uuid, uuid[], integer, text, text, text, boolean) TO authenticated;

-- ── 4. PREVISUALIZACIÓN Y REVOCACIÓN INDIVIDUAL TRANSACCIONAL ────────────────

CREATE OR REPLACE FUNCTION public.preview_revoke_bookings_access(p_user_id uuid)
RETURNS TABLE (
  user_id        uuid,
  user_role      text,
  has_access     boolean,
  classes_count  integer,
  bookings_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_today          date := (now() AT TIME ZONE 'America/Lima')::date;
  v_role           text;
  v_classes_count  integer := 0;
  v_bookings_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuario inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT p.role INTO v_role
  FROM public.profiles p
  WHERE p.id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado'
      USING ERRCODE = 'no_data_found';
  END IF;

  SELECT COUNT(*)::integer INTO v_classes_count
  FROM public.classes c
  WHERE c.teacher_id = p_user_id
    AND c.booking_mode <> 'none';

  SELECT COUNT(*)::integer INTO v_bookings_count
  FROM public.bookings b
  JOIN public.classes c ON c.id = b.class_id
  LEFT JOIN public.class_sessions s ON s.id = b.session_id
  WHERE c.teacher_id = p_user_id
    AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
    AND (
      COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
      OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
    );

  RETURN QUERY
  SELECT
    p_user_id,
    v_role,
    public._has_feature_flag('bookings', p_user_id),
    COALESCE(v_classes_count, 0),
    COALESCE(v_bookings_count, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.preview_revoke_bookings_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_revoke_bookings_access(uuid) TO authenticated;

-- Núcleo interno atómico compartido entre revocación individual y revocación masiva por rol.
CREATE OR REPLACE FUNCTION public._revoke_bookings_access_core(
  p_user_id            uuid,
  p_actor_id           uuid,
  p_scope              text,
  p_target_role        text,
  p_remove_beta_tester boolean,
  p_update_user_access boolean
)
RETURNS TABLE (
  audit_id           uuid,
  user_id            uuid,
  classes_disabled   integer,
  bookings_cancelled integer,
  emails_enqueued    integer,
  access_action      text,
  override_enabled   boolean,
  is_beta_tester     boolean,
  effective_enabled  boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_today              date := (now() AT TIME ZONE 'America/Lima')::date;
  v_profile            record;
  v_bookings_cancelled integer := 0;
  v_emails_enqueued    integer := 0;
  v_classes_disabled   integer := 0;
  v_access_action      text := 'already_disabled';
  v_audit_id           uuid;
  v_override_enabled   boolean;
  v_is_beta_tester     boolean := false;
BEGIN
  SELECT p.id, p.name, p.role, COALESCE(p.is_admin, false) AS is_admin
  INTO v_profile
  FROM public.profiles p
  WHERE p.id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Usuario no encontrado'
      USING ERRCODE = 'no_data_found';
  END IF;

  -- 1. Bloquear todas las clases del dueño en orden determinístico (mismo orden que reserve_booking/s)
  --    para serializar con reservas concurrentes y evitar deadlocks.
  PERFORM c.id
  FROM public.classes c
  WHERE c.teacher_id = p_user_id
  ORDER BY c.id
  FOR UPDATE;

  -- 2. Cancelar reservas vigentes (futuras/hoy o sin fecha) y encolar booking_cancelled en email_outbox.
  --    No toca reservas pasadas ni estados de asistencia (attended / no_show / expired / cancelled).
  WITH eligible AS (
    SELECT
      b.id,
      b.user_id,
      b.class_id,
      b.seats,
      b.price_amount,
      b.currency,
      b.payment_method,
      c.title          AS class_title,
      c.slug           AS class_slug,
      c.type           AS class_type,
      c.modality       AS class_modality,
      c.start_date     AS class_start_date,
      c.end_date       AS class_end_date,
      s.session_date,
      s.start_time     AS session_start_time,
      s.end_time       AS session_end_time
    FROM public.bookings b
    JOIN public.classes c ON c.id = b.class_id
    LEFT JOIN public.class_sessions s ON s.id = b.session_id
    WHERE c.teacher_id = p_user_id
      AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
      AND (
        COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
        OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
      )
    ORDER BY b.id
    FOR UPDATE OF b
  ),
  cancelled AS (
    UPDATE public.bookings b
    SET
      status        = 'cancelled',
      cancelled_at  = now(),
      cancelled_by  = p_actor_id,
      cancel_reason = 'access_revoked'
    FROM eligible e
    WHERE b.id = e.id
    RETURNING
      b.id,
      e.user_id,
      e.class_id,
      e.seats,
      e.price_amount,
      e.currency,
      e.payment_method,
      e.class_title,
      e.class_slug,
      e.class_type,
      e.class_modality,
      e.class_start_date,
      e.class_end_date,
      e.session_date,
      e.session_start_time,
      e.session_end_time
  ),
  enqueued AS (
    INSERT INTO public.email_outbox (to_email, template, payload, dedupe_key)
    SELECT
      btrim(u.email::text),
      'booking_cancelled',
      jsonb_strip_nulls(jsonb_build_object(
        'locale', 'es',
        'bookingId', ca.id,
        'classId', ca.class_id,
        'classTitle', ca.class_title,
        'classSlug', ca.class_slug,
        'classType', ca.class_type,
        'modality', ca.class_modality,
        'seats', ca.seats,
        'price', ca.price_amount,
        'currency', ca.currency,
        'paymentMethod', ca.payment_method,
        'date', to_char(COALESCE(ca.session_date, ca.class_start_date), 'YYYY-MM-DD'),
        'startTime', to_char(
          COALESCE(ca.session_start_time, public._class_initial_start_time(ca.class_id, ca.class_start_date)),
          'HH24:MI'
        ),
        'endTime', to_char(
          COALESCE(ca.session_end_time, public._class_effective_end_time(ca.class_id, COALESCE(ca.class_end_date, ca.class_start_date))),
          'HH24:MI'
        ),
        'teacherName', v_profile.name,
        'reason', 'access_revoked'
      )),
      'booking_cancelled:' || ca.id::text
    FROM cancelled ca
    JOIN auth.users u ON u.id = ca.user_id
    WHERE NULLIF(btrim(COALESCE(u.email::text, '')), '') IS NOT NULL
    ON CONFLICT (dedupe_key) DO NOTHING
    RETURNING id
  )
  SELECT
    (SELECT COUNT(*)::integer FROM cancelled),
    (SELECT COUNT(*)::integer FROM enqueued)
  INTO v_bookings_cancelled, v_emails_enqueued;

  -- 3. Desactivar booking_mode en sus clases DESPUÉS de cancelar reservas para pasar classes_guard_bookings.
  UPDATE public.classes
  SET booking_mode = 'none'
  WHERE teacher_id = p_user_id
    AND booking_mode <> 'none';
  GET DIAGNOSTICS v_classes_disabled = ROW_COUNT;

  -- 4. Quitar acceso según corresponda.
  IF p_update_user_access THEN
    IF p_remove_beta_tester THEN
      DELETE FROM public.beta_testers
      WHERE public.beta_testers.user_id = p_user_id;
      IF FOUND THEN
        v_access_action := 'beta_tester_removed';
      END IF;
    END IF;

    DELETE FROM public.feature_flag_users ffu
    WHERE ffu.flag_key = 'bookings'
      AND ffu.user_id = p_user_id
      AND ffu.enabled = true;
    IF FOUND AND v_access_action = 'already_disabled' THEN
      v_access_action := 'override_removed';
    END IF;

    IF public._has_feature_flag('bookings', p_user_id) THEN
      INSERT INTO public.feature_flag_users (flag_key, user_id, enabled, note, updated_by, updated_at)
      VALUES ('bookings', p_user_id, false, 'access_revoked', p_actor_id, now())
      ON CONFLICT (flag_key, user_id)
      DO UPDATE SET
        enabled    = false,
        note       = 'access_revoked',
        updated_by = p_actor_id,
        updated_at = now();
      v_access_action := 'override_false';
    END IF;
  ELSE
    -- En cambio masivo de rol a 'none', limpiar overrides manuales positivos del usuario.
    DELETE FROM public.feature_flag_users ffu
    WHERE ffu.flag_key = 'bookings'
      AND ffu.user_id = p_user_id
      AND ffu.enabled = true;
    v_access_action := 'role_none';
  END IF;

  -- 5. Insertar fila de auditoría en la misma transacción.
  INSERT INTO public.bookings_access_revocations (
    target_user_id,
    actor_user_id,
    scope,
    target_role,
    classes_disabled,
    bookings_cancelled,
    emails_enqueued,
    access_action
  )
  VALUES (
    p_user_id,
    p_actor_id,
    p_scope,
    p_target_role,
    COALESCE(v_classes_disabled, 0),
    COALESCE(v_bookings_cancelled, 0),
    COALESCE(v_emails_enqueued, 0),
    v_access_action
  )
  RETURNING id INTO v_audit_id;

  SELECT ffu.enabled INTO v_override_enabled
  FROM public.feature_flag_users ffu
  WHERE ffu.flag_key = 'bookings'
    AND ffu.user_id = p_user_id;

  SELECT EXISTS(
    SELECT 1 FROM public.beta_testers bt WHERE bt.user_id = p_user_id
  ) INTO v_is_beta_tester;

  RETURN QUERY
  SELECT
    v_audit_id,
    p_user_id,
    COALESCE(v_classes_disabled, 0),
    COALESCE(v_bookings_cancelled, 0),
    COALESCE(v_emails_enqueued, 0),
    v_access_action,
    v_override_enabled,
    v_is_beta_tester,
    public._has_feature_flag('bookings', p_user_id);
END;
$$;

REVOKE ALL ON FUNCTION public._revoke_bookings_access_core(uuid, uuid, text, text, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._revoke_bookings_access_core(uuid, uuid, text, text, boolean, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.revoke_bookings_access(
  p_user_id            uuid,
  p_remove_beta_tester boolean DEFAULT false
)
RETURNS TABLE (
  audit_id           uuid,
  user_id            uuid,
  classes_disabled   integer,
  bookings_cancelled integer,
  emails_enqueued    integer,
  access_action      text,
  override_enabled   boolean,
  is_beta_tester     boolean,
  effective_enabled  boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Usuario inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public._revoke_bookings_access_core(
    p_user_id,
    auth.uid(),
    'user',
    NULL,
    COALESCE(p_remove_beta_tester, false),
    true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_bookings_access(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_bookings_access(uuid, boolean) TO authenticated;

-- ── 5. PREVISUALIZACIÓN Y REVOCACIÓN MASIVA POR ROL (profesor / academia) ───

CREATE OR REPLACE FUNCTION public.preview_revoke_role_bookings_access(p_role text)
RETURNS TABLE (
  role           text,
  affected_users integer,
  classes_count  integer,
  bookings_count integer,
  bulk_allowed   boolean,
  max_users      integer,
  max_bookings   integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_today          date    := (now() AT TIME ZONE 'America/Lima')::date;
  v_max_users      integer := 200;
  v_max_bookings   integer := 2000;
  v_affected_users integer := 0;
  v_classes_count  integer := 0;
  v_bookings_count integer := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_role NOT IN ('profesor', 'academia') THEN
    RAISE EXCEPTION 'Rol inválido para revocación masiva'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT COUNT(*)::integer INTO v_affected_users
  FROM public.profiles p
  WHERE p.role = p_role
    AND (
      public._has_feature_flag('bookings', p.id)
      OR EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.teacher_id = p.id
          AND c.booking_mode <> 'none'
      )
      OR EXISTS (
        SELECT 1
        FROM public.bookings b
        JOIN public.classes c ON c.id = b.class_id
        LEFT JOIN public.class_sessions s ON s.id = b.session_id
        WHERE c.teacher_id = p.id
          AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
          AND (
            COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
            OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
          )
      )
    );

  SELECT COUNT(*)::integer INTO v_classes_count
  FROM public.classes c
  JOIN public.profiles p ON p.id = c.teacher_id
  WHERE p.role = p_role
    AND c.booking_mode <> 'none';

  SELECT COUNT(*)::integer INTO v_bookings_count
  FROM public.bookings b
  JOIN public.classes c ON c.id = b.class_id
  JOIN public.profiles p ON p.id = c.teacher_id
  LEFT JOIN public.class_sessions s ON s.id = b.session_id
  WHERE p.role = p_role
    AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
    AND (
      COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
      OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
    );

  RETURN QUERY
  SELECT
    p_role,
    COALESCE(v_affected_users, 0),
    COALESCE(v_classes_count, 0),
    COALESCE(v_bookings_count, 0),
    (COALESCE(v_affected_users, 0) <= v_max_users AND COALESCE(v_bookings_count, 0) <= v_max_bookings),
    v_max_users,
    v_max_bookings;
END;
$$;

REVOKE ALL ON FUNCTION public.preview_revoke_role_bookings_access(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_revoke_role_bookings_access(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_role_bookings_access(
  p_role                      text,
  p_set_role_mode_none        boolean DEFAULT true,
  p_admins_auto_enabled       boolean DEFAULT NULL,
  p_beta_testers_auto_enabled boolean DEFAULT NULL
)
RETURNS TABLE (
  role               text,
  users_revoked      integer,
  classes_disabled   integer,
  bookings_cancelled integer,
  emails_enqueued    integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_today          date    := (now() AT TIME ZONE 'America/Lima')::date;
  v_max_users      integer := 200;
  v_max_bookings   integer := 2000;
  v_set_none       boolean := COALESCE(p_set_role_mode_none, true);
  v_flag           public.feature_flags%ROWTYPE;
  v_affected_ids   uuid[];
  v_bookings_est   integer := 0;
  v_uid            uuid;
  v_res            record;
  v_total_users    integer := 0;
  v_total_classes  integer := 0;
  v_total_bookings integer := 0;
  v_total_emails   integer := 0;
  v_role_modes     jsonb;
  v_profesor_mode  text;
  v_academia_mode  text;
  v_alumno_mode    text;
  v_status         text;
  v_allowed_roles  text[];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_role NOT IN ('profesor', 'academia') THEN
    RAISE EXCEPTION 'Rol inválido para revocación masiva'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT * INTO v_flag
  FROM public.feature_flags
  WHERE key = 'bookings'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Flag no encontrado'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT COALESCE(array_agg(p.id ORDER BY p.id), ARRAY[]::uuid[])
  INTO v_affected_ids
  FROM public.profiles p
  WHERE p.role = p_role
    AND (
      public._has_feature_flag('bookings', p.id)
      OR EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.teacher_id = p.id
          AND c.booking_mode <> 'none'
      )
      OR EXISTS (
        SELECT 1
        FROM public.bookings b
        JOIN public.classes c ON c.id = b.class_id
        LEFT JOIN public.class_sessions s ON s.id = b.session_id
        WHERE c.teacher_id = p.id
          AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
          AND (
            COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
            OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
          )
      )
    );

  SELECT COUNT(*)::integer INTO v_bookings_est
  FROM public.bookings b
  JOIN public.classes c ON c.id = b.class_id
  JOIN public.profiles p ON p.id = c.teacher_id
  LEFT JOIN public.class_sessions s ON s.id = b.session_id
  WHERE p.role = p_role
    AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
    AND (
      COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
      OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
    );

  IF COALESCE(array_length(v_affected_ids, 1), 0) > v_max_users
     OR COALESCE(v_bookings_est, 0) > v_max_bookings THEN
    RAISE EXCEPTION 'BULK_REVOKE_LIMIT_EXCEEDED'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  FOREACH v_uid IN ARRAY v_affected_ids
  LOOP
    SELECT * INTO v_res
    FROM public._revoke_bookings_access_core(
      v_uid,
      auth.uid(),
      'role_bulk',
      p_role,
      false,
      NOT v_set_none
    );
    v_total_users    := v_total_users + 1;
    v_total_classes  := v_total_classes + COALESCE(v_res.classes_disabled, 0);
    v_total_bookings := v_total_bookings + COALESCE(v_res.bookings_cancelled, 0);
    v_total_emails   := v_total_emails + COALESCE(v_res.emails_enqueued, 0);
  END LOOP;

  IF v_set_none THEN
    v_role_modes := jsonb_set(v_flag.role_modes, ARRAY[p_role], '"none"'::jsonb, true);
    v_profesor_mode := COALESCE(v_role_modes ->> 'profesor', 'none');
    v_academia_mode := COALESCE(v_role_modes ->> 'academia', 'none');
    v_alumno_mode   := COALESCE(v_role_modes ->> 'alumno', 'none');

    IF v_profesor_mode = 'none' AND v_academia_mode = 'none' AND v_alumno_mode = 'none' THEN
      v_status := 'off';
    ELSIF v_profesor_mode = 'selected' OR v_academia_mode = 'selected' OR v_alumno_mode = 'selected' THEN
      v_status := 'beta';
    ELSE
      v_status := 'global';
    END IF;

    v_allowed_roles := ARRAY[]::text[];
    IF v_profesor_mode <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'profesor'); END IF;
    IF v_academia_mode <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'academia'); END IF;
    IF v_alumno_mode   <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'alumno');   END IF;

    UPDATE public.feature_flags
    SET
      role_modes                = jsonb_build_object(
        'profesor', v_profesor_mode,
        'academia', v_academia_mode,
        'alumno',   v_alumno_mode
      ),
      status                    = v_status,
      allowed_roles             = v_allowed_roles,
      admins_auto_enabled       = COALESCE(p_admins_auto_enabled, v_flag.admins_auto_enabled),
      beta_testers_auto_enabled = COALESCE(p_beta_testers_auto_enabled, v_flag.beta_testers_auto_enabled),
      updated_by                = auth.uid(),
      updated_at                = now()
    WHERE key = 'bookings';
  END IF;

  RETURN QUERY
  SELECT
    p_role,
    v_total_users,
    v_total_classes,
    v_total_bookings,
    v_total_emails;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_role_bookings_access(text, boolean, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_role_bookings_access(text, boolean, boolean, boolean) TO authenticated;

-- ── 6. PROTECCIÓN EN admin_update_feature_flag PARA bookings -> none ─────────

CREATE OR REPLACE FUNCTION public.admin_update_feature_flag(
  p_flag_key                  text,
  p_role_modes                jsonb,
  p_admins_auto_enabled       boolean,
  p_beta_testers_auto_enabled boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_today         date := (now() AT TIME ZONE 'America/Lima')::date;
  v_existing      public.feature_flags%ROWTYPE;
  v_profesor_mode text;
  v_academia_mode text;
  v_alumno_mode   text;
  v_normalized    jsonb;
  v_status        text;
  v_allowed_roles text[];
  v_role          text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'No autorizado'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_role_modes IS NULL OR jsonb_typeof(p_role_modes) <> 'object' THEN
    RAISE EXCEPTION 'role_modes inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  v_profesor_mode := p_role_modes ->> 'profesor';
  v_academia_mode := p_role_modes ->> 'academia';
  v_alumno_mode   := p_role_modes ->> 'alumno';

  IF v_profesor_mode NOT IN ('none', 'selected', 'all')
     OR v_academia_mode NOT IN ('none', 'selected', 'all')
     OR v_alumno_mode   NOT IN ('none', 'selected', 'all') THEN
    RAISE EXCEPTION 'Modo de acceso por rol inválido'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT * INTO v_existing
  FROM public.feature_flags
  WHERE key = p_flag_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Flag no encontrado'
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- Si se intenta pasar profesor o academia a 'none' en 'bookings' sin pasar por
  -- admin_revoke_role_bookings_access, bloquear si existen clases con reserva o reservas vigentes.
  IF p_flag_key = 'bookings' THEN
    FOREACH v_role IN ARRAY ARRAY['profesor', 'academia']::text[]
    LOOP
      IF (p_role_modes ->> v_role) = 'none'
         AND COALESCE(v_existing.role_modes ->> v_role, 'none') <> 'none' THEN
        IF EXISTS (
          SELECT 1
          FROM public.classes c
          JOIN public.profiles p ON p.id = c.teacher_id
          WHERE p.role = v_role
            AND (
              c.booking_mode <> 'none'
              OR EXISTS (
                SELECT 1
                FROM public.bookings b
                LEFT JOIN public.class_sessions s ON s.id = b.session_id
                WHERE b.class_id = c.id
                  AND b.status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
                  AND (
                    COALESCE(s.session_date, c.end_date, c.start_date) IS NULL
                    OR COALESCE(s.session_date, c.end_date, c.start_date) >= v_today
                  )
              )
            )
        ) THEN
          RAISE EXCEPTION 'ROLE_HAS_ACTIVE_BOOKINGS'
            USING ERRCODE = 'invalid_parameter_value';
        END IF;
      END IF;
    END LOOP;
  END IF;

  v_normalized := jsonb_build_object(
    'profesor', v_profesor_mode,
    'academia', v_academia_mode,
    'alumno',   v_alumno_mode
  );

  IF v_profesor_mode = 'none' AND v_academia_mode = 'none' AND v_alumno_mode = 'none' THEN
    v_status := 'off';
  ELSIF v_profesor_mode = 'selected' OR v_academia_mode = 'selected' OR v_alumno_mode = 'selected' THEN
    v_status := 'beta';
  ELSE
    v_status := 'global';
  END IF;

  v_allowed_roles := ARRAY[]::text[];
  IF v_profesor_mode <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'profesor'); END IF;
  IF v_academia_mode <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'academia'); END IF;
  IF v_alumno_mode   <> 'none' THEN v_allowed_roles := array_append(v_allowed_roles, 'alumno');   END IF;

  UPDATE public.feature_flags
  SET
    role_modes                = v_normalized,
    status                    = v_status,
    allowed_roles             = v_allowed_roles,
    admins_auto_enabled       = COALESCE(p_admins_auto_enabled, true),
    beta_testers_auto_enabled = COALESCE(p_beta_testers_auto_enabled, true),
    updated_by                = auth.uid(),
    updated_at                = now()
  WHERE key = p_flag_key;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_feature_flag(text, jsonb, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_feature_flag(text, jsonb, boolean, boolean) TO authenticated;
