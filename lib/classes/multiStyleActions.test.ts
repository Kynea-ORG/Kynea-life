import { describe, it, expect, vi, beforeEach } from 'vitest';

type DbOp = { table: string; op: string; payload?: unknown; filters?: Record<string, unknown> };

const h = vi.hoisted(() => ({
  ops: [] as DbOp[],
  danceStylesCatalog: [
    { id: 1, name: 'Salsa', deleted_at: null },
    { id: 2, name: 'Bachata', deleted_at: null },
    { id: 3, name: 'Timba', deleted_at: null },
    { id: 4, name: 'Lambada', deleted_at: '2026-01-01T00:00:00Z' },
  ] as Array<{ id: number; name: string; deleted_at: string | null }>,
  existingClassStyles: [] as Array<{
    style_id: number;
    is_main: boolean;
    dance_styles: { name: string; deleted_at: string | null };
  }>,
  redirectUrl: '' as string,
}));

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    h.redirectUrl = url;
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/lib/i18n/actionLocale', () => ({ getActionLocale: async () => 'es' }));
vi.mock('@/lib/cache', () => ({
  revalidateLocalizedPath: vi.fn(),
  safeRevalidateTag: vi.fn(),
  safeCache: (fn: unknown) => fn,
}));
vi.mock('@/lib/auth/assertRole', () => ({ assertRole: async () => {} }));
vi.mock('@/lib/auth/superuser', () => ({ isSuperuserModeActive: async () => false }));
vi.mock('@/lib/flags/server', () => ({ hasFeatureFlag: async () => false }));
vi.mock('@/lib/ratelimit', () => ({
  classCreationRateLimiter: {},
  checkRateLimit: async () => ({ success: true }),
}));
vi.mock('./publishGuard', () => ({ assertPublishAllowed: async () => {} }));
vi.mock('./classAccess', () => ({
  syncClassAccess: async () => {},
  fetchClassAccessLink: async () => null,
  copyClassAccess: async () => {},
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'teacher-1' } } }) },
    from: (table: string) => {
      const state: {
        op: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
        payload?: unknown;
        filters: Record<string, unknown>;
      } = { op: 'select', filters: {} };

      const builder: Record<string, unknown> = {
        select: () => builder,
        insert: (payload: unknown) => {
          state.op = 'insert';
          state.payload = payload;
          return builder;
        },
        upsert: (payload: unknown) => {
          state.op = 'upsert';
          state.payload = payload;
          return builder;
        },
        update: (payload: unknown) => {
          state.op = 'update';
          state.payload = payload;
          return builder;
        },
        delete: () => {
          state.op = 'delete';
          return builder;
        },
        eq: (col: string, val: unknown) => {
          state.filters[col] = val;
          return builder;
        },
        in: (col: string, val: unknown) => {
          state.filters[col] = val;
          return builder;
        },
        is: (col: string, val: unknown) => {
          state.filters[col] = val;
          return builder;
        },
        single: async () => {
          h.ops.push({ table, op: state.op, payload: state.payload, filters: { ...state.filters } });
          if (table === 'class_levels') return { data: { id: 1 }, error: null };
          if (table === 'classes' && state.op === 'insert') return { data: { id: 'new-cls-1' }, error: null };
          if (table === 'classes' && state.op === 'select') {
            return {
              data: {
                id: 'cls-edit-1',
                teacher_id: 'teacher-1',
                status: 'draft',
                type: 'taller',
                title: 'Clase existente',
                slug: 'clase-existente',
                recurrence: 'mensual',
                price_type: 'Gratis',
                price: 0,
                modality: 'Online',
                booking_mode: 'none',
                venue_id: null,
                venue: null,
                class_styles: h.existingClassStyles,
                class_schedules: [],
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (v: unknown) => unknown, reject: (r: unknown) => unknown) => {
          h.ops.push({ table, op: state.op, payload: state.payload, filters: { ...state.filters } });
          let result: { data: unknown; error: null } = { data: [], error: null };
          if (table === 'dance_styles' && state.op === 'select') {
            const names = (state.filters.name as string[] | undefined) ?? [];
            result = {
              data: h.danceStylesCatalog.filter(s => names.includes(s.name)),
              error: null,
            };
          } else if (table === 'class_styles' && state.op === 'select') {
            result = { data: h.existingClassStyles, error: null };
          }
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
  }),
}));

const { createClass, updateClassFromForm } = await import('./actions');

function makeDraftFormData(styles: string[], mainStyle: string): FormData {
  const fd = new FormData();
  fd.set('status', 'draft');
  fd.set('type', 'taller');
  fd.set('title', 'Fusión Latina');
  for (const s of styles) fd.append('styles', s);
  fd.set('mainStyle', mainStyle);
  fd.set('style', mainStyle);
  fd.set('level', 'Básico');
  fd.set('modality', 'Online');
  fd.set('recurrence', 'mensual');
  fd.set('priceType', 'Gratis');
  fd.set('price', '0');
  fd.set('timeSlots', JSON.stringify([]));
  return fd;
}

beforeEach(() => {
  h.ops.length = 0;
  h.existingClassStyles = [];
  h.redirectUrl = '';
});

describe('createClass & updateClassFromForm — multiselect de estilos', () => {
  it('createClass con 3 estilos inserta todas las filas marcando is_main solo en el elegido', async () => {
    const fd = makeDraftFormData(['Salsa', 'Bachata', 'Timba'], 'Bachata');
    await expect(createClass(fd)).rejects.toThrow('NEXT_REDIRECT');

    const styleUpsert = h.ops.find(o => o.table === 'class_styles' && o.op === 'upsert');
    expect(styleUpsert?.payload).toEqual([
      { class_id: 'new-cls-1', style_id: 1, is_main: false },
      { class_id: 'new-cls-1', style_id: 2, is_main: true },
      { class_id: 'new-cls-1', style_id: 3, is_main: false },
    ]);
  });

  it('updateClassFromForm quita un estilo deseleccionado y cambia el principal bajando is_main antes del upsert', async () => {
    h.existingClassStyles = [
      { style_id: 1, is_main: true, dance_styles: { name: 'Salsa', deleted_at: null } },
      { style_id: 2, is_main: false, dance_styles: { name: 'Bachata', deleted_at: null } },
      { style_id: 3, is_main: false, dance_styles: { name: 'Timba', deleted_at: null } },
    ];
    const fd = makeDraftFormData(['Salsa', 'Timba'], 'Timba');
    await expect(updateClassFromForm('cls-edit-1', fd)).rejects.toThrow('NEXT_REDIRECT');

    const styleOps = h.ops.filter(o => o.table === 'class_styles' && o.op !== 'select');
    // 1) Bajar is_main del principal anterior (Salsa = 1)
    expect(styleOps[0]).toMatchObject({
      op: 'update',
      payload: { is_main: false },
      filters: { class_id: 'cls-edit-1', style_id: 1 },
    });
    // 2) Upsert de los seleccionados con Timba (3) como principal
    expect(styleOps[1]).toMatchObject({
      op: 'upsert',
      payload: [
        { class_id: 'cls-edit-1', style_id: 1, is_main: false },
        { class_id: 'cls-edit-1', style_id: 3, is_main: true },
      ],
    });
    // 3) Borrar solo el deseleccionado (Bachata = 2)
    expect(styleOps[2]).toMatchObject({
      op: 'delete',
      filters: { class_id: 'cls-edit-1', style_id: [2] },
    });
  });

  it('updateClassFromForm conserva estilos archivados (deleted_at) al editar otros estilos activos', async () => {
    h.existingClassStyles = [
      { style_id: 1, is_main: true, dance_styles: { name: 'Salsa', deleted_at: null } },
      { style_id: 4, is_main: false, dance_styles: { name: 'Lambada', deleted_at: '2026-01-01T00:00:00Z' } },
    ];
    const fd = makeDraftFormData(['Bachata'], 'Bachata');
    await expect(updateClassFromForm('cls-edit-1', fd)).rejects.toThrow('NEXT_REDIRECT');

    const styleDelete = h.ops.find(o => o.table === 'class_styles' && o.op === 'delete');
    // Se borra Salsa (1), pero Lambada (4, archivado) NO se borra.
    expect(styleDelete?.filters?.style_id).toEqual([1]);
  });
});
