import { createServerClient } from '@supabase/ssr';
import createIntlMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import {
  extractLocaleFromPath,
  isAppLocale,
  isNonLocalizedPath,
  localizePath,
} from '@/lib/i18n/paths';
import { authRateLimiter, searchAiRateLimiter, checkRateLimit, getClientIpFromHeaders } from '@/lib/ratelimit';

const handleI18nRouting = createIntlMiddleware(routing);

type CookieToSet = {
  name: string;
  value: string;
  options?: Parameters<NextResponse['cookies']['set']>[2];
};

function getClientIp(request: NextRequest): string {
  return getClientIpFromHeaders(request.headers);
}

function resolveActiveLocale(intlResponse: NextResponse, fallbackLocale: AppLocale): AppLocale {
  const headerLocale = intlResponse.headers.get('x-middleware-request-x-next-intl-locale');
  if (isAppLocale(headerLocale)) return headerLocale;

  const location = intlResponse.headers.get('location');
  if (location) {
    try {
      const { locale } = extractLocaleFromPath(new URL(location).pathname);
      return locale;
    } catch {
      // ignore malformed location header
    }
  }

  return fallbackLocale;
}

const RATE_LIMIT_MESSAGES: Record<AppLocale, { auth: string; search: string }> = {
  es: {
    auth: 'Demasiadas solicitudes. Por favor espera unos momentos antes de intentar nuevamente.',
    search: 'Has realizado demasiadas búsquedas en poco tiempo. Por favor espera unos momentos antes de intentar nuevamente.',
  },
  en: {
    auth: 'Too many requests. Please wait a moment before trying again.',
    search: 'You have made too many searches in a short time. Please wait a moment before trying again.',
  },
  pt: {
    auth: 'Muitas solicitações. Por favor, aguarde alguns instantes antes de tentar novamente.',
    search: 'Você fez muitas buscas em pouco tempo. Por favor, aguarde alguns instantes antes de tentar novamente.',
  },
};

function parseAcceptLanguage(header: string | null): AppLocale | null {
  if (!header) return null;
  const candidates = header
    .split(',')
    .map(part => {
      const [rawTag, ...params] = part.trim().split(';');
      const tag = rawTag?.trim().toLowerCase() ?? '';
      let q = 1;
      for (const param of params) {
        const match = /^q=([0-9.]+)$/i.exec(param.trim());
        if (match) {
          const parsed = Number.parseFloat(match[1]);
          if (Number.isFinite(parsed)) q = parsed;
        }
      }
      return { base: tag.split('-')[0], q };
    })
    .filter(c => c.base && c.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const { base } of candidates) {
    if (isAppLocale(base)) return base;
  }
  return null;
}

function detectRequestLocale(
  request: NextRequest,
  pathLocale: AppLocale,
  hasPathPrefix: boolean,
): AppLocale {
  if (hasPathPrefix) return pathLocale;
  const cookieLocale = request.cookies.get('NEXT_LOCALE')?.value;
  if (isAppLocale(cookieLocale)) return cookieLocale;
  return parseAcceptLanguage(request.headers.get('accept-language')) ?? DEFAULT_LOCALE;
}

function copyResponseCookies(from: NextResponse, to: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie);
  }
  return to;
}

function applyCookies(response: NextResponse, cookies: CookieToSet[]): NextResponse {
  for (const { name, value, options } of cookies) {
    response.cookies.set(name, value, options);
  }
  return response;
}

