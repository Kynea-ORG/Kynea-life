import type { Metadata } from 'next';
import { Suspense } from 'react';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';
import { fetchHomeStats } from '@/lib/stats/queries';
import AcademiasClient from './AcademiasClient';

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
    pathname: '/academias/unete',
    title: t('academiasUneteTitle'),
    description: t('academiasUneteDescription'),
  });
}

export default async function AcademiasUnetePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const stats = await fetchHomeStats();
  return (
    <Suspense>
      <AcademiasClient teacherCount={stats.teachers} />
    </Suspense>
  );
}
