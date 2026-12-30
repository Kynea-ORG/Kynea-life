import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { fetchClassBySlugOrId, fetchSimilarActiveClasses } from '@/lib/classes/queries';
import { classUrl, isClassExpired } from '@/lib/classes/helpers';
import { SITE_URL } from '@/lib/constants';
import { truncateForMeta, getProfileUrl, safeJsonLd } from '@/lib/utils';
import { getGlobalFlagStatuses } from '@/lib/flags/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { buildAlternates, buildLocalizedUrl, buildOpenGraph } from '@/lib/i18n/metadata';
import { localizePath } from '@/lib/i18n/paths';
import { translateStyleName } from '@/lib/i18n/catalog';
import ClaseDetailClient from './ClaseDetailClient';

const CLASS_DETAIL_CLIENT_NAMESPACES = [
  'common',
  'header',
  'catalog',
  'classDetail',
  'booking',
] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; categoria: string; tipo: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const [cls, t] = await Promise.all([
    fetchClassBySlugOrId(slug),
    getTranslations({ locale, namespace: 'classDetail' }),
  ]);
  if (!cls || cls.status !== 'published') notFound();

  const styleLabel = translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale);
  const title = t('meta.title', { title: cls.title, style: styleLabel, city: cls.city });
  const description = cls.shortDescription
    ? truncateForMeta(cls.shortDescription)
    : t('meta.fallbackDescription', {
        style: styleLabel,
        city: cls.city,
        teacher: cls.teacher.name,
      });
  const canonicalPath = classUrl(cls);
  const coverUrl = cls.coverImage
    ? cls.coverImage.startsWith('http')
      ? cls.coverImage
      : `${SITE_URL}${cls.coverImage}`
    : undefined;

  return {
    title,
    description,
    alternates: buildAlternates(canonicalPath, locale),
    openGraph: buildOpenGraph({
      locale,
      pathname: canonicalPath,
      title,
      description,
      type: 'website',
      ...(coverUrl ? { images: [{ url: coverUrl }] } : {}),
    }),
  };
}

export default async function ClaseDetailPage({
  params,
}: {
  params: Promise<{ locale: string; categoria: string; tipo: string; slug: string }>;
}) {
  const { locale: rawLocale, categoria, tipo, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const [cls, allMessages, globalFlags] = await Promise.all([
    fetchClassBySlugOrId(slug),
    getMessages(),
    getGlobalFlagStatuses(),
  ]);

  if (!cls || cls.status !== 'published') notFound();

  const isExpired = isClassExpired(cls);
  const similarClasses = isExpired ? await fetchSimilarActiveClasses(cls, 4) : [];

  const bookingsOpenForStudents = globalFlags.bookings.roleModes.alumno === 'all';
  const bookingsDisabled = globalFlags.bookings.status === 'off';

  // La categoría/tipo en la URL debe coincidir con el estilo principal y el
  // tipo reales de la clase — si cambiaron (o el link es viejo), redirige a
  // la URL canónica en vez de servir contenido bajo una ruta desactualizada.
  const canonical = classUrl(cls);
  if (canonical !== `/${categoria}/${tipo}/${slug}`) {
    permanentRedirect(localizePath(canonical, locale));
  }

  const localizedClassUrl = buildLocalizedUrl(canonical, locale);
  const localizedProfileUrl = buildLocalizedUrl(getProfileUrl(cls.teacher), locale);

  const allStyleLabels = [
    ...new Set(
      [
        translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale),
        ...(cls.secondaryStyles ?? []).map(s => translateStyleName(s, locale)),
      ].filter(Boolean),
    ),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Course',
    inLanguage: locale,
    name: cls.title,
    description: cls.shortDescription || cls.fullDescription || undefined,
    ...(allStyleLabels.length > 0 && {
      keywords: allStyleLabels.join(', '),
      about: allStyleLabels.map(name => ({ '@type': 'Thing', name })),
    }),
    provider: cls.externalOrganizer
      ? {
          '@type': 'Organization',
          name: cls.externalOrganizer.name,
          ...(cls.externalOrganizer.infoUrl ? { url: cls.externalOrganizer.infoUrl } : {}),
        }
      : {
          '@type': cls.teacher.type === 'academia' ? 'Organization' : 'Person',
          name: cls.teacher.name,
          url: localizedProfileUrl,
        },
    offers: {
      '@type': 'Offer',
      price: cls.price,
      priceCurrency: cls.currency,
      url: localizedClassUrl,
      ...(isExpired && { availability: 'https://schema.org/Discontinued' }),
    },
  };

  const clientMessages = pickNamespaces(allMessages, CLASS_DETAIL_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider locale={locale} messages={clientMessages}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <ClaseDetailClient
        cls={cls}
        similarClasses={similarClasses}
        bookingsOpenForStudents={bookingsOpenForStudents}
        bookingsDisabled={bookingsDisabled}
      />
    </NextIntlClientProvider>
  );
}
