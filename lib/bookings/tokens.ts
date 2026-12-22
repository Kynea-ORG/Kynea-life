import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { pickInitialSchedule, limaToDate } from './dates';
import type { BookingStatus } from './types';

export const TEACHER_RELEASE_REASON = 'Cupo liberado por el profesor (sin confirmación)';

export function hashActionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim()).digest('hex');
}

/** Calcula una expiración segura para un token 1-tap (mínimo 72h, o 54h después de la clase). */
export function computeTokenExpiry(opts: {
  date?: string | null;
  startTime?: string | null;
  now?: Date;
}): Date {
  const now = opts.now ?? new Date();
  const minExpiry = now.getTime() + 72 * 3_600_000;
  if (opts.date) {
    const startMs = limaToDate(opts.date, opts.startTime ?? '23:59').getTime();
    const afterClass = startMs + 54 * 3_600_000;
    return new Date(Math.max(minExpiry, afterClass));
  }
  return new Date(now.getTime() + 14 * 86_400_000);
}

/** Crea un token opaco de acción 1-tap, persiste solo su hash SHA-256 y devuelve el token crudo. */
export async function createBookingActionToken(
  admin: SupabaseClient,
  opts: { bookingId: string; teacherId: string; date?: string | null; startTime?: string | null; now?: Date },
): Promise<string | null> {
  try {
    const raw = randomBytes(32).toString('base64url');
    const tokenHash = hashActionToken(raw);
    const expiresAt = computeTokenExpiry({ date: opts.date, startTime: opts.startTime, now: opts.now });
    const { error } = await admin.from('booking_action_tokens').insert({
      token_hash: tokenHash,
      booking_id: opts.bookingId,
      teacher_id: opts.teacherId,
      expires_at: expiresAt.toISOString(),
    });
    if (error) {
      console.error('[createBookingActionToken]', error.message);
      return null;
    }
    return raw;
  } catch (err) {
    console.error('[createBookingActionToken]', err);
    return null;
  }
}

export interface ActionTokenBookingView {
  bookingId: string;
  teacherId: string;
  status: BookingStatus;
  seats: number;
  priceAmount: number;
  currency: string;
  classTitle: string;
  modality: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  studentName?: string;
  studentWhatsapp?: string;
  studentInstagram?: string;
  studentNote?: string;
}

export type LoadActionTokenResult =
  | { ok: true; used: boolean; booking: ActionTokenBookingView }
  | { ok: false; reason: 'missing' | 'invalid' | 'expired' };

/**
 * Inspecciona un token sin mutar nada en DB (protección contra link-scanners de Gmail/Outlook).
 */
