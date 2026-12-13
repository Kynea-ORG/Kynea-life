import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockExchangeCodeForSession,
  mockGetUser,
  mockFrom,
  mockUpdateUser,
} = vi.hoisted(() => ({
  mockExchangeCodeForSession: vi.fn(),
  mockGetUser: vi.fn(),
  mockFrom: vi.fn(),
  mockUpdateUser: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: mockExchangeCodeForSession,
      getUser: mockGetUser,
      updateUser: mockUpdateUser,
    },
    from: mockFrom,
  })),
}));

import { GET } from './route';

describe('GET /auth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExchangeCodeForSession.mockResolvedValue({ error: null });
    mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: { role: 'profesor' }, error: null }),
        }),
      }),
    });
  });

  it('uses NEXT_LOCALE cookie as fallback before defaulting to es', async () => {
    const req = new Request('https://www.kynea.dance/auth/callback?code=abc', {
      headers: { cookie: 'foo=1; NEXT_LOCALE=pt' },
    });
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://www.kynea.dance/pt/dashboard?login=1');
  });

  it('preserves #hash fragment after ?login=1 when redirecting', async () => {
    const req = new Request(
      'https://www.kynea.dance/auth/callback?code=abc&locale=en&redirect=%2Fen%2Fclases%2Fsalsa%3Fview%3D1%23horarios',
    );
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(
      'https://www.kynea.dance/en/clases/salsa?view=1&login=1#horarios',
    );
  });

  it('preserves #hash when redirect has no existing query string', async () => {
    const req = new Request(
      'https://www.kynea.dance/auth/callback?code=abc&redirect=%2Fclases%23mapa',
      { headers: { cookie: 'NEXT_LOCALE=en' } },
    );
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://www.kynea.dance/en/clases?login=1#mapa');
  });

  it('ignores a backslash redirect target and stays on the same origin', async () => {
    const req = new Request(
      'https://www.kynea.dance/auth/callback?code=abc&redirect=%2F%5Cevil.com',
      { headers: { cookie: 'NEXT_LOCALE=es' } },
    );
    const res = await GET(req);
    const location = res.headers.get('location') ?? '';
    expect(res.status).toBe(307);
    expect(new URL(location).origin).toBe('https://www.kynea.dance');
    expect(location).not.toContain('evil.com');
    expect(location).toBe('https://www.kynea.dance/dashboard?login=1');
  });

  it('ignores a locale-prefixed protocol-relative redirect and stays on the same origin', async () => {
    const req = new Request(
      'https://www.kynea.dance/auth/callback?code=abc&redirect=%2Fes%2F%2Fevil.com',
      { headers: { cookie: 'NEXT_LOCALE=es' } },
    );
    const res = await GET(req);
    const location = res.headers.get('location') ?? '';
    expect(res.status).toBe(307);
    expect(new URL(location).origin).toBe('https://www.kynea.dance');
    expect(location).not.toContain('evil.com');
  });
});
