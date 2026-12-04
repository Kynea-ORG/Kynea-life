import { describe, expect, it } from 'vitest';
import { SITE_URL } from '@/lib/constants';
import {
  buildAlternates,
  buildLocalizedMetadata,
  buildLocalizedUrl,
  buildOpenGraph,
  DEFAULT_OG_IMAGE,
} from './metadata';

describe('lib/i18n/metadata', () => {
  it('builds absolute localized URLs with as-needed prefix', () => {
    expect(buildLocalizedUrl('/', 'es')).toBe(SITE_URL);
    expect(buildLocalizedUrl('/', 'en')).toBe(`${SITE_URL}/en`);
    expect(buildLocalizedUrl('/', 'pt')).toBe(`${SITE_URL}/pt`);
    expect(buildLocalizedUrl('/clases', 'es')).toBe(`${SITE_URL}/clases`);
    expect(buildLocalizedUrl('/clases', 'en')).toBe(`${SITE_URL}/en/clases`);
    expect(buildLocalizedUrl('/clases', 'pt')).toBe(`${SITE_URL}/pt/clases`);
  });

  it('builds canonical and hreflang alternates including x-default', () => {
    const alternates = buildAlternates('/blog', 'en');
    expect(alternates.canonical).toBe(`${SITE_URL}/en/blog`);
    expect(alternates.languages).toEqual({
      es: `${SITE_URL}/blog`,
      en: `${SITE_URL}/en/blog`,
      pt: `${SITE_URL}/pt/blog`,
      'x-default': `${SITE_URL}/blog`,
    });
  });

  it('builds complete OpenGraph metadata with siteName, locale, alternateLocale, and fallback image', () => {
    const og = buildOpenGraph({
      locale: 'pt',
      pathname: '/profesores',
      title: 'Professores',
      description: 'Descubra professores de dança.',
    });
    expect(og).toMatchObject({
      title: 'Professores',
      description: 'Descubra professores de dança.',
      url: `${SITE_URL}/pt/profesores`,
      siteName: 'Kynea',
      locale: 'pt_BR',
      alternateLocale: ['es_PE', 'en_US'],
      type: 'website',
    });
    expect(og.images).toEqual([
      { url: DEFAULT_OG_IMAGE, width: 1200, height: 630, alt: 'Kynea' },
    ]);
  });

  it('merges extra alternates in buildLocalizedMetadata', () => {
    const meta = buildLocalizedMetadata({
      locale: 'es',
      pathname: '/blog',
      title: 'Blog',
      description: 'Artículos de danza',
      extraAlternates: {
        types: { 'application/rss+xml': `${SITE_URL}/blog/rss.xml` },
      },
    });
    expect(meta.alternates?.canonical).toBe(`${SITE_URL}/blog`);
    expect(meta.alternates?.types).toEqual({
      'application/rss+xml': `${SITE_URL}/blog/rss.xml`,
    });
  });
});
