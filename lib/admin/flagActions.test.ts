import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetUser,
  mockRpc,
  mockFrom,
  mockFetchIsAdmin,
  mockRevalidatePath,
  mockSafeRevalidateTag,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockFetchIsAdmin: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockSafeRevalidateTag: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  })),
}));
vi.mock('@/lib/admin/queries', () => ({ fetchIsAdmin: mockFetchIsAdmin }));
vi.mock('next/cache', () => ({ revalidatePath: mockRevalidatePath }));
vi.mock('@/lib/cache', () => ({ safeRevalidateTag: mockSafeRevalidateTag, revalidateLocalizedPath: vi.fn() }));

import {
  updateFeatureFlagConfig,
  setUserFeatureFlag,
  searchUsersForFlag,
  searchBetaTesters,
  setBetaTester,
  listUsersForBulkFlagAction,
} from './flagActions';

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUser.mockResolvedValue({ data: { user: { id: 'admin-1' } } });
  mockFetchIsAdmin.mockResolvedValue(true);
  mockRpc.mockResolvedValue({ data: [], error: null });
});

describe('lib/admin/flagActions', () => {
  it('bloquea a usuarios no autenticados o no admin antes de llamar al RPC', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(
      updateFeatureFlagConfig({
        key: 'bookings',
        roleModes: { profesor: 'all', academia: 'all', alumno: 'all' },
        adminsAutoEnabled: true,
        betaTestersAutoEnabled: true,
      }),
    ).rejects.toThrow('No autenticado');

    mockFetchIsAdmin.mockResolvedValueOnce(false);
    await expect(
      setUserFeatureFlag({ key: 'bookings', userId: 'u1', enabled: true }),
    ).rejects.toThrow('No autorizado');

    mockFetchIsAdmin.mockResolvedValueOnce(false);
    await expect(
      setBetaTester({ userId: 'u1', enabled: true }),
    ).rejects.toThrow('No autorizado');

    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('updateFeatureFlagConfig llama al RPC con p_role_modes y revalida cachés', async () => {
    const res = await updateFeatureFlagConfig({
      key: 'bookings',
      roleModes: { profesor: 'selected', academia: 'all', alumno: 'none' },
      adminsAutoEnabled: true,
      betaTestersAutoEnabled: false,
    });

    expect(res).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenCalledWith('admin_update_feature_flag', {
      p_flag_key: 'bookings',
      p_role_modes: { profesor: 'selected', academia: 'all', alumno: 'none' },
      p_admins_auto_enabled: true,
      p_beta_testers_auto_enabled: false,
    });
    expect(mockSafeRevalidateTag).toHaveBeenCalledWith('feature_flags', 'max');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/dashboard', 'layout');
  });

  it('setUserFeatureFlag envía nota recortada y revalida cachés', async () => {
    const res = await setUserFeatureFlag({
      key: 'bookings',
      userId: 'u-99',
      enabled: true,
      note: '  Cohorte inicial  ',
    });

    expect(res).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenCalledWith('admin_set_user_feature_flag', {
      p_flag_key: 'bookings',
      p_user_id: 'u-99',
      p_enabled: true,
      p_note: 'Cohorte inicial',
    });
    expect(mockSafeRevalidateTag).toHaveBeenCalledWith('feature_flags', 'max');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/dashboard', 'layout');
  });

  it('searchUsersForFlag mapea isBetaTester y reenvía p_role="creators"', async () => {
    mockRpc.mockResolvedValueOnce({
      data: [
        {
          id: 'u1',
          name: 'Ana',
          email: 'ana@mail.com',
          role: 'profesor',
          photo_url: null,
          is_admin: false,
          is_beta_tester: true,
          override_enabled: null,
          override_note: null,
          override_updated_at: null,
          effective_enabled: true,
          total_count: 25,
        },
      ],
      error: null,
    });

    const res = await searchUsersForFlag({
      key: 'bookings',
      search: 'ana',
      role: 'creators',
      onlyOverrides: false,
      page: 1,
      pageSize: 20,
    });

    expect(mockRpc).toHaveBeenCalledWith('admin_search_users_for_flags', {
      p_flag_key: 'bookings',
      p_search: 'ana',
      p_role: 'creators',
      p_only_overrides: false,
      p_page: 1,
      p_page_size: 20,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.total).toBe(25);
      expect(res.data.totalPages).toBe(2);
      expect(res.data.users[0]).toMatchObject({
        id: 'u1',
        email: 'ana@mail.com',
        isBetaTester: true,
        effectiveEnabled: true,
      });
    }
  });

  it('searchBetaTesters y setBetaTester invocan sus RPCs y revalidan cachés', async () => {
    mockRpc.mockResolvedValueOnce({
      data: [
        {
          id: 'u2',
          name: 'Luis',
          email: 'luis@mail.com',
          role: 'academia',
          photo_url: null,
          is_admin: false,
          is_beta_tester: true,
          beta_note: 'Cohorte Lima',
          granted_at: '2026-11-28T00:00:00Z',
          total_count: 1,
        },
      ],
      error: null,
    });

    const listed = await searchBetaTesters({ search: 'luis', role: 'academia', onlyTesters: true, page: 1 });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.data.users[0]).toMatchObject({
        id: 'u2',
        isBetaTester: true,
        betaNote: 'Cohorte Lima',
      });
    }

    mockRpc.mockResolvedValueOnce({ data: null, error: null });
    const updated = await setBetaTester({ userId: 'u2', enabled: true, note: '  Piloto  ' });
    expect(updated).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenCalledWith('admin_set_beta_tester', {
      p_user_id: 'u2',
      p_enabled: true,
      p_note: 'Piloto',
    });
    expect(mockSafeRevalidateTag).toHaveBeenCalledWith('feature_flags', 'max');
    expect(mockRevalidatePath).toHaveBeenCalledWith('/dashboard', 'layout');
  });

  it('listUsersForBulkFlagAction exige admin y devuelve usuarios con herencia y override para creators', async () => {
    mockFetchIsAdmin.mockResolvedValueOnce(false);
    await expect(
      listUsersForBulkFlagAction({ key: 'bookings', role: 'creators' }),
    ).rejects.toThrow('No autorizado');

    mockFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: 'u1', role: 'profesor', is_admin: false },
                { id: 'u2', role: 'academia', is_admin: true },
              ],
              error: null,
            }),
          }),
        };
      }
      if (table === 'beta_testers') {
        return {
          select: vi.fn().mockResolvedValue({
            data: [{ user_id: 'u1' }],
            error: null,
          }),
        };
      }
      return {
        select: () => ({
          eq: vi.fn().mockResolvedValue({
            data: [{ user_id: 'u2', enabled: false }],
            error: null,
          }),
        }),
      };
    });

    const res = await listUsersForBulkFlagAction({ key: 'bookings', role: 'creators' });
    expect(res).toEqual({
      ok: true,
      data: [
        { id: 'u1', role: 'profesor', isAdmin: false, isBetaTester: true, overrideEnabled: null },
        { id: 'u2', role: 'academia', isAdmin: true, isBetaTester: false, overrideEnabled: false },
      ],
    });
  });
});