export async function loadBookingActionByToken(
  admin: SupabaseClient,
  rawToken: string | null | undefined,
  now = new Date(),
): Promise<LoadActionTokenResult> {
  const clean = rawToken?.trim();
  if (!clean || clean.length < 16) return { ok: false, reason: 'missing' };

  const tokenHash = hashActionToken(clean);
  const { data: tok, error: tokErr } = await admin
    .from('booking_action_tokens')
    .select('booking_id, teacher_id, expires_at, used_at')
    .eq('token_hash', tokenHash)
    .single();

  if (tokErr || !tok) return { ok: false, reason: 'invalid' };
  const typedTok = tok as { booking_id: string; teacher_id: string; expires_at: string; used_at: string | null };

  if (Date.parse(typedTok.expires_at) <= now.getTime()) {
    return { ok: false, reason: 'expired' };
  }

  const { data: row, error: bookingErr } = await admin
    .from('bookings')
    .select(`
      id, user_id, status, seats, price_amount, currency, student_note, student_whatsapp, student_instagram,
      class:classes(id, title, modality, start_date, teacher_id, class_schedules(day_of_week, start_time, end_time)),
      session:class_sessions(session_date, start_time, end_time)
    `)
    .eq('id', typedTok.booking_id)
    .single();

  if (bookingErr || !row) return { ok: false, reason: 'invalid' };

  type BookingQueryRow = {
    id: string;
    user_id: string;
    status: string;
    seats: number;
    price_amount: number | string;
    currency: string;
    student_note: string | null;
    student_whatsapp: string | null;
    student_instagram: string | null;
    class: {
      id: string;
      title: string;
      modality: string;
      start_date: string | null;
      teacher_id: string | null;
      class_schedules?: { day_of_week: number; start_time: string; end_time: string }[] | null;
    } | null;
    session: { session_date: string; start_time: string; end_time: string } | null;
  };

  const b = row as unknown as BookingQueryRow;
  if (!b.class || b.class.teacher_id !== typedTok.teacher_id) {
    return { ok: false, reason: 'invalid' };
  }

  const used = Boolean(typedTok.used_at);
  const fallback = b.session ? undefined : pickInitialSchedule(b.class.class_schedules, b.class.start_date);
  const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : undefined);

  const baseBooking: ActionTokenBookingView = {
    bookingId: b.id,
    teacherId: typedTok.teacher_id,
    status: b.status as BookingStatus,
    seats: b.seats,
    priceAmount: Number(b.price_amount),
    currency: b.currency,
    classTitle: b.class.title,
    modality: b.class.modality,
    date: b.session?.session_date ?? b.class.start_date ?? undefined,
    startTime: hhmm(b.session?.start_time ?? fallback?.start_time),
    endTime: hhmm(b.session?.end_time ?? fallback?.end_time),
  };

  // Si el token ya fue consumido, solo devolvemos el estado y datos de la clase sin PII del alumno.
  if (used) {
    return { ok: true, used: true, booking: baseBooking };
  }

  const { data: studentProfile } = await admin
    .from('profiles')
    .select('name, whatsapp, instagram, show_whatsapp')
    .eq('id', b.user_id)
    .single();
  const sp = studentProfile as {
    name?: string | null;
    whatsapp?: string | null;
    instagram?: string | null;
    show_whatsapp?: boolean | null;
  } | null;
  const isClosed = b.status === 'cancelled' || b.status === 'expired';
  const profileWhatsapp = sp?.show_whatsapp === true ? sp.whatsapp?.trim() : undefined;

  return {
    ok: true,
    used: false,
    booking: {
      ...baseBooking,
      studentName: sp?.name?.trim() || 'Alumno',
      studentWhatsapp: isClosed ? undefined : (b.student_whatsapp?.trim() || profileWhatsapp || undefined),
      studentInstagram: b.student_instagram?.trim() || sp?.instagram?.trim() || undefined,
      studentNote: b.student_note?.trim() || undefined,
    },
  };
}

export type ExecuteActionTokenResult =
  | { ok: true; outcome: 'confirmed' | 'released' | 'already_resolved'; currentStatus: BookingStatus; bookingId: string; teacherId: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'db_error' };

/**
 * Consume atómicamente el token y aplica la decisión del profesor (`confirm` o `release`)
 * mediante la RPC transaccional `execute_booking_action_token`.
 * Debe invocarse únicamente desde un POST (Server Action / Route Handler).
 */
export async function executeBookingActionByToken(
  admin: SupabaseClient,
  rawToken: string,
  decision: 'confirm' | 'release',
  now = new Date(),
): Promise<ExecuteActionTokenResult> {
  const clean = rawToken?.trim();
  if (!clean || clean.length < 16) {
    return { ok: false, reason: 'invalid' };
  }

  const tokenHash = hashActionToken(clean);
  const { data, error } = await admin.rpc('execute_booking_action_token', {
    p_token_hash: tokenHash,
    p_decision: decision,
    p_release_reason: decision === 'release' ? TEACHER_RELEASE_REASON : null,
    p_now: now.toISOString(),
  });

  if (error) {
    console.error('[executeBookingActionByToken]', error.message);
    return { ok: false, reason: 'db_error' };
  }

  type RpcRow = {
    outcome: string;
    current_status: string | null;
    booking_id: string | null;
    teacher_id: string | null;
  };

  const row = (Array.isArray(data) ? data[0] : data) as RpcRow | null | undefined;
  if (!row) {
    console.error('[executeBookingActionByToken] Empty RPC response');
    return { ok: false, reason: 'db_error' };
  }

  if (row.outcome === 'expired') {
    return { ok: false, reason: 'expired' };
  }
  if (row.outcome === 'invalid') {
    return { ok: false, reason: 'invalid' };
  }

  if (
    (row.outcome === 'confirmed' || row.outcome === 'released' || row.outcome === 'already_resolved') &&
    row.current_status &&
    row.booking_id &&
    row.teacher_id
  ) {
    return {
      ok: true,
      outcome: row.outcome,
      currentStatus: row.current_status as BookingStatus,
      bookingId: row.booking_id,
      teacherId: row.teacher_id,
    };
  }

  console.error('[executeBookingActionByToken] Unexpected RPC payload', row);
  return { ok: false, reason: 'db_error' };
}
