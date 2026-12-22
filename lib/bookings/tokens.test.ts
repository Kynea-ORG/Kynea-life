import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeTokenExpiry,
  executeBookingActionByToken,
  hashActionToken,
  loadBookingActionByToken,
  TEACHER_RELEASE_REASON,
} from './tokens';

function makeMockAdmin(opts: {
  tokenRow?: Record<string, unknown> | null;
  bookingRow?: Record<string, unknown> | null;
  studentProfile?: Record<string, unknown> | null;
  rpcResponse?: { data: unknown; error: { message: string } | null };
}) {
  const updates: Array<{ table: string; values: Record<string, unknown> }> = [];
  const rpc = vi.fn(async () => opts.rpcResponse ?? { data: null, error: null });
  const admin = {
    rpc,
    from: vi.fn((table: string) => {
      if (table === 'booking_action_tokens') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => (opts.tokenRow ? { data: opts.tokenRow, error: null } : { data: null, error: { message: 'not found' } }),
            }),
          }),
        };
      }
      if (table === 'bookings') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => (opts.bookingRow ? { data: opts.bookingRow, error: null } : { data: null, error: { message: 'not found' } }),
            }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: opts.studentProfile ?? { name: 'Valentina', whatsapp: '+51 999 000 111', instagram: 'vale' }, error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    }),
  } as unknown as SupabaseClient;

  return { admin, rpc, updates };
}

const VALID_TOKEN = 'abcdefghijklmnopqrstuvwxyz123456';
const NOW = new Date('2026-11-20T15:00:00Z');
const BASE_BOOKING = {
  id: 'b1',
  user_id: 'u1',
  status: 'pending_confirmation',
  seats: 2,
  price_amount: 80,
  currency: 'PEN',
  student_note: 'Voy con una amiga',
  student_whatsapp: '+51 987 654 321',
  student_instagram: 'valedance',
  class: { id: 'c1', title: 'Bachata', modality: 'Presencial', start_date: '2026-11-23', teacher_id: 't1', class_schedules: [] },
  session: { session_date: '2026-11-23', start_time: '19:00:00', end_time: '20:00:00' },
};

