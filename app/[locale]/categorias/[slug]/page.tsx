import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { fetchPublishedClasses, fetchClassCountries } from '@/lib/classes/queries';
import type { ClassFilters } from '@/lib/classes/types';
import { fetchDanceStyles, fetchClassLevels, fetchLocationOptions } from '@/lib/catalog/queries';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { buildAlternates, buildOpenGraph } from '@/lib/i18n/metadata';
import { translateStyleName } from '@/lib/i18n/catalog';
import CategoriaDetailContent from './CategoriaDetailContent';

const CATALOG_CLIENT_NAMESPACES = ['common', 'header', 'catalog', 'booking'] as const;

function asArray(v: string | string[] | undefined): string[] {
  if (!v) return [];
  return Array.isArray(v) ? v : [v];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const [danceStyles, t, allMessages] = await Promise.all([
    fetchDanceStyles(),
    getTranslations({ locale, namespace: 'catalog' }),
    getMessages(),
  ]);
  const style = danceStyles.find(s => s.slug === slug);
  if (!style) return { title: t('meta.categoryNotFound') };

  const displayStyle = translateStyleName(allMessages as Record<string, unknown>, style.name, style.slug);
  const title = t('meta.categoryTitle', { style: displayStyle });
  const description = t('meta.categoryDescription', { style: displayStyle });
  const pathname = `/categorias/${slug}`;
  // Categoría sin ninguna clase publicada: contenido vacío, no vale la pena
  // indexarlo — Google ya lo estaba marcando como delgado sin que lo supiéramos.
  const classes = await fetchPublishedClasses({ styles: [style.name] });
  const isEmpty = classes.length === 0;

  return {
    title,
    description,
    alternates: buildAlternates(pathname, locale),
    ...(isEmpty && { robots: { index: false, follow: true } }),
    openGraph: buildOpenGraph({ locale, pathname, title, description, type: 'website' }),
  };
}

export default async function CategoriaDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const sp = await searchParams;

  const danceStyles = await fetchDanceStyles();
  const style = danceStyles.find(s => s.slug === slug);
  if (!style) notFound();

  const filters: ClassFilters = {
    query:      (sp.q as string | undefined) || undefined,
    styles:     [style.name],
    levels:     asArray(sp.level),
    modalities: asArray(sp.modality),
    types:      asArray(sp.type),
    days:       asArray(sp.day),
    city:       (sp.city as string | undefined) || undefined,
    country:    (sp.country as string | undefined) || undefined,
    district:   (sp.district as string | undefined) || undefined,
    withSpots:  sp.spots === '1' || undefined,
    womenTeachers: sp.profesoras === '1' || undefined,
  };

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

  const [classes, levels, countries, locationOptions, allMessages] = await Promise.all([
    fetchPublishedClasses(filters),
    fetchClassLevels(),
    fetchClassCountries(),
    fetchLocationOptions(),
    getMessages(),
  ]);

  const catalogMessages = pickNamespaces(allMessages, CATALOG_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider locale={locale} messages={catalogMessages}>
      <CategoriaDetailContent
        style={style}
        initialClasses={classes}
        levels={levels.map(l => l.name)}
        countries={countries}
        locationOptions={locationOptions}
        fallbackLocation={fallbackLocation}
      />
    </NextIntlClientProvider>
  );
}
