import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('next/server', () => ({ after: vi.fn() }));
vi.mock('@/lib/ai/syncClassEmbedding', () => ({ syncClassEmbedding: vi.fn() }));

// ─── Supabase + Next mocks (solo lo que duplicateClass toca) ────────────────

const h = vi.hoisted(() => ({
  failSchedulesInsert: true,
  deletedClassIds: [] as string[],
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
    from: (table: string) => {
      let op: '' | 'select' | 'insert' | 'delete' = '';
      const filters: Record<string, unknown> = {};
      const builder: Record<string, unknown> = {
        select: () => { if (!op) op = 'select'; return builder; },
        insert: () => { op = 'insert'; return builder; },
        delete: () => { op = 'delete'; return builder; },
        eq: (col: string, val: unknown) => { filters[col] = val; return builder; },
        in: () => builder,
        single: async () => {
          if (table === 'classes' && op === 'select') {
            return {
              data: { id: 'orig-1', title: 'Salsa', teacher_id: 'teacher-1', status: 'published' },
              error: null,
            };
          }
          if (table === 'classes' && op === 'insert') return { data: { id: 'copy-1' }, error: null };
          return { data: null, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
          let result: unknown = { data: null, error: null };
          if (op === 'select' && table === 'class_styles') {
            result = { data: [{ style_id: 1, is_main: true }], error: null };
          }
          if (op === 'select' && table === 'class_schedules') {
            result = { data: [{ day_of_week: 1, start_time: '10:00', end_time: '11:00' }], error: null };
          }
          if (op === 'insert' && table === 'class_schedules' && h.failSchedulesInsert) {
            result = { data: null, error: { code: 'XX000', message: 'boom' } };
          }
          if (op === 'delete' && table === 'classes') {
            h.deletedClassIds.push(String(filters.id));
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
  }),
}));

const { duplicateClass } = await import('./actions');

beforeEach(() => {
  h.failSchedulesInsert = true;
  h.deletedClassIds.length = 0;
});

describe('duplicateClass', () => {
  it('si falla el insert de horarios, borra la copia y devuelve error', async () => {
    const res = await duplicateClass('orig-1');

    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toContain('horarios');
    expect(h.deletedClassIds).toEqual(['copy-1']);
  });

  it('si los inserts de estilos y horarios funcionan, no borra nada', async () => {
    h.failSchedulesInsert = false;

    const res = await duplicateClass('orig-1');

    expect(res).toEqual({ ok: true, classId: 'copy-1' });
    expect(h.deletedClassIds).toEqual([]);
  });
});
