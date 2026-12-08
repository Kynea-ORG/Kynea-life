import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { isAppLocale, localizePath } from '@/lib/i18n/paths';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';

type Role = 'alumno' | 'profesor' | 'academia';

async function getSafeLocale(): Promise<AppLocale> {
  try {
    const raw = await getLocale();
    return isAppLocale(raw) ? raw : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * Server-only guard for role-exclusive dashboard routes.
 * proxy.ts only checks "is logged in?" — this checks "is this role allowed here?".
 * Assumes app/dashboard/layout.tsx already redirected unauthenticated users
 * and users with a missing profile row.
 */
export async function requireRole(allowed: Role[]) {
  const locale = await getSafeLocale();
  const user = await getUser();
  if (!user) redirect(localizePath('/login', locale));

  const profile = await getCurrentProfile();

  if (!profile?.role || !allowed.includes(profile.role)) {
    redirect(localizePath(profile?.role === 'alumno' ? '/dashboard/alumno' : '/dashboard', locale));
  }
}
