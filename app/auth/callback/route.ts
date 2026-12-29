import { createClient } from '@/lib/supabase/server';
import { roleMismatchNotice } from '@/lib/auth/redirectByRole';
import { safeRedirectPath, isSameOrigin } from '@/lib/utils';
import { extractLocaleFromPath, isAppLocale, localizePath, stripLocaleFromPath } from '@/lib/i18n/paths';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { NextResponse } from 'next/server';

const VALID_ROLES = new Set(['alumno', 'profesor', 'academia']);

function getCookieValue(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const rawValue = trimmed.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = searchParams.get('next') ?? '';
  const roleParam = searchParams.get('role') ?? '';
  const localeParam = searchParams.get('locale');

  // `next` bypasses role resolution entirely (email confirm / password reset
  // flows, below) — `redirect` is a DIFFERENT param: where to land AFTER the
  // normal role-resolution logic finishes (e.g. the class a user was trying
  // to contact when the login/registro gate sent them here via Google).
  const safePath = safeRedirectPath(next);
  const rawRedirectTarget = safeRedirectPath(searchParams.get('redirect'));
  const safePathLocale = safePath ? extractLocaleFromPath(safePath.split(/[?#]/)[0] || '/') : null;
  const rawRedirectLocale = rawRedirectTarget
    ? extractLocaleFromPath(rawRedirectTarget.split(/[?#]/)[0] || '/')
    : null;
  const cookieLocale = getCookieValue(request, 'NEXT_LOCALE');
  const locale: AppLocale = isAppLocale(localeParam)
    ? localeParam
    : safePathLocale?.hasPrefix
      ? safePathLocale.locale
      : rawRedirectLocale?.hasPrefix
        ? rawRedirectLocale.locale
        : isAppLocale(cookieLocale)
          ? cookieLocale
          : DEFAULT_LOCALE;
  const redirectTarget = rawRedirectTarget ? stripLocaleFromPath(rawRedirectTarget) : null;
  // Only accept known roles — ignore anything else
  const incomingRole = VALID_ROLES.has(roleParam) ? roleParam : null;

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // Email confirmation / password reset flows — go straight to destination
      if (safePath) {
        const targetPath = safePath.startsWith('/reset-password') || extractLocaleFromPath(safePath).pathWithoutLocale.startsWith('/reset-password')
          ? '/reset-password?recovery=1'
          : safePath;
        return NextResponse.redirect(`${origin}${localizePath(targetPath, locale)}`);
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('role, whatsapp, is_admin')
          .eq('id', user.id)
          .single();

        // No role yet → new registration not completed (typical for new Google user)
        if (!profile?.role) {
          if (incomingRole) {
            // Role was pre-selected on /registro — apply it directly and skip /completar-registro
            await supabase
              .from('profiles')
              .update({ role: incomingRole })
              .eq('id', user.id);

            // Sync role (and locale) to user_metadata so proxy.ts and auth emails know them.
            await supabase.auth.updateUser({ data: { role: incomingRole, locale } });

            // Every role goes through /onboarding on first signup — alumno gets
            // a short intro carousel, profesor/academia the full wizard.
            // redirectTarget (e.g. the class the user was trying to contact) rides along.
            const onboardingPath = localizePath('/onboarding', locale);
            const onboardingUrl = redirectTarget
              ? `${origin}${onboardingPath}?new=1&redirect=${encodeURIComponent(redirectTarget)}`
              : `${origin}${onboardingPath}?new=1`;
            return NextResponse.redirect(onboardingUrl);
          }

          // New user came from /login (no role) — must choose role first
          const completarPath = localizePath('/completar-registro', locale);
          const completarUrl = redirectTarget
            ? `${origin}${completarPath}?redirect=${encodeURIComponent(redirectTarget)}`
            : `${origin}${completarPath}`;
          return NextResponse.redirect(completarUrl);
        }

        // Sync metadata for existing users so proxy.ts can skip repeated profiles queries.
        const hasWhatsapp = Boolean(profile.whatsapp && profile.whatsapp.trim());
        const isAdmin = profile.is_admin === true;
        if (
          (hasWhatsapp || isAdmin) &&
          (user.user_metadata?.whatsapp_completed !== true || (isAdmin && user.user_metadata?.onboarding_done !== true))
        ) {
          await supabase.auth.updateUser({
            data: {
              whatsapp_completed: true,
              ...(isAdmin ? { onboarding_done: true } : {}),
            },
          });
        }

        // Existing user with a role — redirect to their area, or back to
        // whatever they were trying to do (e.g. the login gate on a class
        // contact modal) when a redirectTarget is present.
        const dest = localizePath(
          redirectTarget ?? (profile.role === 'alumno' ? '/clases' : '/dashboard'),
          locale,
        );
        // If they came from /registro with a different role, warn them they already have an account
        const notice = roleMismatchNotice(incomingRole, profile.role);
        // `login=1` is a one-shot flag for LoginSuccessListener (mounted in
        // app/layout.tsx) to fire trackLoginSuccess once — this route runs
        // server-side and has no dataLayer access of its own.
        //
        // Defense in depth on top of safeRedirectPath: if the resolved target
        // ever leaves this origin (or turns protocol-relative), land on the
        // default page instead of handing the session to another host.
        const destUrl = new URL(dest, origin);
        const redirectUrl = isSameOrigin(destUrl.toString(), origin)
          ? destUrl
          : new URL(localizePath('/clases', locale), origin);
        redirectUrl.searchParams.set('login', '1');
        if (notice) redirectUrl.searchParams.set('notice', notice);
        return NextResponse.redirect(redirectUrl.toString());
      }
    }
  }
  return NextResponse.redirect(`${origin}${localizePath('/login?error=link_invalido', locale)}`);
}
