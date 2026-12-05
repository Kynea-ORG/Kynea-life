import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { redirect } from '@/i18n/navigation';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import ConfiguracionClient from './ConfiguracionClient';

export default async function ConfiguracionPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) redirect({ href: '/login', locale });

  const profile = await getCurrentProfile();

  return (
    <ConfiguracionClient
      role={profile?.role ?? 'alumno'}
      showWhatsapp={profile?.show_whatsapp ?? true}
      showSpots={profile?.show_spots ?? true}
    />
  );
}