// Next.js 16: middleware.ts is deprecated and renamed to proxy.ts.
// The exported function must be named `proxy`.
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const { locale: pathLocale, hasPrefix: hasPathPrefix, pathWithoutLocale } = extractLocaleFromPath(path);
  const requestLocale = detectRequestLocale(request, pathLocale, hasPathPrefix);

  // Rate limiting en rutas sensibles de autenticación.
  // Solo se eximen prefetch de NAVEGACIONES GET (páginas): los POST (server
  // actions de login/registro) llevan los mismos headers de prefetch y deben
  // contar siempre, o se saltarían el límite.
  const isPrefetch =
    request.method === 'GET' &&
    (request.headers.get('purpose') === 'prefetch' ||
      request.headers.has('x-middleware-prefetch') ||
      request.headers.has('next-router-prefetch'));

  const isAuthRoute =
    pathWithoutLocale === '/login' ||
    pathWithoutLocale === '/registro' ||
    pathWithoutLocale === '/confirmar-email' ||
    pathWithoutLocale.startsWith('/auth');

  if (isAuthRoute && !isPrefetch) {
    const ip = getClientIp(request);
    const { success, reset } = await checkRateLimit(authRateLimiter, ip);
    if (!success) {
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      return new NextResponse(
        RATE_LIMIT_MESSAGES[requestLocale].auth,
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

  // Rate limiting estricto para búsquedas con IA (/resultados).
  // Se aplica siempre —también a GET con headers de prefetch—: cada visita con
  // `q` dispara una llamada a Gemini, así que el prefetch no exime del límite.
  // El identificador usa getClientIp() (x-real-ip antes que x-forwarded-for)
  // para que no se pueda rotar la IP falsificando x-forwarded-for.
  const isSearchRoute = pathWithoutLocale === '/resultados';
  if (isSearchRoute) {
    const ip = getClientIp(request);
    const { success, reset } = await checkRateLimit(searchAiRateLimiter, ip);
    if (!success) {
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
      return new NextResponse(
        RATE_LIMIT_MESSAGES[requestLocale].search,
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

  // Rutas técnicas fuera de app/[locale]/ (API, OAuth callback, RSS, SEO files)
  if (isNonLocalizedPath(path)) {
    return NextResponse.next({ request });
  }

  // Landing "próximamente" gate: only set COMING_SOON_MODE=true in Vercel's
  // Production env scope (kynea.dance). Leaving it unset in dev/preview keeps
  // those environments fully open. Toggle off in Vercel to launch for real.
  if (process.env.COMING_SOON_MODE === 'true') {
    if (pathWithoutLocale !== '/coming-soon') {
      const rewriteHeaders = new Headers(request.headers);
      rewriteHeaders.set('X-NEXT-INTL-LOCALE', requestLocale);
      return NextResponse.rewrite(new URL(`/${requestLocale}/coming-soon`, request.url), {
        request: { headers: rewriteHeaders },
      });
    }
    return handleI18nRouting(request);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // If Supabase env vars are missing (e.g. preview deploys without secrets),
  // skip auth checks entirely so the app still renders public localized routes.
  if (!url || !key) {
    return handleI18nRouting(request);
  }

  const supabaseCookies: CookieToSet[] = [];

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          supabaseCookies.push({ name, value, options });
        });
      },
    },
  });

  // getUser() verifies JWT against Supabase auth server (more secure than getSession).
  // Runs before handleI18nRouting so any refreshed cookies mutated on `request.cookies`
  // are carried into next-intl's forwarded request headers, and then re-applied onto
  // whichever NextResponse (rewrite, next, or redirect) is returned.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const intlResponse = handleI18nRouting(request);
  const activeLocale = resolveActiveLocale(intlResponse, pathLocale);

  // Protect /dashboard, /onboarding, /completar-registro and /convertir-academia
  // (a profesor-only dashboard action, but a top-level route — see
  // app/[locale]/convertir-academia — so it doesn't inherit the dashboard sidebar
  // layout) — redirect to localized /login if not authenticated
  if (
    (pathWithoutLocale.startsWith('/dashboard') ||
      pathWithoutLocale.startsWith('/onboarding') ||
      pathWithoutLocale.startsWith('/completar-registro') ||
      pathWithoutLocale.startsWith('/convertir-academia')) &&
    !user
  ) {
    const redirectRes = NextResponse.redirect(new URL(localizePath('/login', activeLocale), request.url));
    copyResponseCookies(intlResponse, redirectRes);
    return applyCookies(redirectRes, supabaseCookies);
  }

  // Enforce onboarding & required WhatsApp for authenticated users.
  // Public home, auth flows, legal pages, and onboarding itself remain accessible.
  if (user) {
    const ONBOARDING_FREE = [
      '/onboarding', '/auth', '/login', '/registro', '/unete', '/profesores/unete', '/academias',
      '/confirmar-email', '/completar-registro', '/reset-password',
      '/terminos', '/privacidad', '/_next',
    ];
    const isAllowed =
      pathWithoutLocale === '/' ||
      ONBOARDING_FREE.some(p => pathWithoutLocale.startsWith(p));

    if (!isAllowed) {
      const onboardingDone = user.user_metadata?.onboarding_done === true;
      const whatsappCompleted = user.user_metadata?.whatsapp_completed === true;

      // Only query `profiles` when user_metadata has not yet confirmed onboarding + WhatsApp.
      if ((!onboardingDone || !whatsappCompleted) && typeof supabase.from === 'function') {
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('whatsapp, is_admin')
          .eq('id', user.id)
          .maybeSingle();

        const isAdmin = !profileError && profile?.is_admin === true;
        const hasWhatsapp = !profileError && Boolean(profile?.whatsapp && profile.whatsapp.trim());

        // Admins are exempt from both onboarding_done and mandatory WhatsApp gates.
        if (isAdmin) {
          if (typeof supabase.auth.updateUser === 'function') {
            try {
              await supabase.auth.updateUser({
                data: { onboarding_done: true, whatsapp_completed: true },
              });
            } catch {
              // Best-effort metadata sync so subsequent requests skip the DB query.
            }
          }
        } else if (!onboardingDone) {
          const redirectRes = NextResponse.redirect(
            new URL(localizePath('/onboarding', activeLocale), request.url),
          );
          copyResponseCookies(intlResponse, redirectRes);
          return applyCookies(redirectRes, supabaseCookies);
        } else if (!profileError && profile) {
          if (hasWhatsapp) {
            // Existing user who already has profiles.whatsapp but lacks metadata flag:
            // sync user_metadata once so future navigations avoid querying profiles.
            if (typeof supabase.auth.updateUser === 'function') {
              try {
                await supabase.auth.updateUser({ data: { whatsapp_completed: true } });
              } catch {
                // Best-effort metadata sync
              }
            }
          } else {
            const onboardingUrl = new URL(localizePath('/onboarding', activeLocale), request.url);
            onboardingUrl.searchParams.set('complete', 'whatsapp');
            const originalTarget = `${pathWithoutLocale}${request.nextUrl.search}`;
            if (originalTarget && originalTarget !== '/') {
              onboardingUrl.searchParams.set('redirect', originalTarget);
            }
            const redirectRes = NextResponse.redirect(onboardingUrl);
            copyResponseCookies(intlResponse, redirectRes);
            return applyCookies(redirectRes, supabaseCookies);
          }
        }
      } else if (!onboardingDone) {
        const redirectRes = NextResponse.redirect(
          new URL(localizePath('/onboarding', activeLocale), request.url),
        );
        copyResponseCookies(intlResponse, redirectRes);
        return applyCookies(redirectRes, supabaseCookies);
      }
    }
  }

  return applyCookies(intlResponse, supabaseCookies);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icon.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?)$).*)',
  ],
};
