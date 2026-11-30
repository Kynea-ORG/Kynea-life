import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { authRateLimiter, searchAiRateLimiter, checkRateLimit } from '@/lib/ratelimit';

function getClientIp(request: NextRequest): string {
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();

  const vercelForwardedFor = request.headers.get('x-vercel-forwarded-for');
  if (vercelForwardedFor) return vercelForwardedFor.split(',')[0].trim();

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) return forwardedFor.split(',')[0].trim();

  return '127.0.0.1';
}

// Next.js 16: middleware.ts is deprecated and renamed to proxy.ts.
// The exported function must be named `proxy`.
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Rate limiting en rutas sensibles de autenticación (ignora prefetching de Next.js)
  const isPrefetch =
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.has('x-middleware-prefetch') ||
    request.headers.has('next-router-prefetch');

  const isAuthRoute =
    path === '/login' ||
    path === '/registro' ||
    path === '/confirmar-email' ||
    path.startsWith('/auth');

  if (isAuthRoute && !isPrefetch) {
    const ip = getClientIp(request);
    const { success, reset } = await checkRateLimit(authRateLimiter, ip);
    if (!success) {
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      return new NextResponse(
        'Demasiadas solicitudes. Por favor espera unos momentos antes de intentar nuevamente.',
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfter),
            'Content-Type': 'text/plain; charset=utf-8',
          },
        }
      );
    }
  }

  // Rate limiting estricto para búsquedas con IA (/resultados)
  const isSearchRoute = path === '/resultados';
  if (isSearchRoute && !isPrefetch) {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      '127.0.0.1';
    const { success, reset } = await checkRateLimit(searchAiRateLimiter, ip);
    if (!success) {
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      return new NextResponse(
        'Has realizado demasiadas búsquedas en poco tiempo. Por favor espera unos momentos antes de intentar nuevamente.',
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfter),
            'Content-Type': 'text/plain; charset=utf-8',
          },
        }
      );
    }
  }

  // Landing "próximamente" gate: only set COMING_SOON_MODE=true in Vercel's
  // Production env scope (kynea.dance). Leaving it unset in dev/preview keeps
  // those environments fully open. Toggle off in Vercel to launch for real.
  if (process.env.COMING_SOON_MODE === 'true') {
    if (path.startsWith('/api/')) {
      return NextResponse.next({ request });
    }
    if (path !== '/coming-soon') {
      return NextResponse.rewrite(new URL('/coming-soon', request.url));
    }
    return NextResponse.next({ request });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // If Supabase env vars are missing (e.g. preview deploys without secrets),
  // skip auth checks entirely so the app still renders public routes.
  if (!url || !key) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // getUser() verifies JWT against Supabase auth server (more secure than getSession)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Protect /dashboard, /onboarding, /completar-registro and /convertir-academia
  // (a profesor-only dashboard action, but a top-level route — see
  // app/convertir-academia — so it doesn't inherit the dashboard sidebar
  // layout) — redirect to /login if not authenticated
  if ((path.startsWith('/dashboard') || path.startsWith('/onboarding') || path.startsWith('/completar-registro') || path.startsWith('/convertir-academia')) && !user) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  // Enforce onboarding: authenticated users who haven't completed it can only access
  // the public home page, auth flows, and the onboarding itself.
  // onboarding_done is stored in user_metadata (set after finishing onboarding or
  // immediately for alumnos who don't need it) — no extra DB query needed.
  if (user && user.user_metadata?.onboarding_done !== true) {
    const ONBOARDING_FREE = [
      '/onboarding', '/auth', '/login', '/registro', '/unete', '/profesores/unete', '/academias',
      '/confirmar-email', '/completar-registro', '/reset-password',
      '/terminos', '/_next',
    ];
    const isAllowed = path === '/' || ONBOARDING_FREE.some(p => path.startsWith(p));
    if (!isAllowed) {
      return NextResponse.redirect(new URL('/onboarding', request.url));
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|ads\\.txt$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
