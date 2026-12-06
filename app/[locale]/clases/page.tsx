import { Suspense } from 'react';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { fetchPublishedClasses, fetchClassCountries } from '@/lib/classes/queries';
import type { ClassFilters } from '@/lib/classes/types';
import { fetchDanceStyles, fetchClassLevels, fetchLocationOptions } from '@/lib/catalog/queries';
import { fetchAcademiasWithLocation } from '@/lib/profiles/queries';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { buildAlternates } from '@/lib/i18n/metadata';
import { buildStyleTranslationsMap } from '@/lib/i18n/catalog';
import ClasesCatalogSkeleton from '@/components/skeletons/ClasesCatalogSkeleton';
import ClasesContent from './ClasesContent';

const CATALOG_CLIENT_NAMESPACES = ['common', 'header', 'catalog', 'booking'] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'catalog' });
  return {
    title: t('meta.clasesTitle'),
    description: t('meta.clasesDescription'),
    alternates: buildAlternates('/clases', locale),
  };
}

function asArray(v: string | string[] | undefined): string[] {
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}

export default async function ClasesPage({
  params: routeParams,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await routeParams;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const params = await searchParams;

  const filters: ClassFilters = {
    query:      (params.q as string | undefined) || undefined,
    styles:     asArray(params.style),
    levels:     asArray(params.level),
    modalities: asArray(params.modality),
    types:      asArray(params.type),
    days:       asArray(params.day),
    city:       (params.city as string | undefined) || undefined,
    country:    (params.country as string | undefined) || undefined,
    district:   (params.district as string | undefined) || undefined,
    withSpots:  params.spots === '1' || undefined,
    womenTeachers: params.profesoras === '1' || undefined,
  };

  const hasFilters = !!(
    filters.query || filters.styles?.length || filters.levels?.length ||
    filters.modalities?.length || filters.types?.length || filters.days?.length ||
    filters.city || filters.country || filters.district || filters.withSpots || filters.womenTeachers
  );

  let fallbackLocation: { lat: number; lng: number } | null = null;
  try {
    const headersList = await headers();
    const latHeader = headersList.get('x-vercel-ip-latitude');
    const lngHeader = headersList.get('x-vercel-ip-longitude');
    if (latHeader && lngHeader) {
      const lat = parseFloat(latHeader);
      const lng = parseFloat(lngHeader);
      if (!Number.isNaN(lat) && !Number.isNaN(lng)) {
        fallbackLocation = { lat, lng };
      }
    }
  } catch {
    // Ignore fallback header errors if headers are unavailable
  }

  const [classes, danceStyles, levels, academias, countries, locationOptions, allMessages] = await Promise.all([
    fetchPublishedClasses(hasFilters ? filters : undefined),
    fetchDanceStyles(),
    fetchClassLevels(),
    fetchAcademiasWithLocation(),
    fetchClassCountries(),
    fetchLocationOptions(),
    getMessages(),
  ]);

  const catalogMessages = pickNamespaces(allMessages, CATALOG_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider locale={locale} messages={catalogMessages}>
      <Suspense fallback={<ClasesCatalogSkeleton />}>
        <ClasesContent
          initialClasses={classes}
          academias={academias}
          danceStyles={danceStyles.map(s => s.name)}
          styleTranslations={buildStyleTranslationsMap(danceStyles)}
          levels={levels.map(l => l.name)}
          countries={countries}
          locationOptions={locationOptions}
          fallbackLocation={fallbackLocation}
        />
      </Suspense>
    </NextIntlClientProvider>
  );
}
