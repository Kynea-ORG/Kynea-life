import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { redirectByRole, roleMismatchNotice } from './redirectByRole';

// Pure function, no mocks. Mirrors the style of `venueNeedsUpdate` tests in
// lib/classes/helpers.test.ts. Ported from the inline ternary in
// app/auth/callback/route.ts (line 66) so both the OAuth and OTP paths share
// identical comparison semantics.

describe('roleMismatchNotice', () => {
  it('returns null when the incoming role matches the existing profile role', () => {
    expect(roleMismatchNotice('profesor', 'profesor')).toBe(null);
  });

  it('returns "cuenta_existente" when the incoming role differs from the existing profile role', () => {
    expect(roleMismatchNotice('profesor', 'alumno')).toBe('cuenta_existente');
  });

  it('returns null when there is no incoming role', () => {
    expect(roleMismatchNotice(null, 'alumno')).toBe(null);
  });

  it('returns null when there is no existing profile role', () => {
    expect(roleMismatchNotice('profesor', null)).toBe(null);
  });
});

function createMockSupabase(params: {
  userMetadata?: Record<string, unknown>;
  profile: { role: string | null; whatsapp: string | null; is_admin: boolean };
}) {
  const updateUser = vi.fn().mockResolvedValue({ data: {}, error: null });
  const supabase = {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: 'u1', user_metadata: params.userMetadata ?? {} } },
      }),
      updateUser,
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: params.profile }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  return { supabase, updateUser };
}

describe('redirectByRole metadata sync', () => {
  it('does NOT set whatsapp_completed=true for admin without whatsapp, and clears stale flag', async () => {
    const { supabase, updateUser } = createMockSupabase({
      userMetadata: { onboarding_done: false, whatsapp_completed: true },
      profile: { role: 'profesor', whatsapp: null, is_admin: true },
    });
    const onSuccess = vi.fn();
    await redirectByRole(supabase, { onSuccess, onError: vi.fn() });

    expect(updateUser).toHaveBeenCalledWith({
      data: { onboarding_done: true, whatsapp_completed: false },
    });
    expect(onSuccess).toHaveBeenCalledWith('/dashboard', null, 'profesor');
  });

  it('syncs verified whatsapp metadata for admin with whatsapp', async () => {
    const { supabase, updateUser } = createMockSupabase({
      userMetadata: { onboarding_done: false },
      profile: { role: 'profesor', whatsapp: '+51987654321', is_admin: true },
    });
    await redirectByRole(supabase, { onSuccess: vi.fn(), onError: vi.fn() });

    expect(updateUser).toHaveBeenCalledWith({
      data: { onboarding_done: true, whatsapp_completed: true, whatsapp_completed_v: 2 },
    });
  });

  it('syncs verified whatsapp metadata for regular user with whatsapp', async () => {
    const { supabase, updateUser } = createMockSupabase({
      userMetadata: { onboarding_done: true },
      profile: { role: 'alumno', whatsapp: '+51987654321', is_admin: false },
    });
    await redirectByRole(supabase, { onSuccess: vi.fn(), onError: vi.fn() });

    expect(updateUser).toHaveBeenCalledWith({
      data: { whatsapp_completed: true, whatsapp_completed_v: 2 },
    });
  });
});
