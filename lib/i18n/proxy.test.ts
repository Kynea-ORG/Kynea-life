import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const getUserMock = vi.fn();
const updateUserMock = vi.fn();
const profileMaybeSingleMock = vi.fn();
const fromMock = vi.fn();
const checkRateLimitMock = vi.fn();
let cookiesToTriggerInGetUser: Array<{ name: string; value: string; options?: Record<string, unknown> }> = [];

vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, opts: { cookies: { setAll: (c: typeof cookiesToTriggerInGetUser) => void } }) => ({
    auth: {
      getUser: async () => {
        if (cookiesToTriggerInGetUser.length > 0) {
          opts.cookies.setAll(cookiesToTriggerInGetUser);
        }
        return getUserMock();
      },
      updateUser: (...args: unknown[]) => updateUserMock(...args),
    },
    from: (...args: unknown[]) => {
      fromMock(...args);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => profileMaybeSingleMock(),
          }),
        }),
      };
    },
  }),
}));

vi.mock('@/lib/ratelimit', async () => {
  const actual = await vi.importActual<typeof import('@/lib/ratelimit')>('@/lib/ratelimit');
  return {
    authRateLimiter: 'auth',
    searchAiRateLimiter: 'search',
    searchAiSessionRateLimiter: 'search-session',
    getClientIpFromHeaders: actual.getClientIpFromHeaders,
    checkRateLimit: (...args: unknown[]) => checkRateLimitMock(...args),
  };
});

import { proxy } from '@/proxy';

