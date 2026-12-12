import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowRight, Clock, Globe, Rss } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import AdSlot from '@/components/ads/AdSlot';
import BannerSlider, { type BannerSlide } from '@/components/BannerSlider';
import SmartImage from '@/components/SmartImage';
import { hasAdSpace } from '@/lib/ads/config';
import { getServerAdsConfig } from '@/lib/ads/server-config';
import { interleaveSponsored, premiumAdsFor } from '@/lib/ads/premium';
import { fetchPublishedClasses } from '@/lib/classes/queries';
import { classUrl, getTodayLima } from '@/lib/classes/helpers';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { buildAlternates, buildLocalizedUrl, buildOpenGraph } from '@/lib/i18n/metadata';
import { BOOKING_TIME_ZONE, formatDate, getIntlLocale } from '@/lib/i18n/format';
import { SITE_URL } from '@/lib/constants';
import { safeJsonLd } from '@/lib/utils';
import { fetchPublishedPosts, fetchBlogCategories } from '@/lib/blog/queries';
import { TrackedPostLink, TrackedCategoryLink } from './BlogTracking';
import {
  estimateReadingTime,
  pickFeaturedPost,
  publishedDateIso,
  BLOG_FALLBACK_IMAGE,
} from '@/lib/blog/helpers';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'blog.meta' });

  const posts = locale === 'es' ? await fetchPublishedPosts() : [];
  const featured = pickFeaturedPost(posts);
  const featuredImage = featured?.coverImage
    ? (featured.coverImage.startsWith('http') ? featured.coverImage : `${SITE_URL}${featured.coverImage}`)
    : undefined;
  const image = featuredImage || BLOG_FALLBACK_IMAGE;

  const title = t('title');
  const description = t('description');
  const alternates = buildAlternates('/blog', locale);

  return {
    title,
    description,
    alternates: {
      ...alternates,
      types: { 'application/rss+xml': `${SITE_URL}/blog/rss.xml` },
    },
    openGraph: buildOpenGraph({
      locale,
      pathname: '/blog',
      title,
      description,
      type: 'website',
      images: [{ url: image }],
    }),
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [image],
    },
  };
}

function formatBlogDate(iso: string, locale: AppLocale): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const intlLocale = getIntlLocale(locale);
  const datePart = formatDate(date, locale, {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: BOOKING_TIME_ZONE,
  });
  const timePart = new Intl.DateTimeFormat(intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: BOOKING_TIME_ZONE,
  }).format(date);
  return `${datePart} · ${timePart}`;
}

function displayDate(post: { publishedAt?: string; createdAt: string }, locale: AppLocale): string {
  return formatBlogDate(publishedDateIso(post), locale);
}

