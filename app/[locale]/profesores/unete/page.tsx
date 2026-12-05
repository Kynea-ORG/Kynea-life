import type { Metadata } from 'next';
import { Suspense } from 'react';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';
import { fetchHomeStats } from '@/lib/stats/queries';
import { SITE_URL } from '@/lib/constants';
import UneteClient from './UneteClient';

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
    pathname: '/profesores/unete',
    title: t('profesoresUneteTitle'),
    description: t('profesoresUneteDescription'),
    images: [{ url: `${SITE_URL}/BG-Registro-Profesores-2.png` }],
  });
}

export default async function ProfesoresUnetePage({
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
      <UneteClient teacherCount={stats.teachers} />
    </Suspense>
  );
}
