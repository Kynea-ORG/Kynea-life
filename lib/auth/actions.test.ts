import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockHeaders,
  mockCheckRateLimit,
  mockAdminRpc,
  mockCreateAdminClient,
  mockResetPasswordForEmail,
} = vi.hoisted(() => ({
  mockHeaders: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockAdminRpc: vi.fn(),
  mockCreateAdminClient: vi.fn(),
  mockResetPasswordForEmail: vi.fn(),
}));

vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('@/lib/cache', () => ({
  safeRevalidateTag: vi.fn(),
  revalidateLocalizedPath: vi.fn(),
}));

vi.mock('@/lib/ratelimit', async () => {
  const actual = await vi.importActual<typeof import('@/lib/ratelimit')>('@/lib/ratelimit');
  return {
    ...actual,
    authRateLimiter: { __mock: 'authRateLimiter' },
    checkRateLimit: mockCheckRateLimit,
  };
});

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: mockCreateAdminClient,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      resetPasswordForEmail: mockResetPasswordForEmail,
    },
  })),
}));

import { requestPasswordReset } from './actions';
import { SITE_URL } from '@/lib/constants';

function makeHeaders(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    get(name: string) {
      return map.get(name.toLowerCase()) ?? null;
    },
  };
}

describe('requestPasswordReset', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHeaders.mockResolvedValue(makeHeaders({ 'x-real-ip': '203.0.113.10', origin: 'https://www.kynea.dance' }));
    mockCheckRateLimit.mockResolvedValue({ success: true, limit: 20, remaining: 19, reset: 0 });
    mockCreateAdminClient.mockReturnValue({ rpc: mockAdminRpc });
    mockAdminRpc.mockResolvedValue({ data: 'email', error: null });
    mockResetPasswordForEmail.mockResolvedValue({ error: null });
  });

  it('returns rate_limit and skips RPC/auth when authRateLimiter blocks the IP', async () => {
    mockCheckRateLimit.mockResolvedValueOnce({ success: false, limit: 20, remaining: 0, reset: 12345 });

    const res = await requestPasswordReset('user@example.com', 'es');

    expect(res).toEqual({ ok: false, error: 'rate_limit' });
    expect(mockCheckRateLimit).toHaveBeenCalledWith(expect.anything(), '203.0.113.10');
    expect(mockCreateAdminClient).not.toHaveBeenCalled();
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('returns invalid_email for malformed input without hitting the RPC', async () => {
    const res = await requestPasswordReset('not-an-email', 'es');

    expect(res).toEqual({ ok: false, error: 'invalid_email' });
    expect(mockCreateAdminClient).not.toHaveBeenCalled();
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('sends reset email via Supabase when provider is email', async () => {
    mockAdminRpc.mockResolvedValueOnce({ data: 'email', error: null });

    const res = await requestPasswordReset('  dancer@example.com  ', 'en');

    expect(res).toEqual({ ok: true });
    expect(mockAdminRpc).toHaveBeenCalledWith('email_signup_provider', { p_email: 'dancer@example.com' });
    expect(mockResetPasswordForEmail).toHaveBeenCalledWith('dancer@example.com', {
      redirectTo: 'https://www.kynea.dance/auth/callback?next=/reset-password&locale=en',
    });
  });

  it('does not send reset email for Google-only accounts and returns generic ok', async () => {
    mockAdminRpc.mockResolvedValueOnce({ data: 'google', error: null });

    const res = await requestPasswordReset('google-user@example.com', 'es');

    expect(res).toEqual({ ok: true });
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('does not send reset email for unknown emails and returns generic ok', async () => {
    mockAdminRpc.mockResolvedValueOnce({ data: 'none', error: null });

    const res = await requestPasswordReset('nobody@example.com', 'es');

    expect(res).toEqual({ ok: true });
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('allows localhost origin in dev and falls back to SITE_URL for untrusted origins', async () => {
    mockHeaders.mockResolvedValueOnce(makeHeaders({ origin: 'http://localhost:3000' }));
    await requestPasswordReset('dancer@example.com', 'es');
    expect(mockResetPasswordForEmail).toHaveBeenLastCalledWith('dancer@example.com', {
      redirectTo: 'http://localhost:3000/auth/callback?next=/reset-password&locale=es',
    });

    mockHeaders.mockResolvedValueOnce(makeHeaders({ origin: 'https://evil.example.com' }));
    await requestPasswordReset('dancer@example.com', 'pt');
    expect(mockResetPasswordForEmail).toHaveBeenLastCalledWith('dancer@example.com', {
      redirectTo: `${SITE_URL}/auth/callback?next=/reset-password&locale=pt`,
    });
  });

  it('returns send_error when RPC or resetPasswordForEmail fails', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    mockAdminRpc.mockResolvedValueOnce({ data: null, error: { message: 'db down' } });
    expect(await requestPasswordReset('dancer@example.com', 'es')).toEqual({ ok: false, error: 'send_error' });

    mockAdminRpc.mockResolvedValueOnce({ data: 'email', error: null });
    mockResetPasswordForEmail.mockResolvedValueOnce({ error: { message: 'smtp error' } });
    expect(await requestPasswordReset('dancer@example.com', 'es')).toEqual({ ok: false, error: 'send_error' });

    errSpy.mockRestore();
  });
});
