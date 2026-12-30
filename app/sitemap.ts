import type { MetadataRoute } from 'next';
import { DEFAULT_LOCALE, LOCALES, type AppLocale } from '@/i18n/routing';
import { buildLocalizedUrl } from '@/lib/i18n/metadata';
import { isAppLocale } from '@/lib/i18n/paths';
import { fetchPublishedClasses, fetchAllPublishedClassesForSitemap } from '@/lib/classes/queries';
import { classUrl, isClassExpired } from '@/lib/classes/helpers';
import { fetchFeaturedProfiles } from '@/lib/profiles/queries';
import { fetchPublishedPosts } from '@/lib/blog/queries';
import { fetchDanceStyles } from '@/lib/catalog/queries';

function buildSitemapLanguages(
  pathname: string,
  locales: readonly AppLocale[] = LOCALES,
): Record<string, string> {
  const languages: Record<string, string> = {};
  for (const locale of locales) {
    languages[locale] = buildLocalizedUrl(pathname, locale);
  }
  const defaultLocale = locales.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : locales[0];
  languages['x-default'] = buildLocalizedUrl(pathname, defaultLocale);
  return languages;
}

const STATIC_ROUTES: { path: string; changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency']; priority: number }[] = [
  { path: '/',                      changeFrequency: 'daily',   priority: 1 },
  { path: '/clases',                changeFrequency: 'daily',   priority: 0.9 },
  { path: '/categorias',            changeFrequency: 'weekly',  priority: 0.7 },
  { path: '/profesores',            changeFrequency: 'daily',   priority: 0.8 },
  { path: '/academias',             changeFrequency: 'daily',   priority: 0.8 },
  { path: '/blog',                  changeFrequency: 'weekly',  priority: 0.7 },
  { path: '/profesores/unete',      changeFrequency: 'monthly', priority: 0.7 },
  { path: '/academias/unete',       changeFrequency: 'monthly', priority: 0.7 },
  { path: '/terminos',              changeFrequency: 'yearly',  priority: 0.3 },
  { path: '/terminos-publicacion',  changeFrequency: 'yearly',  priority: 0.3 },
  { path: '/privacidad',            changeFrequency: 'yearly',  priority: 0.3 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // fetchFeaturedProfiles(role) with no limit returns every profile with that
  // role — same call the public /profesores directory uses to list everyone.
  const [classes, sitemapClasses, profesores, academias, posts, danceStyles] = await Promise.all([
    fetchPublishedClasses(),
    fetchAllPublishedClassesForSitemap(),
    fetchFeaturedProfiles('profesor'),
    fetchFeaturedProfiles('academia'),
    fetchPublishedPosts(),
    fetchDanceStyles(),
  ]);

  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map(({ path, changeFrequency, priority }) => ({
    url: buildLocalizedUrl(path, DEFAULT_LOCALE),
    changeFrequency,
    priority,
    alternates: {
      languages: buildSitemapLanguages(path),
    },
  }));

  // fetchAllPublishedClassesForSitemap ya resuelve la categoría canónica
  // (is_main DESC, style_id ASC), incluso si el estilo principal fue archivado.
  const classEntries: MetadataRoute.Sitemap = sitemapClasses.map(cls => {
    const pathname = classUrl(cls);
    const expired = isClassExpired(cls);
    return {
      url: buildLocalizedUrl(pathname, DEFAULT_LOCALE),
      lastModified: cls.updatedAt,
      changeFrequency: 'weekly',
      priority: expired ? 0.4 : 0.7,
      alternates: {
        languages: buildSitemapLanguages(pathname),
      },
    };
  });

  const profileEntries: MetadataRoute.Sitemap = [
    ...profesores.map(t => {
      const pathname = `/profesores/${t.slug}`;
      return {
        url: buildLocalizedUrl(pathname, DEFAULT_LOCALE),
        changeFrequency: 'weekly' as const,
        priority: 0.6,
        alternates: {
          languages: buildSitemapLanguages(pathname),
        },
      };
    }),
    ...academias.map(t => {
      const pathname = `/academias/${t.slug}`;
      return {
        url: buildLocalizedUrl(pathname, DEFAULT_LOCALE),
        changeFrequency: 'weekly' as const,
        priority: 0.6,
        alternates: {
          languages: buildSitemapLanguages(pathname),
        },
      };
    }),
  ];

  // En blog_posts solo emitimos los locales realmente existentes para cada slug
  // (mientras no exista columna locale en BD, los posts son únicamente 'es').
  const postsBySlug = new Map<string, { post: (typeof posts)[number]; locales: Set<AppLocale> }>();
  for (const post of posts) {
    const rawLocale = (post as { locale?: string }).locale;
    const postLocale: AppLocale = isAppLocale(rawLocale) ? rawLocale : DEFAULT_LOCALE;
    const existing = postsBySlug.get(post.slug);
    if (existing) {
      existing.locales.add(postLocale);
    } else {
      postsBySlug.set(post.slug, { post, locales: new Set([postLocale]) });
    }
  }

  const postEntries: MetadataRoute.Sitemap = Array.from(postsBySlug.values()).map(({ post, locales }) => {
    const orderedLocales = LOCALES.filter(l => locales.has(l));
    const primaryLocale = orderedLocales.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : orderedLocales[0];
    const pathname = `/blog/${post.slug}`;
    return {
      url: buildLocalizedUrl(pathname, primaryLocale),
      lastModified: post.updatedAt || post.publishedAt,
      changeFrequency: 'monthly',
      priority: 0.6,
      alternates: {
        languages: buildSitemapLanguages(pathname, orderedLocales),
      },
    };
  });

  // Solo estilos con al menos una clase publicada y vigente (no vencida):
  // generateMetadata() de /categorias/[slug] marca noindex a las categorías
  // sin clases vigentes (ver ese archivo), así que listarlas igual acá generaría
  // el error de Search Console "URL enviada marcada como noindex". Derivar
  // directamente de `classes` (ya filtradas por fetchPublishedClasses), nunca
  // de `sitemapClasses` (que también incluye finalizadas), garantiza que una
  // categoría con solo clases finalizadas no entre al sitemap.
  const activeStyleNames = new Set<string>();
  for (const c of classes) {
    if (isClassExpired(c)) continue;
    if (c.style) activeStyleNames.add(c.style);
    if (c.secondaryStyles) {
      for (const sec of c.secondaryStyles) activeStyleNames.add(sec.name);
    }
  }

  const categoryEntries: MetadataRoute.Sitemap = danceStyles
    .filter(s => activeStyleNames.has(s.name))
    .map(s => {
      const pathname = `/categorias/${s.slug}`;
      return {
        url: buildLocalizedUrl(pathname, DEFAULT_LOCALE),
        changeFrequency: 'weekly' as const,
        priority: 0.6,
        alternates: {
          languages: buildSitemapLanguages(pathname),
        },
      };
    });

  return [...staticEntries, ...classEntries, ...profileEntries, ...postEntries, ...categoryEntries];
}
