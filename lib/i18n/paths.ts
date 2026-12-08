import { DEFAULT_LOCALE, LOCALES, type AppLocale } from '@/i18n/routing';

export function isAppLocale(value: string | null | undefined): value is AppLocale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export interface ExtractedLocalePath {
  locale: AppLocale;
  hasPrefix: boolean;
  pathWithoutLocale: string;
}

/**
 * Extrae el prefijo de idioma (si existe en frontera de segmento) y devuelve
 * la ruta normalizada sin prefijo de locale.
 *
 * Ejemplos:
 *  - `/en/dashboard` -> `{ locale: 'en', hasPrefix: true, pathWithoutLocale: '/dashboard' }`
 *  - `/pt`           -> `{ locale: 'pt', hasPrefix: true, pathWithoutLocale: '/' }`
 *  - `/clases`       -> `{ locale: 'es', hasPrefix: false, pathWithoutLocale: '/clases' }`
 *  - `/english`      -> `{ locale: 'es', hasPrefix: false, pathWithoutLocale: '/english' }`
 */
export function extractLocaleFromPath(pathname: string): ExtractedLocalePath {
  const normalized = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const segments = normalized.split('/');
  const firstSegment = segments[1] ?? '';

  if (isAppLocale(firstSegment)) {
    const rest = segments.slice(2).join('/');
    return {
      locale: firstSegment,
      hasPrefix: true,
      pathWithoutLocale: rest ? `/${rest}` : '/',
    };
  }

  return {
    locale: DEFAULT_LOCALE,
    hasPrefix: false,
    pathWithoutLocale: normalized || '/',
  };
}

/**
 * Quita el prefijo de locale (si existe) conservando query string y hash.
 * Útil antes de propagar `?redirect=` o pasar rutas a `router.push`/`replace` de `@/i18n/navigation`.
 */
export function stripLocaleFromPath(path: string): string {
  const match = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(path);
  const rawPathname = match?.[1] || '/';
  const search = match?.[2] ?? '';
  const hash = match?.[3] ?? '';
  const { pathWithoutLocale } = extractLocaleFromPath(rawPathname);
  return `${pathWithoutLocale}${search}${hash}`;
}

/**
 * Construye una ruta localizada respetando `localePrefix: 'as-needed'`
 * (`es` sin prefijo; `en` y `pt` con prefijo). Preserva query string y hash.
 */
export function localizePath(path: string, locale: AppLocale): string {
  const match = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(path);
  const rawPathname = match?.[1] || '/';
  const search = match?.[2] ?? '';
  const hash = match?.[3] ?? '';

  const { pathWithoutLocale } = extractLocaleFromPath(rawPathname);
  const cleanPath =
    pathWithoutLocale.length > 1 && pathWithoutLocale.endsWith('/')
      ? pathWithoutLocale.slice(0, -1)
      : pathWithoutLocale;

  if (locale === DEFAULT_LOCALE) {
    return `${cleanPath}${search}${hash}`;
  }

  const localized = cleanPath === '/' ? `/${locale}` : `/${locale}${cleanPath}`;
  return `${localized}${search}${hash}`;
}

/**
 * Rutas técnicas que deben permanecer fuera del segmento `app/[locale]/`
 * y sin redirecciones/rewrites de `next-intl`.
 */
export function isNonLocalizedPath(pathname: string): boolean {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/auth/callback' ||
    pathname.startsWith('/auth/callback/') ||
    pathname === '/blog/rss.xml' ||
    pathname === '/ads.txt' ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml'
  );
}
