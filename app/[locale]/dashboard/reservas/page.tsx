import { redirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { localizePath } from '@/lib/i18n/paths';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { requireFeatureFlag } from '@/lib/flags/server';
import { fetchTeacherBookings } from '@/lib/bookings/queries';
import { getTodayLima } from '@/lib/classes/helpers';
import ReservasClient from './ReservasClient';

export default async function ReservasPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) redirect(localizePath('/login', locale));

  const [profile, isSuperuser] = await Promise.all([
    getCurrentProfile(),
    isSuperuserModeActive(),
  ]);

  if (!isSuperuser && (!profile?.role || !['profesor', 'academia'].includes(profile.role))) {
    redirect(localizePath('/dashboard/mis-reservas', locale));
  }

  await requireFeatureFlag('bookings', localizePath('/dashboard', locale));

  const bookings = await fetchTeacherBookings({ includeAll: isSuperuser });
  const now = new Date();
  return (
    <ReservasClient
      bookings={bookings}
      today={getTodayLima(now)}
      nowIso={now.toISOString()}
      isSuperuser={isSuperuser}
    />
  );
}
