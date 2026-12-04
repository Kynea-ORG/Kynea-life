import type { Metadata } from 'next';
import { DEFAULT_LOCALE, LOCALES, type AppLocale } from '@/i18n/routing';
import { SITE_URL } from '@/lib/constants';
import { localizePath } from './paths';

export const OG_LOCALE_MAP: Record<AppLocale, string> = {
  es: 'es_PE',
  en: 'en_US',
  pt: 'pt_BR',
};

export const DEFAULT_OG_IMAGE = `${SITE_URL}/img-portada-kynea.png`;

/**
 * Devuelve la URL absoluta canónica para una ruta y locale dado.
 * Con `localePrefix: 'as-needed'`, `'/'` en `'es'` devuelve `SITE_URL` sin slash final redundante.
 */
export function buildLocalizedUrl(pathname: string, locale: AppLocale): string {
  const localized = localizePath(pathname, locale);
  if (localized === '/') return SITE_URL;
  return `${SITE_URL}${localized}`;
}

export function buildAlternates(
  pathname: string,
  locale: AppLocale,
): NonNullable<Metadata['alternates']> {
  const languages: Record<string, string> = {};
  for (const loc of LOCALES) {
    languages[loc] = buildLocalizedUrl(pathname, loc);
  }
  languages['x-default'] = buildLocalizedUrl(pathname, DEFAULT_LOCALE);

  return {
    canonical: buildLocalizedUrl(pathname, locale),
    languages,
  };
}

export interface BuildOpenGraphOptions {
  locale: AppLocale;
  pathname: string;
  title: string;
  description: string;
  type?: 'website' | 'article' | 'profile';
  images?: NonNullable<Metadata['openGraph']>['images'];
}

export function buildOpenGraph({
  locale,
  pathname,
  title,
  description,
  type = 'website',
  images,
}: BuildOpenGraphOptions): NonNullable<Metadata['openGraph']> {
  return {
    title,
    description,
    url: buildLocalizedUrl(pathname, locale),
    siteName: 'Kynea',
    locale: OG_LOCALE_MAP[locale],
    alternateLocale: LOCALES.filter(l => l !== locale).map(l => OG_LOCALE_MAP[l]),
    type,
    images: images ?? [
      {
        url: DEFAULT_OG_IMAGE,
        width: 1200,
        height: 630,
        alt: 'Kynea',
      },
    ],
  };
}

export function buildLocalizedMetadata(
  options: BuildOpenGraphOptions & {
    extraAlternates?: Partial<NonNullable<Metadata['alternates']>>;
  },
): Pick<Metadata, 'title' | 'description' | 'alternates' | 'openGraph'> {
  const { extraAlternates, ...ogOptions } = options;
  const alternates = buildAlternates(options.pathname, options.locale);

  return {
    title: options.title,
    description: options.description,
    alternates: extraAlternates ? { ...alternates, ...extraAlternates } : alternates,
    openGraph: buildOpenGraph(ogOptions),
  };
}