export default async function BlogIndexPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const adsConfig = getServerAdsConfig();

  const query = await searchParams;
  const rawCategory = (query.categoria as string | undefined) || undefined;
  const category = rawCategory && rawCategory.toLowerCase() !== 'todas' ? rawCategory : undefined;

  // Actualmente todos los artículos en BD están redactados en español.
  // Para evitar contenido duplicado en /en/blog y /pt/blog, solo consultamos
  // artículos nativos en 'es' y en otros idiomas mostramos un estado claro
  // con enlace directo al archivo en español (/blog).
  const hasNativeArticles = locale === 'es';

  const [posts, categories, t, classes] = await Promise.all([
    hasNativeArticles ? fetchPublishedPosts(category) : Promise.resolve([]),
    hasNativeArticles ? fetchBlogCategories() : Promise.resolve([]),
    getTranslations({ locale, namespace: 'blog' }),
    fetchPublishedClasses().catch(() => []),
  ]);

  // Slider de clases: las primeras con portada. Slider Premium: anuncios vendidos a marcas.
  const classSlides: BannerSlide[] = classes
    .filter(c => c.coverImage)
    .slice(0, 6)
    .map(c => ({
      id: c.id,
      href: classUrl(c),
      title: c.title,
      subtitle: [c.style, c.district || c.city, c.teacher?.name].filter(Boolean).join(' · '),
      badge: 'Clase destacada',
      image: c.coverImage,
      imagePosition: c.coverImagePosition,
    }));
  const premiumSlides: BannerSlide[] = premiumAdsFor('blog_slider', getTodayLima(), adsConfig.preview).map(a => ({
    id: a.id, href: a.href, title: a.title, subtitle: a.description, badge: a.brand, image: a.image || undefined, sponsored: true, tag: 'Publicidad',
  }));
  // Un anuncio Premium cada 2 clases dentro del mismo slider.
  const heroSlides = interleaveSponsored(classSlides, premiumSlides, 2);
  const hasSidebar = hasAdSpace('blog_index_sidebar', adsConfig);

  const featured = pickFeaturedPost(posts);
  const rest = posts.filter(p => p.id !== featured?.id);
  const featuredImage = featured?.coverImage
    ? (featured.coverImage.startsWith('http') ? featured.coverImage : `${SITE_URL}${featured.coverImage}`)
    : undefined;

  const blogUrl = buildLocalizedUrl('/blog', locale);
  const homeUrl = buildLocalizedUrl('/', locale);
  const inLanguage = getIntlLocale(locale);

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: t('meta.blogName'),
    url: blogUrl,
    description: t('meta.description'),
    inLanguage,
    ...(featuredImage && { image: featuredImage }),
    publisher: { '@type': 'Organization', name: 'Kynea', url: SITE_URL, logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.png` } },
  };
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t('breadcrumbs.home'), item: homeUrl },
      { '@type': 'ListItem', position: 2, name: t('breadcrumbs.blog'), item: blogUrl },
    ],
  };
  const itemListJsonLd = posts.length > 0 && {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: posts.map((post, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: buildLocalizedUrl(`/blog/${post.slug}`, locale),
      name: post.title,
    })),
  };

  return (
    <div className="min-h-screen bg-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      {itemListJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(itemListJsonLd) }} />
      )}
      <Header />

      {/* Un solo slider arriba: las clases destacadas y, mezcladas entre ellas, las páginas de
          publicidad Premium (con su etiqueta "Publicidad"). El h1 queda solo para lectores de
          pantalla y buscadores. */}
      <div className="max-w-[1200px] mx-auto px-6 pt-8">
        <h1 className="sr-only">{t('hero.title')}</h1>
        <BannerSlider slides={heroSlides} ariaLabel={t('hero.eyebrow')} priority />
      </div>

      <div className="relative max-w-[1200px] mx-auto px-6">
        {/* Carril publicitario: fuera del contenido, en el margen derecho de la página (como un
            display de Google de 160×600). Solo cabe en pantallas anchas; por debajo de 1560px el
            anuncio entre el destacado y la grilla ocupa su lugar. */}
        {hasNativeArticles && hasSidebar && (
          <aside className="absolute left-full top-0 ml-4 hidden h-full w-[160px] min-[1560px]:block">
            <div className="sticky top-[88px] pt-8">
              <AdSlot placement="blog_index_sidebar" />
            </div>
          </aside>
        )}
        <div className="min-w-0">
        {!hasNativeArticles ? (
          <div className="max-w-xl mx-auto text-center py-20 sm:py-28">
            <div className="w-14 h-14 rounded-2xl bg-primary-bg flex items-center justify-center mx-auto mb-5">
              <Globe className="w-7 h-7 text-primary" aria-hidden="true" />
            </div>
            <h2 className="text-[22px] sm:text-[26px] font-black text-neutral-900 tracking-tight mb-3">
              {t('localeFallback.title')}
            </h2>
            <p className="text-[15px] text-neutral-600 leading-relaxed mb-7">
              {t('localeFallback.description')}
            </p>
            <Link
              href="/blog"
              locale="es"
              prefetch={false}
              className="btn-dark inline-flex items-center gap-2"
            >
              {t('localeFallback.cta')}
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 mt-8 mb-10">
              {categories.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/blog"
                    className={`text-[13px] font-semibold px-3.5 py-1.5 rounded-full border shadow-sm transition-colors ${
                      !category ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white border-neutral-200 text-neutral-600 hover:border-primary hover:text-primary'
                    }`}
                  >
                    {t('filters.all')}
                  </Link>
                  {categories.map(c => (
                    <TrackedCategoryLink
                      key={c}
                      category={c}
                      href={`/blog?categoria=${encodeURIComponent(c)}`}
                      className={`text-[13px] font-semibold px-3.5 py-1.5 rounded-full border shadow-sm transition-colors ${
                        category === c ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white border-neutral-200 text-neutral-600 hover:border-primary hover:text-primary'
                      }`}
                    >
                      {c}
                    </TrackedCategoryLink>
                  ))}
                </div>
              )}
              <a
                href="/blog/rss.xml"
                className="flex items-center gap-1.5 text-[12.5px] font-semibold text-neutral-400 hover:text-primary transition-colors shrink-0"
              >
                <Rss className="w-3.5 h-3.5" /> {t('filters.rss')}
              </a>
            </div>

            {posts.length === 0 ? (
              <div className="text-center py-24 text-neutral-400">
                <p className="text-[15px]">
                  {category ? t('empty.inCategory', { category }) : t('empty.general')}
                </p>
              </div>
            ) : (
              <div className="pb-16">
                <TrackedPostLink
                  href={`/blog/${featured.slug}`}
                  postSlug={featured.slug}
                  postTitle={featured.title}
                  category={featured.category}
                  listName="blog_home_featured"
                  className="group grid sm:grid-cols-2 rounded-lg border border-neutral-200 overflow-hidden mb-14 transition-[box-shadow,border-color] duration-150 ease-out hover:border-primary/30 hover:shadow-[0_12px_28px_rgba(17,17,17,0.08)]"
                >
                  <div className="relative aspect-[16/10] sm:aspect-auto bg-neutral-100 overflow-hidden">
                    {featured.coverImage ? (
                      <SmartImage
                        src={featured.coverImage}
                        alt={featured.title}
                        fill
                        sizes="(min-width: 640px) 600px, 100vw"
                        priority
                        className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                        style={{ objectPosition: featured.coverImagePosition }}
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-br from-primary-bg to-neutral-100" />
                    )}
                  </div>
                  <div className="flex flex-col justify-center p-6 sm:p-10">
                    <div className="flex items-center gap-2 mb-4">
                      <span className="badge-black text-[11px]">{t('article.featured')}</span>
                      {featured.category && <span className="badge-purple-soft text-[11px]">{featured.category}</span>}
                    </div>
                    <h2 className="text-[22px] sm:text-[28px] font-black text-neutral-900 leading-[1.15] tracking-tight mb-3 group-hover:text-primary transition-colors">
                      {featured.title}
                    </h2>
                    {featured.excerpt && (
                      <p className="text-[14.5px] text-neutral-600 leading-relaxed line-clamp-3 mb-5">
                        {featured.excerpt}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-neutral-500 mt-auto">
                      <span className="whitespace-nowrap">{displayDate(featured, locale)}</span>
                      <span className="flex items-center gap-1 whitespace-nowrap">
                        <Clock className="w-3 h-3" /> {t('article.minShort', { minutes: estimateReadingTime(featured.content) })}
                      </span>
                      <span className="flex items-center gap-1.5 text-primary font-bold whitespace-nowrap group-hover:gap-2.5 transition-[gap]">
                        {t('article.readArticle')} <ArrowRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </TrackedPostLink>

                <AdSlot placement="blog_index" className={hasSidebar ? 'mb-14 min-[1560px]:hidden' : 'mb-14'} />

                {rest.length > 0 && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {rest.map(post => (
                      <TrackedPostLink
                        key={post.id}
                        href={`/blog/${post.slug}`}
                        postSlug={post.slug}
                        postTitle={post.title}
                        category={post.category}
                        listName="blog_home_grid"
                        className="group flex flex-col rounded-lg border border-neutral-200 overflow-hidden transition-[box-shadow,border-color,transform] duration-150 ease-out hover:border-primary/30 hover:shadow-[0_12px_28px_rgba(17,17,17,0.08)] hover:-translate-y-0.5"
                      >
                        <div className="relative w-full aspect-[16/10] overflow-hidden bg-neutral-100">
                          {post.coverImage ? (
                            <SmartImage
                              src={post.coverImage}
                              alt={post.title}
                              fill
                              sizes="(min-width: 1024px) 380px, (min-width: 640px) 45vw, 90vw"
                              className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                              style={{ objectPosition: post.coverImagePosition }}
                            />
                          ) : (
                            <div className="absolute inset-0 bg-gradient-to-br from-primary-bg to-neutral-100" />
                          )}
                          <span className="absolute top-3 right-3 badge-black text-[11px] gap-1">
                            <Clock className="w-3 h-3" /> {t('article.minShort', { minutes: estimateReadingTime(post.content) })}
                          </span>
                        </div>
                        <div className="p-5 flex-1 flex flex-col">
                          {post.category && (
                            <span className="badge-purple-soft text-[11px] self-start mb-2.5">{post.category}</span>
                          )}
                          <h2 className="text-[17px] font-bold text-neutral-900 group-hover:text-primary leading-snug mb-2 transition-colors">{post.title}</h2>
                          {post.excerpt && (
                            <p className="text-[13.5px] text-neutral-600 leading-relaxed line-clamp-3 mb-3">{post.excerpt}</p>
                          )}
                          <p className="text-[12px] text-neutral-400 mt-auto">{displayDate(post, locale)}</p>
                        </div>
                      </TrackedPostLink>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
        </div>
      </div>

      <Footer />
    </div>
  );
}
