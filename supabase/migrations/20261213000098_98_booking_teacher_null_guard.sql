-- ============================================================
-- 98 — KYN-13: Cerrar bypass por lógica ternaria NULL en 6 RPCs de reservas
--
-- Cuando `classes.teacher_id IS NULL` (organizadores externos, migración 67,
-- reasignaciones), evaluar `NOT (v_teacher = v_uid OR public.is_admin())` con
-- `is_admin() = false` produce `NOT (NULL OR false) = NOT NULL = NULL`, y el
-- `IF` no dispara `RAISE EXCEPTION 'NOT_ALLOWED'`.
--
-- Esta migración envuelve el guard de propiedad con `COALESCE(..., false)` en
-- las 6 RPCs `SECURITY DEFINER` afectadas, preservando exactamente sus firmas,
-- lógica de negocio y permisos:
--   1. generate_class_sessions (exige además v_uid IS NOT NULL)
--   2. cancel_booking (mantiene acceso del dueño de la reserva)
--   3. cancel_class_session
--   4. confirm_booking
--   5. set_booking_attendance
--   6. close_class_attendance
-- ============================================================

-- ── 1. RPC: generate_class_sessions ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.generate_class_sessions(p_class_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_teacher uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT teacher_id INTO v_teacher FROM public.classes WHERE id = p_class_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLASS_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT COALESCE(v_teacher = v_uid OR public.is_admin(), false) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN public._refresh_class_sessions(p_class_id);
END;
$$;

-- ── 2. RPC: cancel_booking ───────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.cancel_booking(p_booking_id uuid, p_reason text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_booking record;
  v_class   record;
  v_date    date;
  v_time    time;
  v_start   timestamptz;
  v_hours   integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT b.id, b.user_id, b.class_id, b.session_id, b.status INTO v_booking
    FROM public.bookings b WHERE b.id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT teacher_id, cancellation_policy, start_date INTO v_class
    FROM public.classes WHERE id = v_booking.class_id;
  IF NOT COALESCE(v_booking.user_id = v_uid OR v_class.teacher_id = v_uid OR public.is_admin(), false) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_booking.status NOT IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed') THEN
    RAISE EXCEPTION 'NOT_CANCELLABLE' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  -- La política de cancelación solo aplica cuando el alumno cancela una reserva YA confirmada.
  -- Mientras está en 'pending_confirmation' el alumno puede cancelar libremente.
  IF v_booking.status <> 'pending_confirmation'
     AND v_booking.user_id = v_uid
     AND v_class.teacher_id IS DISTINCT FROM v_uid
     AND NOT COALESCE(public.is_admin(), false) THEN
    IF v_booking.session_id IS NOT NULL THEN
      SELECT session_date, start_time INTO v_date, v_time
        FROM public.class_sessions WHERE id = v_booking.session_id;
    ELSE
      v_date := v_class.start_date;
      v_time := public._class_initial_start_time(v_booking.class_id, v_class.start_date);
    END IF;

    IF v_date IS NOT NULL THEN
      v_start := ((v_date + COALESCE(v_time, time '00:00')) AT TIME ZONE 'America/Lima');
      v_hours := CASE v_class.cancellation_policy
                   WHEN 'flexible' THEN 24
                   WHEN 'estricta' THEN 168
                   ELSE 48
                 END;
      IF now() > v_start - make_interval(hours => v_hours) THEN
        RAISE EXCEPTION 'CANCEL_WINDOW_CLOSED' USING ERRCODE = 'invalid_parameter_value';
      END IF;
    END IF;
  END IF;

  UPDATE public.bookings
  SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
      cancel_reason = NULLIF(btrim(COALESCE(p_reason, '')), '')
  WHERE id = p_booking_id;
END;
$$;

-- ── 3. RPC: cancel_class_session ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.cancel_class_session(p_session_id uuid, p_reason text DEFAULT NULL)
RETURNS uuid[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid           uuid := auth.uid();
  v_class_id      uuid;
  v_teacher       uuid;
  v_session       record;
  v_cancelled_ids uuid[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT class_id INTO v_class_id FROM public.class_sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT teacher_id INTO v_teacher FROM public.classes WHERE id = v_class_id FOR UPDATE;
  IF NOT COALESCE(v_teacher = v_uid OR public.is_admin(), false) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT id, status INTO v_session FROM public.class_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  IF v_session.status = 'cancelled' THEN
    RETURN ARRAY[]::uuid[];
  END IF;

  UPDATE public.class_sessions SET status = 'cancelled' WHERE id = p_session_id;

  WITH updated AS (
    UPDATE public.bookings
    SET status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
        cancel_reason = COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'session_cancelled')
    WHERE session_id = p_session_id
      AND status IN ('hold', 'pending_payment', 'pending_confirmation', 'confirmed')
    RETURNING id
  )
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[]) INTO v_cancelled_ids FROM updated;

  RETURN v_cancelled_ids;
END;
$$;

-- ── 4. RPC: confirm_booking ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.confirm_booking(p_booking_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_booking record;
  v_teacher uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT b.id, b.class_id, b.status INTO v_booking
    FROM public.bookings b WHERE b.id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT teacher_id INTO v_teacher FROM public.classes WHERE id = v_booking.class_id;
  IF NOT COALESCE(v_teacher = v_uid OR public.is_admin(), false) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_booking.status = 'confirmed' THEN
    RETURN false;
  END IF;

  IF v_booking.status <> 'pending_confirmation' THEN
    RAISE EXCEPTION 'NOT_CONFIRMABLE' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  UPDATE public.bookings
  SET status = 'confirmed',
      confirmed_at = now(),
      confirmed_by = v_uid
  WHERE id = p_booking_id;

  RETURN true;
END;
$$;

-- ── 5. RPC: set_booking_attendance ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.set_booking_attendance(p_booking_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_today      date := (now() AT TIME ZONE 'America/Lima')::date;
  v_booking    record;
  v_class      record;
  v_date       date;
  v_start_time time;
  v_end_time   time;
  v_end_ts     timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_status NOT IN ('confirmed', 'attended', 'no_show') THEN
    RAISE EXCEPTION 'INVALID_STATUS' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  SELECT b.id, b.class_id, b.session_id, b.status INTO v_booking
    FROM public.bookings b WHERE b.id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;

  SELECT teacher_id, start_date, end_date INTO v_class
    FROM public.classes WHERE id = v_booking.class_id;
  IF NOT COALESCE(v_class.teacher_id = v_uid OR public.is_admin(), false) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_booking.status NOT IN ('confirmed', 'attended', 'no_show') THEN
    RAISE EXCEPTION 'NOT_CANCELLABLE' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_status = 'no_show' THEN
    IF v_booking.session_id IS NOT NULL THEN
      SELECT session_date, start_time, end_time
        INTO v_date, v_start_time, v_end_time
        FROM public.class_sessions
       WHERE id = v_booking.session_id;
    ELSE
      v_date := COALESCE(v_class.end_date, v_class.start_date);
      v_start_time := public._class_initial_start_time(v_booking.class_id, v_date);
      v_end_time := public._class_effective_end_time(v_booking.class_id, v_date);
    END IF;

    IF v_date IS NOT NULL THEN
      IF v_end_time IS NOT NULL THEN
        v_end_ts := ((v_date + v_end_time) AT TIME ZONE 'America/Lima')
          + CASE
              WHEN v_start_time IS NOT NULL AND v_end_time < v_start_time THEN interval '1 day'
              ELSE interval '0'
            END;
        IF now() < v_end_ts THEN
          RAISE EXCEPTION 'FUTURE_DATE' USING ERRCODE = 'invalid_parameter_value';
        END IF;
      ELSIF v_start_time IS NOT NULL THEN
        v_end_ts := ((v_date + v_start_time) AT TIME ZONE 'America/Lima') + interval '1 hour';
        IF now() < v_end_ts THEN
          RAISE EXCEPTION 'FUTURE_DATE' USING ERRCODE = 'invalid_parameter_value';
        END IF;
      ELSIF v_date >= v_today THEN
        RAISE EXCEPTION 'FUTURE_DATE' USING ERRCODE = 'invalid_parameter_value';
      END IF;
    END IF;
  END IF;

  UPDATE public.bookings SET status = p_status WHERE id = p_booking_id;
END;
$$;

-- ── 6. RPC: close_class_attendance ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.close_class_attendance(
  p_class_id   uuid,
  p_session_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_teacher uuid;
  v_count   integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'NOT_AUTHENTICATED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT teacher_id INTO v_teacher FROM public.classes WHERE id = p_class_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'CLASS_NOT_FOUND' USING ERRCODE = 'no_data_found';
  END IF;
  IF NOT COALESCE(v_teacher = v_uid OR public.is_admin(), false) THEN
    RAISE EXCEPTION 'NOT_ALLOWED' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_session_id IS NOT NULL THEN
    PERFORM 1 FROM public.class_sessions
      WHERE id = p_session_id AND class_id = p_class_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'SESSION_NOT_FOUND' USING ERRCODE = 'no_data_found';
    END IF;
  END IF;

  UPDATE public.bookings
  SET status = 'attended'
  WHERE class_id = p_class_id
    AND session_id IS NOT DISTINCT FROM p_session_id
    AND status = 'confirmed';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- ── 7. PERMISOS DE EJECUCIÓN (réplica exacta de migraciones 84, 88 y 91) ────

REVOKE EXECUTE ON FUNCTION public.generate_class_sessions(uuid)   FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.generate_class_sessions(uuid)   TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_booking(uuid, text)          FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.cancel_booking(uuid, text)      TO authenticated;

REVOKE ALL ON FUNCTION public.cancel_class_session(uuid, text)    FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.cancel_class_session(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.confirm_booking(uuid)               FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.confirm_booking(uuid)           TO authenticated;

REVOKE ALL ON FUNCTION public.set_booking_attendance(uuid, text)  FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.set_booking_attendance(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.close_class_attendance(uuid, uuid)  FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.close_class_attendance(uuid, uuid) TO authenticated;
