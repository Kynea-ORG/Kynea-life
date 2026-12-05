import { hasLocale } from 'next-intl';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { permanentRedirect } from '@/i18n/navigation';

export default async function UnetePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  permanentRedirect({ href: '/profesores/unete', locale });
}
