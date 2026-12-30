import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetUser = vi.fn();
const mockUpdateUser = vi.fn();
const mockProfileUpdate = vi.fn();
const mockProfileEq = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: (...args: unknown[]) => mockGetUser(...args),
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
    from: (table: string) => {
      if (table === 'profiles') {
        return {
          update: (payload: unknown) => {
            mockProfileUpdate(payload);
            return {
              eq: (...args: unknown[]) => mockProfileEq(...args),
            };
          },
        };
      }
      return {};
    },
  }),
}));

vi.mock('@/lib/i18n/actionLocale', () => ({
  getActionLocale: async () => 'es',
}));

vi.mock('@/lib/cache', () => ({
  revalidateLocalizedPath: vi.fn(),
  safeRevalidateTag: vi.fn(),
}));

import { updateProfile } from './actions';

describe('updateProfile server-side WhatsApp validation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockProfileEq.mockResolvedValue({ error: null });
    mockUpdateUser.mockResolvedValue({ data: {}, error: null });
  });

  it('rejects empty or whitespace-only WhatsApp without writing to profiles', async () => {
    await expect(updateProfile({ whatsapp: '' })).rejects.toThrow(/WhatsApp/i);
    await expect(updateProfile({ whatsapp: '   ' })).rejects.toThrow(/WhatsApp/i);
    expect(mockProfileUpdate).not.toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('rejects invalid WhatsApp formats (short, letters, URLs, malformed prefix)', async () => {
    for (const invalid of ['123', 'abc', 'https://wa.me/51999888777', '+51123', '+51abc123456', '+51 987 654 321']) {
      await expect(updateProfile({ whatsapp: invalid })).rejects.toThrow(/WhatsApp|dígitos/i);
    }
    expect(mockProfileUpdate).not.toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('accepts valid international and local WhatsApp numbers and marks whatsapp_completed=true', async () => {
    await updateProfile({ whatsapp: '+51987654321' });
    expect(mockProfileUpdate).toHaveBeenCalledWith({ whatsapp: '+51987654321' });
    expect(mockUpdateUser).toHaveBeenCalledWith({ data: { whatsapp_completed: true, whatsapp_completed_v: 2 } });

    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockProfileEq.mockResolvedValue({ error: null });
    mockUpdateUser.mockResolvedValue({ data: {}, error: null });

    await updateProfile({ whatsapp: '987654321' });
    expect(mockProfileUpdate).toHaveBeenCalledWith({ whatsapp: '987654321' });
    expect(mockUpdateUser).toHaveBeenCalledWith({ data: { whatsapp_completed: true, whatsapp_completed_v: 2 } });
  });

  it('allows partial profile updates when whatsapp is omitted', async () => {
    await updateProfile({ show_whatsapp: false });
    expect(mockProfileUpdate).toHaveBeenCalledWith({ show_whatsapp: false });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});
