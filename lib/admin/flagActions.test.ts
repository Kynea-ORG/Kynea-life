import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetUser,
  mockRpc,
  mockFrom,
  mockFetchIsAdmin,
  mockRevalidatePath,
  mockSafeRevalidateTag,
  mockDispatchOutbox,
  mockCreateAdminClient,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockFetchIsAdmin: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockSafeRevalidateTag: vi.fn(),
  mockDispatchOutbox: vi.fn(),
  mockCreateAdminClient: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  })),
}));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mockCreateAdminClient }));
vi.mock('@/lib/email/send', () => ({ dispatchOutbox: mockDispatchOutbox }));
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { void fn(); } }));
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
  previewBookingsRevocation,
  revokeBookingsAccess,
  previewRoleBookingsRevocation,
  revokeRoleBookingsAccess,
} from './flagActions';

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUser.mockResolvedValue({ data: { user: { id: 'admin-1' } } });
  mockFetchIsAdmin.mockResolvedValue(true);
  mockRpc.mockResolvedValue({ data: [], error: null });
  mockCreateAdminClient.mockReturnValue({ admin: true });
  mockDispatchOutbox.mockResolvedValue({ sent: 0, failed: 0, skipped: 0 });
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

  it('previewBookingsRevocation y revokeBookingsAccess (una clase / varias clases / academia) ejecutan RPC transaccional y despachan outbox', async () => {
    mockFetchIsAdmin.mockResolvedValueOnce(false);
    await expect(previewBookingsRevocation({ userId: 't1' })).rejects.toThrow('No autorizado');

    // Escenario: profesor con 1 clase y 2 reservas vigentes
    mockRpc.mockResolvedValueOnce({
      data: [{ user_id: 't1', user_role: 'profesor', has_access: true, classes_count: 1, bookings_count: 2 }],
      error: null,
    });
    const previewOne = await previewBookingsRevocation({ userId: 't1' });
    expect(previewOne).toEqual({
      ok: true,
      data: { userId: 't1', userRole: 'profesor', hasAccess: true, classesCount: 1, bookingsCount: 2 },
    });

    // Escenario: academia con varias clases (3 clases, 5 reservas) y baja de beta_tester
    mockRpc.mockResolvedValueOnce({
      data: [
        {
          audit_id: 'aud-1',
          user_id: 'ac-1',
          classes_disabled: 3,
          bookings_cancelled: 5,
          emails_enqueued: 5,
          access_action: 'beta_tester_removed',
          override_enabled: null,
          is_beta_tester: false,
          effective_enabled: false,
        },
      ],
      error: null,
    });

    const revoked = await revokeBookingsAccess({ userId: 'ac-1', removeBetaTester: true });
    expect(mockRpc).toHaveBeenCalledWith('revoke_bookings_access', {
      p_user_id: 'ac-1',
      p_remove_beta_tester: true,
    });
    expect(revoked).toEqual({
      ok: true,
      data: {
        auditId: 'aud-1',
        userId: 'ac-1',
        classesDisabled: 3,
        bookingsCancelled: 5,
        emailsEnqueued: 5,
        accessAction: 'beta_tester_removed',
        overrideEnabled: null,
        isBetaTester: false,
        effectiveEnabled: false,
      },
    });
    expect(mockDispatchOutbox).toHaveBeenCalledWith({ admin: true }, 25);
    expect(mockSafeRevalidateTag).toHaveBeenCalledWith('feature_flags', 'max');
    expect(mockSafeRevalidateTag).toHaveBeenCalledWith('classes', 'max');
  });

  it('revokeBookingsAccess no despacha correos ni revalida si la transacción hace rollback', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'HAS_ACTIVE_BOOKINGS' } });
    const res = await revokeBookingsAccess({ userId: 't1' });
    expect(res).toEqual({ ok: false, error: 'HAS_ACTIVE_BOOKINGS' });
    expect(mockDispatchOutbox).not.toHaveBeenCalled();
    expect(mockSafeRevalidateTag).not.toHaveBeenCalled();
  });

  it('previewRoleBookingsRevocation y revokeRoleBookingsAccess cubren cambio masivo viable y límite excedido', async () => {
    mockRpc.mockResolvedValueOnce({
      data: [
        {
          role: 'academia',
          affected_users: 4,
          classes_count: 9,
          bookings_count: 18,
          bulk_allowed: true,
          max_users: 200,
          max_bookings: 2000,
        },
      ],
      error: null,
    });
    const preview = await previewRoleBookingsRevocation({ role: 'academia' });
    expect(preview).toEqual({
      ok: true,
      data: {
        role: 'academia',
        affectedUsers: 4,
        classesCount: 9,
        bookingsCount: 18,
        bulkAllowed: true,
        maxUsers: 200,
        maxBookings: 2000,
      },
    });

    mockRpc.mockResolvedValueOnce({
      data: [
        {
          role: 'academia',
          users_revoked: 4,
          classes_disabled: 9,
          bookings_cancelled: 18,
          emails_enqueued: 18,
        },
      ],
      error: null,
    });
    const bulkOk = await revokeRoleBookingsAccess({
      role: 'academia',
      setRoleModeNone: true,
      adminsAutoEnabled: true,
      betaTestersAutoEnabled: true,
    });
    expect(mockRpc).toHaveBeenCalledWith('admin_revoke_role_bookings_access', {
      p_role: 'academia',
      p_set_role_mode_none: true,
      p_admins_auto_enabled: true,
      p_beta_testers_auto_enabled: true,
    });
    expect(bulkOk).toEqual({
      ok: true,
      data: {
        role: 'academia',
        usersRevoked: 4,
        classesDisabled: 9,
        bookingsCancelled: 18,
        emailsEnqueued: 18,
      },
    });
    expect(mockDispatchOutbox).toHaveBeenCalledTimes(1);

    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'BULK_REVOKE_LIMIT_EXCEEDED' } });
    const bulkBlocked = await revokeRoleBookingsAccess({ role: 'profesor' });
    expect(bulkBlocked.ok).toBe(false);
    if (!bulkBlocked.ok) {
      expect(bulkBlocked.error).toMatch(/individual/i);
    }
  });
});
