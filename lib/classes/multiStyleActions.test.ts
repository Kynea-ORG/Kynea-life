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
  classUpdateError: null as { message: string } | null,
  rpcError: null as { message: string } | null,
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
    rpc: async (fn: string, params: Record<string, unknown>) => {
      h.ops.push({ table: `rpc:${fn}`, op: 'rpc', payload: params });
      if (h.rpcError) return { data: null, error: h.rpcError };
      return { data: null, error: null };
    },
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
          let result: { data: unknown; error: { message: string } | null } = { data: [], error: null };
          if (table === 'classes' && state.op === 'update' && h.classUpdateError) {
            result = { data: null, error: h.classUpdateError };
          } else if (table === 'dance_styles' && state.op === 'select') {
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
  h.classUpdateError = null;
  h.rpcError = null;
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

  it('updateClassFromForm actualiza classes antes de invocar la RPC transaccional sync_class_styles', async () => {
    h.existingClassStyles = [
      { style_id: 1, is_main: true, dance_styles: { name: 'Salsa', deleted_at: null } },
      { style_id: 2, is_main: false, dance_styles: { name: 'Bachata', deleted_at: null } },
      { style_id: 3, is_main: false, dance_styles: { name: 'Timba', deleted_at: null } },
    ];
    const fd = makeDraftFormData(['Salsa', 'Timba'], 'Timba');
    await expect(updateClassFromForm('cls-edit-1', fd)).rejects.toThrow('NEXT_REDIRECT');

    const classUpdateIdx = h.ops.findIndex(o => o.table === 'classes' && o.op === 'update');
    const rpcIdx = h.ops.findIndex(o => o.table === 'rpc:sync_class_styles');

    expect(classUpdateIdx).toBeGreaterThan(-1);
    expect(rpcIdx).toBeGreaterThan(classUpdateIdx);
    expect(h.ops[rpcIdx]?.payload).toEqual({
      p_class_id: 'cls-edit-1',
      p_style_ids: [1, 3],
      p_main_style_id: 3,
    });
    // No debe haber mutaciones sueltas fuera de la transacción en class_styles.
    const rawStyleMutations = h.ops.filter(o => o.table === 'class_styles' && o.op !== 'select');
    expect(rawStyleMutations).toEqual([]);
  });

  it('updateClassFromForm no toca class_styles si falla el UPDATE de classes', async () => {
    h.existingClassStyles = [
      { style_id: 1, is_main: true, dance_styles: { name: 'Salsa', deleted_at: null } },
    ];
    h.classUpdateError = { message: 'No puedes modificar los cupos disponibles directamente.' };

    const fd = makeDraftFormData(['Bachata'], 'Bachata');
    const res = await updateClassFromForm('cls-edit-1', fd);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION');
      expect(res.error.message).toContain('cupos');
    }
    expect(h.ops.some(o => o.table === 'rpc:sync_class_styles')).toBe(false);
    expect(h.ops.filter(o => o.table === 'class_styles' && o.op !== 'select')).toEqual([]);
  });

  it('updateClassFromForm devuelve error sin mutar class_styles parcialmente si la RPC falla', async () => {
    h.existingClassStyles = [
      { style_id: 1, is_main: true, dance_styles: { name: 'Salsa', deleted_at: null } },
    ];
    h.rpcError = { message: 'La clase debe quedar con exactamente un estilo principal' };

    const fd = makeDraftFormData(['Bachata'], 'Bachata');
    const res = await updateClassFromForm('cls-edit-1', fd);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('VALIDATION');
      expect(res.error.message).toContain('estilo principal');
    }
    expect(h.redirectUrl).toBe('');
    expect(h.ops.filter(o => o.table === 'class_styles' && o.op !== 'select')).toEqual([]);
  });

  it('updateClassFromForm conserva estilos archivados (deleted_at) delegando la limpieza selectiva a la RPC', async () => {
    h.existingClassStyles = [
      { style_id: 1, is_main: true, dance_styles: { name: 'Salsa', deleted_at: null } },
      { style_id: 4, is_main: false, dance_styles: { name: 'Lambada', deleted_at: '2026-01-01T00:00:00Z' } },
    ];
    const fd = makeDraftFormData(['Bachata', 'Lambada'], 'Bachata');
    await expect(updateClassFromForm('cls-edit-1', fd)).rejects.toThrow('NEXT_REDIRECT');

    const rpcCall = h.ops.find(o => o.table === 'rpc:sync_class_styles');
    // Lambada (4, archivado) sigue resolviéndose gracias a preservedNames y llega a la RPC.
    expect(rpcCall?.payload).toEqual({
      p_class_id: 'cls-edit-1',
      p_style_ids: [2, 4],
      p_main_style_id: 2,
    });
    expect(h.ops.filter(o => o.table === 'class_styles' && o.op !== 'select')).toEqual([]);
  });
});
