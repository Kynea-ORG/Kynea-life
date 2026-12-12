import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── Supabase + Next mocks (only what updateClass touches) ───────────────────

const h = vi.hoisted(() => ({
  // `null` = la clase no existe para este usuario.
  row: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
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
      const state: { kind: 'select' | 'update'; payload?: Record<string, unknown> } = { kind: 'select' };
      const builder: Record<string, unknown> = {
        select: () => { state.kind = 'select'; return builder; },
        update: (payload: Record<string, unknown>) => { state.kind = 'update'; state.payload = payload; return builder; },
        eq: () => builder,
        single: async () => ({ data: h.row, error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
          if (state.kind === 'update' && state.payload) h.updates.push(state.payload);
          return Promise.resolve({ data: null, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  }),
}));

const { updateClass } = await import('./actions');

beforeEach(() => {
  h.row = null;
  h.updates.length = 0;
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
});
