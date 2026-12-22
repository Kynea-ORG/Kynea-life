-- =============================================================================
-- 104 — RPC atómica para consumir booking_action_tokens (KYN-22)
-- =============================================================================
-- Reemplaza el flujo no atómico en dos pasos (UPDATE booking_action_tokens
-- seguido de UPDATE bookings) por una única transacción en Postgres.
--
-- Garantías:
--  1. Bloquea las filas afectadas con FOR UPDATE (token y reserva).
--  2. Valida expiración, existencia y pertenencia de la clase al teacher_id
--     del token (incluyendo guard contra teacher_id IS NULL).
--  3. Si el token ya fue usado o la reserva ya salió de 'pending_confirmation',
--     devuelve outcome = 'already_resolved' sin mutar nada.
--  4. Actualiza public.bookings y public.booking_action_tokens.used_at dentro
--     de la misma transacción: cualquier error en el UPDATE de bookings revierte
--     por completo el consumo del token y propaga el error al caller.
--  5. Restringida exclusivamente a service_role.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.execute_booking_action_token(
  p_token_hash     text,
  p_decision       text,
  p_release_reason text DEFAULT NULL,
  p_now            timestamptz DEFAULT now()
)
RETURNS TABLE (
  outcome        text,
  current_status text,
  booking_id     uuid,
  teacher_id     uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_now              timestamptz := COALESCE(p_now, now());
  v_tok              record;
  v_booking          record;
  v_class_teacher_id uuid;
  v_updated          integer;
  v_release_reason   text;
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('confirm', 'release') THEN
    RAISE EXCEPTION 'INVALID_DECISION' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  IF p_token_hash IS NULL OR btrim(p_token_hash) = '' THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- Bloquear fila del token para serializar ejecuciones concurrentes.
  SELECT t.token_hash, t.booking_id, t.teacher_id, t.expires_at, t.used_at
    INTO v_tok
    FROM public.booking_action_tokens t
   WHERE t.token_hash = p_token_hash
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  IF v_tok.expires_at <= v_now THEN
    RETURN QUERY SELECT 'expired'::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- Bloquear fila de la reserva antes de evaluar o mutar su estado.
  SELECT b.id, b.class_id, b.status
    INTO v_booking
    FROM public.bookings b
   WHERE b.id = v_tok.booking_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  SELECT c.teacher_id
    INTO v_class_teacher_id
    FROM public.classes c
   WHERE c.id = v_booking.class_id;

  IF NOT FOUND OR v_class_teacher_id IS DISTINCT FROM v_tok.teacher_id THEN
    RETURN QUERY SELECT 'invalid'::text, NULL::text, NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- Idempotencia: si el token ya se consumió o la reserva ya no está pendiente.
  IF v_tok.used_at IS NOT NULL OR v_booking.status <> 'pending_confirmation' THEN
    RETURN QUERY SELECT 'already_resolved'::text, v_booking.status::text, v_booking.id, v_tok.teacher_id;
    RETURN;
  END IF;

  IF p_decision = 'confirm' THEN
    UPDATE public.bookings
       SET status       = 'confirmed',
           confirmed_at = v_now,
           confirmed_by = v_tok.teacher_id
     WHERE id = v_booking.id
       AND status = 'pending_confirmation';

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
      RAISE EXCEPTION 'BOOKING_UPDATE_FAILED' USING ERRCODE = 'data_exception';
    END IF;

    UPDATE public.booking_action_tokens
       SET used_at = v_now
     WHERE token_hash = v_tok.token_hash
       AND used_at IS NULL;

    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated <> 1 THEN
      RAISE EXCEPTION 'TOKEN_CLAIM_FAILED' USING ERRCODE = 'data_exception';
    END IF;

    RETURN QUERY SELECT 'confirmed'::text, 'confirmed'::text, v_booking.id, v_tok.teacher_id;
    RETURN;
  END IF;

  v_release_reason := COALESCE(
    NULLIF(btrim(COALESCE(p_release_reason, '')), ''),
    'Cupo liberado por el profesor (sin confirmación)'
  );

  UPDATE public.bookings
     SET status        = 'cancelled',
         cancelled_at  = v_now,
         cancelled_by  = v_tok.teacher_id,
         cancel_reason = v_release_reason
   WHERE id = v_booking.id
     AND status = 'pending_confirmation';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'BOOKING_UPDATE_FAILED' USING ERRCODE = 'data_exception';
  END IF;

  UPDATE public.booking_action_tokens
     SET used_at = v_now
   WHERE token_hash = v_tok.token_hash
     AND used_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'TOKEN_CLAIM_FAILED' USING ERRCODE = 'data_exception';
  END IF;

  RETURN QUERY SELECT 'released'::text, 'cancelled'::text, v_booking.id, v_tok.teacher_id;
END;
$$;

REVOKE ALL ON FUNCTION public.execute_booking_action_token(text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_booking_action_token(text, text, text, timestamptz)
  TO service_role;