describe('booking action tokens', () => {
  it('hashea tokens de forma determinista con SHA-256 y calcula expiración mínima de 72h', () => {
    expect(hashActionToken('abc')).toBe(hashActionToken('  abc  '));
    expect(hashActionToken('abc')).toHaveLength(64);

    const exp = computeTokenExpiry({ date: '2026-11-20', startTime: '19:00', now: NOW });
    expect(exp.getTime()).toBeGreaterThanOrEqual(NOW.getTime() + 72 * 3_600_000);
  });

  it('loadBookingActionByToken inspecciona sin mutar DB (protegido contra scanners GET)', async () => {
    const { admin, updates } = makeMockAdmin({
      tokenRow: { booking_id: 'b1', teacher_id: 't1', expires_at: '2026-11-26T00:00:00Z', used_at: null },
      bookingRow: BASE_BOOKING,
    });
    const res = await loadBookingActionByToken(admin, VALID_TOKEN, NOW);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.used).toBe(false);
      expect(res.booking).toMatchObject({
        bookingId: 'b1',
        status: 'pending_confirmation',
        studentName: 'Valentina',
        studentWhatsapp: '+51 987 654 321',
        studentInstagram: 'valedance',
      });
    }
    expect(updates).toHaveLength(0);
  });

  it('detecta tokens vencidos o faltantes en loadBookingActionByToken', async () => {
    const { admin } = makeMockAdmin({
      tokenRow: { booking_id: 'b1', teacher_id: 't1', expires_at: '2026-11-19T00:00:00Z', used_at: null },
      bookingRow: BASE_BOOKING,
    });
    expect(await loadBookingActionByToken(admin, '', NOW)).toEqual({ ok: false, reason: 'missing' });
    expect(await loadBookingActionByToken(admin, VALID_TOKEN, NOW)).toEqual({ ok: false, reason: 'expired' });
  });

  it('executeBookingActionByToken confirma atómicamente vía RPC una reserva pendiente', async () => {
    const { admin, rpc } = makeMockAdmin({
      rpcResponse: {
        data: [{ outcome: 'confirmed', current_status: 'confirmed', booking_id: 'b1', teacher_id: 't1' }],
        error: null,
      },
    });
    const res = await executeBookingActionByToken(admin, VALID_TOKEN, 'confirm', NOW);
    expect(res).toEqual({
      ok: true,
      outcome: 'confirmed',
      currentStatus: 'confirmed',
      bookingId: 'b1',
      teacherId: 't1',
    });
    expect(rpc).toHaveBeenCalledWith('execute_booking_action_token', {
      p_token_hash: hashActionToken(VALID_TOKEN),
      p_decision: 'confirm',
      p_release_reason: null,
      p_now: NOW.toISOString(),
    });
  });

  it('executeBookingActionByToken libera el cupo vía RPC cuando el profesor elige release', async () => {
    const { admin, rpc } = makeMockAdmin({
      rpcResponse: {
        data: [{ outcome: 'released', current_status: 'cancelled', booking_id: 'b1', teacher_id: 't1' }],
        error: null,
      },
    });
    const res = await executeBookingActionByToken(admin, VALID_TOKEN, 'release', NOW);
    expect(res).toEqual({
      ok: true,
      outcome: 'released',
      currentStatus: 'cancelled',
      bookingId: 'b1',
      teacherId: 't1',
    });
    expect(rpc).toHaveBeenCalledWith('execute_booking_action_token', {
      p_token_hash: hashActionToken(VALID_TOKEN),
      p_decision: 'release',
      p_release_reason: TEACHER_RELEASE_REASON,
      p_now: NOW.toISOString(),
    });
  });

  it('es idempotente si la reserva ya salió de pending_confirmation o el token ya fue usado', async () => {
    const { admin } = makeMockAdmin({
      rpcResponse: {
        data: [{ outcome: 'already_resolved', current_status: 'confirmed', booking_id: 'b1', teacher_id: 't1' }],
        error: null,
      },
    });
    const res = await executeBookingActionByToken(admin, VALID_TOKEN, 'confirm', NOW);
    expect(res).toEqual({
      ok: true,
      outcome: 'already_resolved',
      currentStatus: 'confirmed',
      bookingId: 'b1',
      teacherId: 't1',
    });
  });

  it('devuelve reason=expired o reason=invalid según el resultado de la RPC o token corto', async () => {
    const expiredMock = makeMockAdmin({
      rpcResponse: {
        data: [{ outcome: 'expired', current_status: null, booking_id: null, teacher_id: null }],
        error: null,
      },
    });
    expect(await executeBookingActionByToken(expiredMock.admin, VALID_TOKEN, 'confirm', NOW)).toEqual({
      ok: false,
      reason: 'expired',
    });

    const invalidMock = makeMockAdmin({
      rpcResponse: {
        data: [{ outcome: 'invalid', current_status: null, booking_id: null, teacher_id: null }],
        error: null,
      },
    });
    expect(await executeBookingActionByToken(invalidMock.admin, VALID_TOKEN, 'confirm', NOW)).toEqual({
      ok: false,
      reason: 'invalid',
    });

    const shortMock = makeMockAdmin({});
    expect(await executeBookingActionByToken(shortMock.admin, 'short', 'confirm', NOW)).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(shortMock.rpc).not.toHaveBeenCalled();
  });

  it('devuelve reason=db_error (nunca already_resolved) cuando falla la RPC o devuelve vacío', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const rpcErrMock = makeMockAdmin({
        rpcResponse: {
          data: null,
          error: { message: 'BOOKING_UPDATE_FAILED' },
        },
      });
      expect(await executeBookingActionByToken(rpcErrMock.admin, VALID_TOKEN, 'confirm', NOW)).toEqual({
        ok: false,
        reason: 'db_error',
      });

      const emptyMock = makeMockAdmin({
        rpcResponse: { data: [], error: null },
      });
      expect(await executeBookingActionByToken(emptyMock.admin, VALID_TOKEN, 'release', NOW)).toEqual({
        ok: false,
        reason: 'db_error',
      });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('cuando used_at IS NOT NULL, loadBookingActionByToken devuelve solo estado sin PII del alumno', async () => {
    const { admin } = makeMockAdmin({
      tokenRow: { booking_id: 'b1', teacher_id: 't1', expires_at: '2026-11-26T00:00:00Z', used_at: '2026-11-20T14:00:00Z' },
      bookingRow: { ...BASE_BOOKING, status: 'confirmed' },
    });
    const res = await loadBookingActionByToken(admin, VALID_TOKEN, NOW);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.used).toBe(true);
      expect(res.booking).toMatchObject({
        bookingId: 'b1',
        status: 'confirmed',
        classTitle: 'Bachata',
      });
      expect(res.booking.studentName).toBeUndefined();
      expect(res.booking.studentWhatsapp).toBeUndefined();
      expect(res.booking.studentInstagram).toBeUndefined();
      expect(res.booking.studentNote).toBeUndefined();
    }
    expect(admin.from).not.toHaveBeenCalledWith('profiles');
  });

  it('respeta show_whatsapp en el fallback a profiles.whatsapp y oculta studentWhatsapp en cancelled/expired', async () => {
    const privateNoExplicit = makeMockAdmin({
      tokenRow: { booking_id: 'b1', teacher_id: 't1', expires_at: '2026-11-26T00:00:00Z', used_at: null },
      bookingRow: { ...BASE_BOOKING, student_whatsapp: null },
      studentProfile: { name: 'Valentina', whatsapp: '+51 999 000 111', instagram: 'vale', show_whatsapp: false },
    });
    const rPrivate = await loadBookingActionByToken(privateNoExplicit.admin, VALID_TOKEN, NOW);
    expect(rPrivate.ok && rPrivate.booking.studentWhatsapp).toBeUndefined();

    const publicNoExplicit = makeMockAdmin({
      tokenRow: { booking_id: 'b1', teacher_id: 't1', expires_at: '2026-11-26T00:00:00Z', used_at: null },
      bookingRow: { ...BASE_BOOKING, student_whatsapp: null },
      studentProfile: { name: 'Valentina', whatsapp: '+51 999 000 111', instagram: 'vale', show_whatsapp: true },
    });
    const rPublic = await loadBookingActionByToken(publicNoExplicit.admin, VALID_TOKEN, NOW);
    expect(rPublic.ok && rPublic.booking.studentWhatsapp).toBe('+51 999 000 111');

    for (const closedStatus of ['cancelled', 'expired'] as const) {
      const closed = makeMockAdmin({
        tokenRow: { booking_id: 'b1', teacher_id: 't1', expires_at: '2026-11-26T00:00:00Z', used_at: null },
        bookingRow: { ...BASE_BOOKING, status: closedStatus, student_whatsapp: '+51 987 654 321' },
        studentProfile: { name: 'Valentina', whatsapp: '+51 999 000 111', instagram: 'vale', show_whatsapp: true },
      });
      const rClosed = await loadBookingActionByToken(closed.admin, VALID_TOKEN, NOW);
      expect(rClosed.ok && rClosed.booking.studentWhatsapp).toBeUndefined();
    }
  });
});
