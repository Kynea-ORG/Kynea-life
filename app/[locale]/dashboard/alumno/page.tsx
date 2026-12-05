import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { redirect } from '@/i18n/navigation';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { fetchSavedClasses } from '@/lib/classes/queries';
import AlumnoClient from './AlumnoClient';

export default async function AlumnoDashboardPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) return redirect({ href: '/login', locale });

  const profile = await getCurrentProfile();

  if (profile?.role !== 'alumno') return redirect({ href: '/dashboard', locale });

  const savedClasses = await fetchSavedClasses(user.id);

  return (
    <AlumnoClient
      savedClasses={savedClasses}
      userName={profile?.name ?? ''}
    />
  );
}
