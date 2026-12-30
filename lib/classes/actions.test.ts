import { after } from 'next/server';
import { syncClassEmbedding } from '@/lib/ai/syncClassEmbedding';
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/ai/syncClassEmbedding', () => ({ syncClassEmbedding: vi.fn() }));

// ─── Supabase + Next mocks (only what updateClass touches) ───────────────────

const h = vi.hoisted(() => ({
  // `null` = la clase no existe para este usuario.
  row: null as Record<string, unknown> | null,
  bookingRows: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  deletes: 0,
  updateResult: { data: [{ id: 'class-1' }], error: null } as { data: unknown; error: { code?: string; message: string } | null },
  deleteResult: { data: [{ id: 'class-1' }], error: null } as { data: unknown; error: { code?: string; message: string } | null },
}));

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/i18n/actionLocale', () => ({ getActionLocale: async () => 'es' }));
vi.mock('@/lib/cache', () => ({
  revalidateLocalizedPath: vi.fn(),
  safeRevalidateTag: vi.fn(),
  safeCache: (fn: unknown) => fn,
}));
vi.mock('@/lib/auth/assertRole', () => ({ assertRole: async () => {} }));
vi.mock('@/lib/auth/superuser', () => ({ isSuperuserModeActive: async () => false }));
vi.mock('@/lib/ratelimit', () => ({
  classCreationRateLimiter: {},
  checkRateLimit: async () => ({ success: true }),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'teacher-1' } } }) },
    from: () => {
      const state: {
        kind: 'select' | 'update' | 'delete';
        payload?: Record<string, unknown>;
      } = { kind: 'select' };
      const builder: Record<string, unknown> = {
        select: () => builder,
        update: (payload: Record<string, unknown>) => { state.kind = 'update'; state.payload = payload; return builder; },
        delete: () => { state.kind = 'delete'; return builder; },
        eq: () => builder,
        single: async () => ({ data: h.row, error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
          let result: { data: unknown; error: unknown };
          if (state.kind === 'update' && state.payload) {
            h.updates.push(state.payload);
            result = h.updateResult;
          } else if (state.kind === 'delete') {
            h.deletes += 1;
            result = h.deleteResult;
          } else {
            // loadBookingStats() lee `bookings` con un select que termina en `.eq()`.
            result = { data: h.bookingRows, error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
  }),
}));

const { updateClass, deleteClass } = await import('./actions');

beforeEach(() => {
  h.row = null;
  h.bookingRows = [];
  h.updates.length = 0;
  h.deletes = 0;
  h.updateResult = { data: [{ id: 'class-1' }], error: null };
  h.deleteResult = { data: [{ id: 'class-1' }], error: null };
});

describe('updateClass', () => {
  it('no publica una clase que no cumple validateForPublish aunque el request lo pida', async () => {
    h.row = {
      id: 'class-1',
      teacher_id: 'teacher-1',
      status: 'draft',
      title: '',                       // falta el título → validateForPublish falla
      type: 'taller',
      slug: null,
      class_styles: [],
      class_schedules: [],
      level: null,
      venue: null,
      recurrence: 'mensual',
      start_date: null,
      end_date: null,
      price_type: 'Gratis',
      price: 0,
      offer_price: null,
      modality: 'Presencial',
      access_link: null,
      cover_image: null,
      contact_mode: 'whatsapp',
      created_by_superuser: false,
      external_organizer_name: null,
    };

    const res = await updateClass('class-1', { status: 'published' });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION');
      expect(res.error.errors?.some(e => e.field === 'title')).toBe(true);
    }
    expect(h.updates).toHaveLength(0);
  });

  it('filtra columnas internas antes del UPDATE', async () => {
    const res = await updateClass('class-1', {
      status: 'draft',
      title: 'Salsa Básico',
      created_by_superuser: true,
      views_count: 9999,
      series_id: 'serie-1',
    } as never);

    expect(res.ok).toBe(true);
    expect(h.updates).toHaveLength(1);
    expect(h.updates[0]).toEqual({ status: 'draft', title: 'Salsa Básico' });
  });

  it('devuelve VALIDATION y no escribe con un status desconocido', async () => {
    const res = await updateClass('class-1', { status: 'finished' } as never);

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('VALIDATION');
    expect(h.updates).toHaveLength(0);
  });

  it('no muestra éxito al ocultar si el UPDATE no afectó ninguna fila', async () => {
    // RLS/id inexistente: PostgREST no da error pero actualiza 0 filas.
    h.updateResult = { data: [], error: null };

    const res = await updateClass('class-1', { status: 'archived' });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION');
      expect(res.error.message).toContain('No encontramos esta clase');
    }
    expect(h.updates).toEqual([{ status: 'archived' }]);
  });
});

describe('deleteClass', () => {
  it('bloquea el borrado con historial de reservas y no llama al DELETE', async () => {
    h.bookingRows = [
      { status: 'cancelled', seats: 1, session_id: null, effective_date: '2026-11-01' },
    ];

    const res = await deleteClass('class-1');

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('HAS_BOOKINGS_HISTORY');
      expect(res.message).toContain('Archívala para que deje de mostrarse');
    }
    expect(h.deletes).toBe(0);
  });

  it('traduce la FK 23503 a un error explícito de reservas', async () => {
    // El pre-chequeo no ve reservas (p. ej. RLS), pero la FK RESTRICT sí las bloquea.
    h.deleteResult = {
      data: null,
      error: { code: '23503', message: 'update or delete on table "classes" violates foreign key constraint "bookings_class_id_fkey"' },
    };

    const res = await deleteClass('class-1');

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('HAS_BOOKINGS_HISTORY');
      expect(res.message).toContain('Archívala para que deje de mostrarse');
    }
  });

  it('devuelve CLASS_NOT_FOUND si el DELETE no borró ninguna fila', async () => {
    h.deleteResult = { data: [], error: null };

    const res = await deleteClass('class-1');

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('CLASS_NOT_FOUND');
  });

  it('devuelve DELETE_FAILED en vez de lanzar ante un error inesperado', async () => {
    h.deleteResult = { data: null, error: { code: '42P01', message: 'relation does not exist' } };

    const res = await deleteClass('class-1');

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('DELETE_FAILED');
  });
});

it('programa la actualización semántica sólo después de un cambio guardado en clases publicadas', async () => {
  vi.mocked(after).mockClear();
  h.updateResult = { data: [], error: null };
  await updateClass('class-1', { title: 'Rodilleras' });
  expect(after).not.toHaveBeenCalled();
  h.updateResult = { data: [{ id: 'class-1', status: 'draft' }], error: null };
  await updateClass('class-1', { status: 'draft' });
  expect(after).not.toHaveBeenCalled();
  h.updateResult = { data: [{ id: 'class-1', status: 'published' }], error: null };
  await updateClass('class-1', { title: 'Rodilleras' });
  expect(after).toHaveBeenCalledOnce();
  const job = vi.mocked(after).mock.calls[0][0];
  expect(syncClassEmbedding).not.toHaveBeenCalled();
  if (typeof job === 'function') await job();
  expect(syncClassEmbedding).toHaveBeenCalledWith('class-1');
});
