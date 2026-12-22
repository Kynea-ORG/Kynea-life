import { redirect } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { localizePath } from '@/lib/i18n/paths';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { fetchMyBookings } from '@/lib/bookings/queries';
import { getTodayLima } from '@/lib/classes/helpers';
import { requireFeatureFlag } from '@/lib/flags/server';
import MisReservasClient from './MisReservasClient';

export default async function MisReservasPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) redirect(localizePath('/login', locale));
  await requireFeatureFlag('bookings', localizePath('/dashboard', locale));
  const [profile, bookings, allMessages] = await Promise.all([
    getCurrentProfile(),
    fetchMyBookings(user.id),
    getMessages(),
  ]);
  const isTeacherOrAcademy = profile?.role === 'profesor' || profile?.role === 'academia';
  const now = new Date();
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={pickNamespaces(allMessages, ['common', 'dashboard', 'booking'])}
    >
      <MisReservasClient
        bookings={bookings}
        today={getTodayLima(now)}
        nowIso={now.toISOString()}
        showReceivedLink={isTeacherOrAcademy}
      />
    </NextIntlClientProvider>
  );
}
