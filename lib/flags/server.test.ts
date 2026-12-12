import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetUser,
  mockRpc,
  mockPublicSelect,
  mockRedirect,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockPublicSelect: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  // Evita memoización entre casos de prueba en el mismo tick de Vitest
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock('next/navigation', () => ({ redirect: mockRedirect }));
vi.mock('@/lib/auth/getUser', () => ({ getUser: mockGetUser }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({ rpc: mockRpc })),
}));
vi.mock('@/lib/supabase/public', () => ({
  getPublicClient: () => ({
    from: () => ({ select: mockPublicSelect }),
  }),
}));

import {
  getGlobalFlagStatuses,
  getActiveFlagsForCurrentUser,
  hasFeatureFlag,
  requireFeatureFlag,
  assertFeatureFlag,
  FeatureFlagDisabledError,
  isFeatureFlagDisabledError,
} from './server';

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUser.mockResolvedValue({ id: 'u1' });
  mockPublicSelect.mockResolvedValue({
    data: [
      {
        key: 'bookings',
        name: 'Reservas en Kynea',
        description: 'Desc',
        status: 'beta',
        allowed_roles: ['profesor', 'academia', 'alumno'],
        role_modes: { profesor: 'selected', academia: 'selected', alumno: 'all' },
        admins_auto_enabled: true,
        beta_testers_auto_enabled: true,
        updated_at: '2026-11-29T00:00:00Z',
      },
    ],
    error: null,
  });
  mockRpc.mockResolvedValue({ data: ['bookings'], error: null });
});

describe('lib/flags/server', () => {
  it('getGlobalFlagStatuses mapea role_modes, deriva status/allowedRoles e ignora claves fuera del catálogo', async () => {
    mockPublicSelect.mockResolvedValueOnce({
      data: [
        {
          key: 'bookings',
          name: 'Reservas',
          description: 'D',
          status: 'beta',
          allowed_roles: ['profesor'],
          role_modes: { profesor: 'all', academia: 'none', alumno: 'none' },
          admins_auto_enabled: false,
          beta_testers_auto_enabled: false,
          updated_at: '2026-11-29T00:00:00Z',
        },
        {
          key: 'ghost_flag',
          name: 'X',
          description: null,
          status: 'global',
          allowed_roles: [],
          role_modes: { profesor: 'all', academia: 'all', alumno: 'all' },
          admins_auto_enabled: true,
          updated_at: null,
        },
      ],
      error: null,
    });

    const statuses = await getGlobalFlagStatuses();
    expect(Object.keys(statuses)).toEqual(['bookings']);
    expect(statuses.bookings).toMatchObject({
      key: 'bookings',
      roleModes: { profesor: 'all', academia: 'none', alumno: 'none' },
      status: 'global',
      allowedRoles: ['profesor'],
      adminsAutoEnabled: false,
      betaTestersAutoEnabled: false,
    });
  });

  it('getGlobalFlagStatuses hace fail-closed (off) si falla la consulta', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockPublicSelect.mockResolvedValueOnce({ data: null, error: { message: 'relation missing' } });

    const statuses = await getGlobalFlagStatuses();
    expect(statuses.bookings.status).toBe('off');
    expect(statuses.bookings.roleModes).toEqual({ profesor: 'none', academia: 'none', alumno: 'none' });
    spy.mockRestore();
  });

  it('getActiveFlagsForCurrentUser devuelve [] sin sesión y no llama al RPC', async () => {
    mockGetUser.mockResolvedValueOnce(null);
    expect(await getActiveFlagsForCurrentUser()).toEqual([]);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('getActiveFlagsForCurrentUser evita el RPC si todos los flags están en off (todos los roles none)', async () => {
    mockPublicSelect.mockResolvedValueOnce({
      data: [
        {
          key: 'bookings',
          name: 'R',
          description: null,
          status: 'off',
          allowed_roles: [],
          role_modes: { profesor: 'none', academia: 'none', alumno: 'none' },
          admins_auto_enabled: true,
          updated_at: null,
        },
      ],
      error: null,
    });
    expect(await getActiveFlagsForCurrentUser()).toEqual([]);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('hasFeatureFlag y requireFeatureFlag permiten el paso cuando el flag está activo', async () => {
    expect(await hasFeatureFlag('bookings')).toBe(true);
    await expect(requireFeatureFlag('bookings')).resolves.toBeUndefined();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('requireFeatureFlag redirige cuando el flag no está activo', async () => {
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(requireFeatureFlag('bookings', '/dashboard')).rejects.toThrow('NEXT_REDIRECT:/dashboard');
    expect(mockRedirect).toHaveBeenCalledWith('/dashboard');
  });

  it('assertFeatureFlag lanza FeatureFlagDisabledError cuando el flag no está activo', async () => {
    mockRpc.mockResolvedValueOnce({ data: [], error: null });
    let caught: unknown;
    try {
      await assertFeatureFlag('bookings');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(FeatureFlagDisabledError);
    expect(isFeatureFlagDisabledError(caught)).toBe(true);
  });
});
