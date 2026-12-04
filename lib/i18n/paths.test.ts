import { describe, expect, it } from 'vitest';
import {
  extractLocaleFromPath,
  isAppLocale,
  isNonLocalizedPath,
  localizePath,
} from './paths';

describe('lib/i18n/paths', () => {
  it('validates supported locales', () => {
    expect(isAppLocale('es')).toBe(true);
    expect(isAppLocale('en')).toBe(true);
    expect(isAppLocale('pt')).toBe(true);
    expect(isAppLocale('fr')).toBe(false);
    expect(isAppLocale(undefined)).toBe(false);
  });

  it('extracts locale prefix only on segment boundaries', () => {
    expect(extractLocaleFromPath('/')).toEqual({
      locale: 'es',
      hasPrefix: false,
      pathWithoutLocale: '/',
    });
    expect(extractLocaleFromPath('/clases')).toEqual({
      locale: 'es',
      hasPrefix: false,
      pathWithoutLocale: '/clases',
    });
    expect(extractLocaleFromPath('/en')).toEqual({
      locale: 'en',
      hasPrefix: true,
      pathWithoutLocale: '/',
    });
    expect(extractLocaleFromPath('/en/dashboard/mis-clases')).toEqual({
      locale: 'en',
      hasPrefix: true,
      pathWithoutLocale: '/dashboard/mis-clases',
    });
    expect(extractLocaleFromPath('/pt/login')).toEqual({
      locale: 'pt',
      hasPrefix: true,
      pathWithoutLocale: '/login',
    });
    expect(extractLocaleFromPath('/es/onboarding')).toEqual({
      locale: 'es',
      hasPrefix: true,
      pathWithoutLocale: '/onboarding',
    });
    // Must not strip partial segment names like /english or /pt-br
    expect(extractLocaleFromPath('/english')).toEqual({
      locale: 'es',
      hasPrefix: false,
      pathWithoutLocale: '/english',
    });
    expect(extractLocaleFromPath('/pt-br/clases')).toEqual({
      locale: 'es',
      hasPrefix: false,
      pathWithoutLocale: '/pt-br/clases',
    });
  });

  it('localizes paths using localePrefix as-needed while preserving query and hash', () => {
    expect(localizePath('/', 'es')).toBe('/');
    expect(localizePath('/', 'en')).toBe('/en');
    expect(localizePath('/', 'pt')).toBe('/pt');
    expect(localizePath('/login', 'es')).toBe('/login');
    expect(localizePath('/login', 'en')).toBe('/en/login');
    expect(localizePath('/en/login?next=/dashboard#top', 'pt')).toBe(
      '/pt/login?next=/dashboard#top',
    );
    expect(localizePath('/pt/clases/', 'es')).toBe('/clases');
  });

  it('identifies non-localized technical routes', () => {
    expect(isNonLocalizedPath('/api/cron/expire')).toBe(true);
    expect(isNonLocalizedPath('/auth/callback')).toBe(true);
    expect(isNonLocalizedPath('/blog/rss.xml')).toBe(true);
    expect(isNonLocalizedPath('/ads.txt')).toBe(true);
    expect(isNonLocalizedPath('/robots.txt')).toBe(true);
    expect(isNonLocalizedPath('/sitemap.xml')).toBe(true);
    expect(isNonLocalizedPath('/blog')).toBe(false);
    expect(isNonLocalizedPath('/en/clases')).toBe(false);
  });
});
