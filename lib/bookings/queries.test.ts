import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  summarizeUpcomingBookings,
  fetchSuperuserUpcomingBookingsSummary,
  type UpcomingBookingCountRow,
} from './queries';

const mockFrom = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: mockFrom,
  })),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('summarizeUpcomingBookings', () => {
  // 2026-11-21 15:00 Lima = 2026-11-21T20:00:00Z
  const now = new Date('2026-11-21T20:00:00Z');

  it('cuenta solo pending_confirmation y confirmed de sesiones/clases vigentes y cuenta filas (no seats)', () => {
    const rows: UpcomingBookingCountRow[] = [
      // Sesión futura confirmada con 4 seats -> suma 1 (no 4)
      {
        class_id: 'c1',
        session_id: 's1',
        status: 'confirmed',
        seats: 4,
        session: { session_date: '2026-11-22', start_time: '19:00:00', end_time: '20:30:00', status: 'open' },
      },
      // Sesión de hoy aún no terminada (termina 18:00 Lima, son 15:00 Lima), pendiente de confirmación con 2 seats -> suma 1
      {
        class_id: 'c1',
        session_id: 's2',
        status: 'pending_confirmation',
        seats: 2,
        session: { session_date: '2026-11-21', start_time: '17:00:00', end_time: '18:00:00', status: 'open' },
      },
      // Clase completa vigente (end_date futura), confirmada con 3 seats -> suma 1
      {
        class_id: 'c2',
        session_id: null,
        status: 'confirmed',
        seats: 3,
        class: {
          start_date: '2026-11-20',
          end_date: '2026-11-25',
          class_schedules: [{ day_of_week: 2, start_time: '19:00:00', end_time: '20:00:00' }],
        },
      },
    ];

    expect(summarizeUpcomingBookings(rows, now)).toEqual({
      total: 3,
      byClassId: { c1: 2, c2: 1 },
    });
  });

  it('excluye estados no activos/finalizados (cancelled, expired, attended, no_show, hold, pending_payment)', () => {
    const rows: UpcomingBookingCountRow[] = [
      { class_id: 'c1', session_id: 's1', status: 'cancelled', session: { session_date: '2026-11-25', start_time: '19:00', end_time: '20:00', status: 'open' } },
      { class_id: 'c1', session_id: 's1', status: 'expired', session: { session_date: '2026-11-25', start_time: '19:00', end_time: '20:00', status: 'open' } },
      { class_id: 'c1', session_id: 's1', status: 'attended', session: { session_date: '2026-11-25', start_time: '19:00', end_time: '20:00', status: 'open' } },
      { class_id: 'c1', session_id: 's1', status: 'no_show', session: { session_date: '2026-11-25', start_time: '19:00', end_time: '20:00', status: 'open' } },
      { class_id: 'c1', session_id: 's1', status: 'hold', session: { session_date: '2026-11-25', start_time: '19:00', end_time: '20:00', status: 'open' } },
      { class_id: 'c1', session_id: 's1', status: 'pending_payment', session: { session_date: '2026-11-25', start_time: '19:00', end_time: '20:00', status: 'open' } },
    ];

    expect(summarizeUpcomingBookings(rows, now)).toEqual({
      total: 0,
      byClassId: {},
    });
  });

  it('excluye sesiones pasadas, sesiones de hoy ya terminadas en Lima, clases completas vencidas y sesiones canceladas', () => {
    const rows: UpcomingBookingCountRow[] = [
      // Día anterior
      {
        class_id: 'c1',
        session_id: 's-past',
        status: 'confirmed',
        session: { session_date: '2026-11-20', start_time: '19:00:00', end_time: '20:00:00', status: 'open' },
      },
      // Mismo día pero ya terminó (terminó 14:30 Lima, son 15:00 Lima)
      {
        class_id: 'c1',
        session_id: 's-ended-today',
        status: 'pending_confirmation',
        session: { session_date: '2026-11-21', start_time: '13:30:00', end_time: '14:30:00', status: 'open' },
      },
      // Sesión futura pero cancelada
      {
        class_id: 'c1',
        session_id: 's-cancelled',
        status: 'confirmed',
        session: { session_date: '2026-11-25', start_time: '19:00:00', end_time: '20:00:00', status: 'cancelled' },
      },
      // Clase completa que ya terminó hoy (end_date hoy, end_time 14:00 Lima)
      {
        class_id: 'c2',
        session_id: null,
        status: 'confirmed',
        class: {
          start_date: '2026-11-21',
          end_date: '2026-11-21',
          class_schedules: [{ day_of_week: 5, start_time: '13:00:00', end_time: '14:00:00' }],
        },
      },
    ];

    expect(summarizeUpcomingBookings(rows, now)).toEqual({
      total: 0,
      byClassId: {},
    });
  });
});

describe('fetchSuperuserUpcomingBookingsSummary', () => {
  it('devuelve ceros sin consultar Supabase si classIds está vacío', async () => {
    const result = await fetchSuperuserUpcomingBookingsSummary([]);
    expect(result).toEqual({ total: 0, byClassId: {} });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('consulta bookings filtrando por class_id y estados activos y resume el resultado', async () => {
    const mockStatusIn = vi.fn().mockResolvedValue({
      data: [
        {
          class_id: 'c1',
          session_id: 's1',
          status: 'confirmed',
          session: { session_date: '2026-12-01', start_time: '19:00:00', end_time: '20:00:00', status: 'open' },
        },
        {
          class_id: 'c1',
          session_id: 's2',
          status: 'pending_confirmation',
          session: { session_date: '2026-12-02', start_time: '19:00:00', end_time: '20:00:00', status: 'open' },
        },
      ],
      error: null,
    });
    const mockClassIn = vi.fn().mockReturnValue({ in: mockStatusIn });
    const mockSelect = vi.fn().mockReturnValue({ in: mockClassIn });
    mockFrom.mockReturnValue({ select: mockSelect });

    const now = new Date('2026-11-21T20:00:00Z');
    const result = await fetchSuperuserUpcomingBookingsSummary(['c1', 'c2'], now);

    expect(mockFrom).toHaveBeenCalledWith('bookings');
    expect(mockClassIn).toHaveBeenCalledWith('class_id', ['c1', 'c2']);
    expect(mockStatusIn).toHaveBeenCalledWith('status', ['pending_confirmation', 'confirmed']);
    expect(result).toEqual({ total: 2, byClassId: { c1: 2 } });
  });

  it('retorna ceros de forma segura si Supabase devuelve error', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mockStatusIn = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'permission denied' },
    });
    const mockClassIn = vi.fn().mockReturnValue({ in: mockStatusIn });
    const mockSelect = vi.fn().mockReturnValue({ in: mockClassIn });
    mockFrom.mockReturnValue({ select: mockSelect });

    const result = await fetchSuperuserUpcomingBookingsSummary(['c1']);
    expect(result).toEqual({ total: 0, byClassId: {} });
    errorSpy.mockRestore();
  });
});