describe('proxy.ts + next-intl integration', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    cookiesToTriggerInGetUser = [];
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    delete process.env.COMING_SOON_MODE;
    checkRateLimitMock.mockResolvedValue({ success: true, reset: Date.now() + 60_000 });
    getUserMock.mockResolvedValue({ data: { user: null } });
    updateUserMock.mockResolvedValue({ data: {}, error: null });
    profileMaybeSingleMock.mockResolvedValue({
      data: { whatsapp: '+51999888777', is_admin: false },
      error: null,
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('bypasses next-intl for technical routes like /api, /auth/callback, /blog/rss.xml', async () => {
    for (const url of [
      'https://www.kynea.dance/api/cron/expire',
      'https://www.kynea.dance/auth/callback?code=123',
      'https://www.kynea.dance/blog/rss.xml',
      'https://www.kynea.dance/robots.txt',
      'https://www.kynea.dance/sitemap.xml',
      'https://www.kynea.dance/ads.txt',
    ]) {
      const res = await proxy(new NextRequest(url));
      expect(res.status).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    }
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it('applies rate limiting to localized auth and search routes with localized 429 messages', async () => {
    checkRateLimitMock.mockResolvedValueOnce({ success: false, reset: Date.now() + 30_000 });
    const resAuth = await proxy(new NextRequest('https://www.kynea.dance/en/login'));
    expect(resAuth.status).toBe(429);
    expect(await resAuth.text()).toContain('Too many requests');

    checkRateLimitMock.mockResolvedValueOnce({ success: false, reset: Date.now() + 30_000 });
    const resSearch = await proxy(new NextRequest('https://www.kynea.dance/pt/resultados?q=salsa'));
    expect(resSearch.status).toBe(429);
    expect(await resSearch.text()).toContain('muitas buscas');
  });

  it('preserves locale on COMING_SOON_MODE rewrites (prefix, NEXT_LOCALE cookie, Accept-Language) and keeps /api open', async () => {
    process.env.COMING_SOON_MODE = 'true';

    const apiRes = await proxy(new NextRequest('https://www.kynea.dance/api/cron/expire'));
    expect(apiRes.headers.get('x-middleware-rewrite')).toBeNull();

    const enRes = await proxy(new NextRequest('https://www.kynea.dance/en/clases'));
    expect(enRes.headers.get('x-middleware-rewrite')).toBe('https://www.kynea.dance/en/coming-soon');
    expect(enRes.headers.get('x-middleware-request-x-next-intl-locale')).toBe('en');

    const cookiePtRes = await proxy(
      new NextRequest('https://www.kynea.dance/clases', {
        headers: { cookie: 'NEXT_LOCALE=pt' },
      }),
    );
    expect(cookiePtRes.headers.get('x-middleware-rewrite')).toBe('https://www.kynea.dance/pt/coming-soon');
    expect(cookiePtRes.headers.get('x-middleware-request-x-next-intl-locale')).toBe('pt');

    const headerEnRes = await proxy(
      new NextRequest('https://www.kynea.dance/', {
        headers: { 'accept-language': 'en-US,en;q=0.9' },
      }),
    );
    expect(headerEnRes.headers.get('x-middleware-rewrite')).toBe('https://www.kynea.dance/en/coming-soon');
    expect(headerEnRes.headers.get('x-middleware-request-x-next-intl-locale')).toBe('en');
  });

  it('preserves Supabase Set-Cookie headers alongside next-intl rewrite', async () => {
    cookiesToTriggerInGetUser = [
      { name: 'sb-access-token', value: 'refreshed-jwt', options: { path: '/', httpOnly: true } },
    ];
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u1', user_metadata: { onboarding_done: true } } },
    });

    const req = new NextRequest('https://www.kynea.dance/clases', {
      headers: { 'accept-language': 'es-PE,es;q=0.9' },
    });
    const res = await proxy(req);

    expect(res.headers.get('x-middleware-rewrite')).toBe('https://www.kynea.dance/es/clases');
    expect(res.cookies.get('sb-access-token')?.value).toBe('refreshed-jwt');
  });

  it('redirects unauthenticated users on protected routes preserving locale and intlResponse cookies', async () => {
    const enRes = await proxy(new NextRequest('https://www.kynea.dance/en/dashboard'));
    expect(enRes.status).toBe(307);
    expect(enRes.headers.get('location')).toBe('https://www.kynea.dance/en/login');
    expect(enRes.cookies.get('NEXT_LOCALE')?.value).toBe('en');

    const ptRes = await proxy(new NextRequest('https://www.kynea.dance/pt/convertir-academia'));
    expect(ptRes.status).toBe(307);
    expect(ptRes.headers.get('location')).toBe('https://www.kynea.dance/pt/login');

    const esRes = await proxy(
      new NextRequest('https://www.kynea.dance/dashboard', {
        headers: { 'accept-language': 'es-PE,es;q=0.9' },
      }),
    );
    expect(esRes.status).toBe(307);
    expect(esRes.headers.get('location')).toBe('https://www.kynea.dance/login');
  });

  it('limits /resultados even for GET requests with prefetch headers and rotates nothing when x-forwarded-for is spoofed', async () => {
    const attempts = new Map<string, number>();
    checkRateLimitMock.mockImplementation(async (_limiter: unknown, identifier: string) => {
      const used = (attempts.get(identifier) ?? 0) + 1;
      attempts.set(identifier, used);
      return { success: used <= 2, reset: Date.now() + 30_000 };
    });

    const statuses: number[] = [];
    for (let i = 1; i <= 3; i++) {
      const res = await proxy(
        new NextRequest('https://www.kynea.dance/es/resultados?q=salsa', {
          headers: {
            purpose: 'prefetch',
            'next-router-prefetch': '1',
            'x-forwarded-for': `198.51.100.${i}`,
            'x-real-ip': '203.0.113.10',
          },
        }),
      );
      statuses.push(res.status);
    }

    expect(statuses[0]).not.toBe(429);
    expect(statuses[1]).not.toBe(429);
    expect(statuses[2]).toBe(429);
    // Las tres peticiones comparten el mismo identificador (x-real-ip) aunque
    // x-forwarded-for rote: el contador no se resetea falsificando el header.
    expect(attempts.get('203.0.113.10')).toBe(3);
  });

  it('limits POST auth actions carrying prefetch headers (only GET navigations are exempt)', async () => {
    const attempts = new Map<string, number>();
    checkRateLimitMock.mockImplementation(async (_limiter: unknown, identifier: string) => {
      const used = (attempts.get(identifier) ?? 0) + 1;
      attempts.set(identifier, used);
      return { success: used <= 2, reset: Date.now() + 30_000 };
    });

    const statuses: number[] = [];
    for (let i = 1; i <= 3; i++) {
      const res = await proxy(
        new NextRequest('https://www.kynea.dance/es/login', {
          method: 'POST',
          headers: {
            purpose: 'prefetch',
            'next-router-prefetch': '1',
            'x-forwarded-for': `198.51.100.${i}`,
            'x-real-ip': '203.0.113.11',
          },
        }),
      );
      statuses.push(res.status);
    }

    expect(statuses[0]).not.toBe(429);
    expect(statuses[1]).not.toBe(429);
    expect(statuses[2]).toBe(429);
    expect(attempts.get('203.0.113.11')).toBe(3);

    // Una navegación GET con prefetch (página) sigue exenta.
    attempts.clear();
    checkRateLimitMock.mockClear();
    const prefetchedPage = await proxy(
      new NextRequest('https://www.kynea.dance/es/login', {
        headers: { 'x-middleware-prefetch': '1' },
      }),
    );
    expect(prefetchedPage.status).not.toBe(429);
    expect(checkRateLimitMock).not.toHaveBeenCalled();
  });

  it('enforces onboarding guard with normalized pathWithoutLocale and localized redirect', async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u2', user_metadata: { onboarding_done: false } } },
    });

    const blocked = await proxy(new NextRequest('https://www.kynea.dance/en/clases'));
    expect(blocked.status).toBe(307);
    expect(blocked.headers.get('location')).toBe('https://www.kynea.dance/en/onboarding');

    const allowedHome = await proxy(new NextRequest('https://www.kynea.dance/en'));
    expect(allowedHome.status).toBe(200);
    expect(allowedHome.headers.get('location')).toBeNull();

    const allowedTerms = await proxy(new NextRequest('https://www.kynea.dance/pt/terminos'));
    expect(allowedTerms.status).toBe(200);
    expect(allowedTerms.headers.get('location')).toBeNull();

    const allowedPrivacy = await proxy(new NextRequest('https://www.kynea.dance/pt/privacidad'));
    expect(allowedPrivacy.status).toBe(200);
    expect(allowedPrivacy.headers.get('location')).toBeNull();
  });

  it('redirects existing users with onboarding_done=true but missing whatsapp to /onboarding?complete=whatsapp', async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u3', user_metadata: { onboarding_done: true } } },
    });
    profileMaybeSingleMock.mockResolvedValue({
      data: { whatsapp: null, is_admin: false },
      error: null,
    });

    const blocked = await proxy(new NextRequest('https://www.kynea.dance/en/dashboard'));
    expect(blocked.status).toBe(307);
    expect(blocked.headers.get('location')).toBe(
      'https://www.kynea.dance/en/onboarding?complete=whatsapp&redirect=%2Fdashboard',
    );
    expect(fromMock).toHaveBeenCalledWith('profiles');

    // Public/allowed routes do not loop or query profiles
    fromMock.mockClear();
    for (const allowedUrl of [
      'https://www.kynea.dance/en/onboarding?complete=whatsapp',
      'https://www.kynea.dance/en',
      'https://www.kynea.dance/en/privacidad',
      'https://www.kynea.dance/en/terminos',
      'https://www.kynea.dance/en/completar-registro',
    ]) {
      const res = await proxy(new NextRequest(allowedUrl));
      expect(res.headers.get('location')).toBeNull();
    }
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('skips profiles query when whatsapp_completed is verified at v2 in metadata', async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: 'u4',
          user_metadata: { onboarding_done: true, whatsapp_completed: true, whatsapp_completed_v: 2 },
        },
      },
    });
    const fastRes = await proxy(new NextRequest('https://www.kynea.dance/en/clases'));
    expect(fastRes.headers.get('location')).toBeNull();
    expect(fromMock).not.toHaveBeenCalled();
  });

  it('requires WhatsApp for admin accounts without profiles.whatsapp, including stale whatsapp_completed=true', async () => {
    // Existing admin who previously received stale whatsapp_completed=true without profiles.whatsapp
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u-admin-stale', user_metadata: { onboarding_done: true, whatsapp_completed: true } } },
    });
    profileMaybeSingleMock.mockResolvedValue({
      data: { whatsapp: null, is_admin: true },
      error: null,
    });
    const staleAdminRes = await proxy(new NextRequest('https://www.kynea.dance/en/dashboard/admin'));
    expect(staleAdminRes.status).toBe(307);
    expect(staleAdminRes.headers.get('location')).toBe(
      'https://www.kynea.dance/en/onboarding?complete=whatsapp&redirect=%2Fdashboard%2Fadmin',
    );
    expect(updateUserMock).toHaveBeenCalledWith({
      data: { whatsapp_completed: false },
    });

    // Admin with onboarding_done=false and no WhatsApp: exempt from full onboarding, redirected to complete=whatsapp
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u-admin-2', user_metadata: { onboarding_done: false } } },
    });
    profileMaybeSingleMock.mockResolvedValue({
      data: { whatsapp: null, is_admin: true },
      error: null,
    });

    const adminRes = await proxy(new NextRequest('https://www.kynea.dance/en/dashboard/admin'));
    expect(adminRes.status).toBe(307);
    expect(adminRes.headers.get('location')).toBe(
      'https://www.kynea.dance/en/onboarding?complete=whatsapp&redirect=%2Fdashboard%2Fadmin',
    );
    expect(updateUserMock).toHaveBeenCalledWith({
      data: { onboarding_done: true },
    });
  });

  it('exempts admin accounts with WhatsApp from onboarding_done !== true and syncs verified metadata', async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u-admin-ok', user_metadata: { onboarding_done: false } } },
    });
    profileMaybeSingleMock.mockResolvedValue({
      data: { whatsapp: '+51987654321', is_admin: true },
      error: null,
    });

    const adminRes = await proxy(new NextRequest('https://www.kynea.dance/en/dashboard/admin'));
    expect(adminRes.headers.get('location')).toBeNull();
    expect(updateUserMock).toHaveBeenCalledWith({
      data: { onboarding_done: true, whatsapp_completed: true, whatsapp_completed_v: 2 },
    });
  });

  it('syncs verified whatsapp metadata once for legacy users who already have profiles.whatsapp', async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: 'u-legacy', user_metadata: { onboarding_done: true } } },
    });
    profileMaybeSingleMock.mockResolvedValue({
      data: { whatsapp: '+51987654321', is_admin: false },
      error: null,
    });

    const res = await proxy(new NextRequest('https://www.kynea.dance/en/dashboard'));
    expect(res.headers.get('location')).toBeNull();
    expect(updateUserMock).toHaveBeenCalledWith({
      data: { whatsapp_completed: true, whatsapp_completed_v: 2 },
    });
  });

  it('aplica fail-open rápido en /resultados si checkRateLimit tarda demasiado (Redis caído)', async () => {
    vi.useFakeTimers();
    try {
      checkRateLimitMock.mockImplementationOnce(() => new Promise(() => {}));
      const pending = proxy(new NextRequest('https://www.kynea.dance/resultados?q=zapatillas'));
      await vi.advanceTimersByTimeAsync(400);
      const res = await pending;
      expect(res.status).not.toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
});
