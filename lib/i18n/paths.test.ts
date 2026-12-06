import { describe, expect, it } from 'vitest';
import {
  extractLocaleFromPath,
  isAppLocale,
  isNonLocalizedPath,
  localizePath,
  stripLocaleFromPath,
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

  it('strips locale prefixes while preserving query string and hash', () => {
    expect(stripLocaleFromPath('/en/clases?foo=1#bar')).toBe('/clases?foo=1#bar');
    expect(stripLocaleFromPath('/pt/dashboard/mis-clases?tab=2')).toBe('/dashboard/mis-clases?tab=2');
    expect(stripLocaleFromPath('/en?foo=1#top')).toBe('/?foo=1#top');
    expect(stripLocaleFromPath('/es')).toBe('/');
    expect(stripLocaleFromPath('/clases?q=salsa')).toBe('/clases?q=salsa');
    expect(stripLocaleFromPath('/english?a=1')).toBe('/english?a=1');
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
