import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';
import { fetchHomeStats } from '@/lib/stats/queries';
import { SITE_URL } from '@/lib/constants';
import BeneficiosClient from './BeneficiosClient';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'legal.marketingMeta' });

  return buildLocalizedMetadata({
    locale,
    pathname: '/unete/beneficios',
    title: t('beneficiosTitle'),
    description: t('beneficiosDescription'),
    images: [{ url: `${SITE_URL}/BG-Registro-Profesores-2.png` }],
  });
}

export default async function BeneficiosPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const [stats, allMessages] = await Promise.all([
    fetchHomeStats(),
    getMessages(),
  ]);
  const clientMessages = pickNamespaces(allMessages, ['common', 'header', 'auth']);
  return (
    <NextIntlClientProvider locale={locale} messages={clientMessages}>
      <BeneficiosClient teacherCount={stats.teachers} classCount={stats.classes} cityCount={stats.cities} />
    </NextIntlClientProvider>
  );
}
