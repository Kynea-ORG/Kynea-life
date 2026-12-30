import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  summarizeUpcomingBookings,
  fetchSuperuserUpcomingBookingsSummary,
  filterBookableClassIds,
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

describe('filterBookableClassIds', () => {
  it('excluye clases con bookingMode none/ausente y clases de organizador externo', () => {
    expect(
      filterBookableClassIds([
        { id: 'c1', bookingMode: 'class' },
        { id: 'c2', bookingMode: 'session' },
        { id: 'c3', bookingMode: 'none' },
        { id: 'c4' },
        { id: 'c5', bookingMode: 'class', externalOrganizer: { name: 'Externo', infoUrl: '' } },
      ]),
    ).toEqual(['c1', 'c2']);
  });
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

  it('evalúa todos los horarios del día en modo class, incluyendo cruce de medianoche (14:00-16:00 y 22:00-03:00)', () => {
    // 2026-11-21 es sábado (day_of_week = 5)
    const rows: UpcomingBookingCountRow[] = [
      {
        class_id: 'c-multi',
        session_id: null,
        status: 'confirmed',
        class: {
          start_date: '2026-11-21',
          end_date: '2026-11-21',
          class_schedules: [
            { day_of_week: 5, start_time: '14:00:00', end_time: '16:00:00' },
            { day_of_week: 5, start_time: '22:00:00', end_time: '03:00:00' },
          ],
        },
      },
    ];

    // Sábado 17:00 Lima: terminó 14:00-16:00 pero sigue pendiente 22:00-03:00 -> activa
    expect(summarizeUpcomingBookings(rows, new Date('2026-11-21T22:00:00Z'))).toEqual({
      total: 1,
      byClassId: { 'c-multi': 1 },
    });

    // Domingo 01:30 Lima: 22:00-03:00 aún en curso -> activa
    expect(summarizeUpcomingBookings(rows, new Date('2026-11-22T06:30:00Z'))).toEqual({
      total: 1,
      byClassId: { 'c-multi': 1 },
    });

    // Domingo 03:00 Lima: ambos horarios terminaron -> excluida
    expect(summarizeUpcomingBookings(rows, new Date('2026-11-22T08:00:00Z'))).toEqual({
      total: 0,
      byClassId: {},
    });
  });
});

function mockBookingsChain(handler: (chunk: string[], from: number, to: number) => Promise<{ data: unknown; error: { message: string } | null }>) {
  const calls: Array<{ chunk: string[]; from: number; to: number }> = [];
  mockFrom.mockImplementation(() => {
    let currentChunk: string[] = [];
    const chain = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn((col: string, values: string[]) => {
        if (col === 'class_id') currentChunk = values;
        return chain;
      }),
      order: vi.fn().mockReturnThis(),
      range: vi.fn((from: number, to: number) => {
        calls.push({ chunk: currentChunk, from, to });
        return handler(currentChunk, from, to);
      }),
    };
    return chain;
  });
  return calls;
}

describe('fetchSuperuserUpcomingBookingsSummary', () => {
  it('devuelve ceros sin consultar Supabase si classIds está vacío', async () => {
    const result = await fetchSuperuserUpcomingBookingsSummary([]);
    expect(result).toEqual({ total: 0, byClassId: {} });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('consulta bookings filtrando por class_id y estados activos y resume el resultado', async () => {
    const calls = mockBookingsChain(async () => ({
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
    }));

    const now = new Date('2026-11-21T20:00:00Z');
    const result = await fetchSuperuserUpcomingBookingsSummary(['c1', 'c2'], now);

    expect(mockFrom).toHaveBeenCalledWith('bookings');
    expect(calls).toEqual([{ chunk: ['c1', 'c2'], from: 0, to: 999 }]);
    expect(result).toEqual({ total: 2, byClassId: { c1: 2 } });
  });

  it('trocea >100 classIds en chunks de 100 y pagina >1000 filas con .range()', async () => {
    const classIds = Array.from({ length: 250 }, (_, i) => `c-${i}`);
    const calls = mockBookingsChain(async (chunk, from) => {
      if (chunk[0] === 'c-0' && from === 0) {
        return {
          data: Array.from({ length: 1000 }, () => ({
            class_id: 'c-0',
            session_id: 's1',
            status: 'confirmed',
            session: { session_date: '2026-12-10', start_time: '19:00:00', end_time: '20:00:00', status: 'open' },
          })),
          error: null,
        };
      }
      if (chunk[0] === 'c-0' && from === 1000) {
        return {
          data: Array.from({ length: 250 }, () => ({
            class_id: 'c-0',
            session_id: 's2',
            status: 'pending_confirmation',
            session: { session_date: '2026-12-11', start_time: '19:00:00', end_time: '20:00:00', status: 'open' },
          })),
          error: null,
        };
      }
      return {
        data: [
          {
            class_id: chunk[0],
            session_id: 's3',
            status: 'confirmed',
            session: { session_date: '2026-12-12', start_time: '19:00:00', end_time: '20:00:00', status: 'open' },
          },
        ],
        error: null,
      };
    });

    const now = new Date('2026-11-21T20:00:00Z');
    const result = await fetchSuperuserUpcomingBookingsSummary(classIds, now);

    expect(calls.map(c => ({ len: c.chunk.length, from: c.from, to: c.to }))).toEqual([
      { len: 100, from: 0, to: 999 },
      { len: 100, from: 1000, to: 1999 },
      { len: 100, from: 0, to: 999 },
      { len: 50, from: 0, to: 999 },
    ]);
    expect(result).toEqual({
      total: 1252,
      byClassId: { 'c-0': 1250, 'c-100': 1, 'c-200': 1 },
    });
  });

  it('registra error y retorna ceros de forma segura si Supabase devuelve error', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBookingsChain(async () => ({
      data: null,
      error: { message: 'permission denied' },
    }));

    const result = await fetchSuperuserUpcomingBookingsSummary(['c1']);
    expect(result).toEqual({ total: 0, byClassId: {} });
    expect(errorSpy).toHaveBeenCalledWith('[fetchSuperuserUpcomingBookingsSummary]', 'permission denied');
    errorSpy.mockRestore();
  });
});
