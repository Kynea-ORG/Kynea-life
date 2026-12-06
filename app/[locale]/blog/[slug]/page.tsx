import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedUrl, OG_LOCALE_MAP } from '@/lib/i18n/metadata';
import { isAppLocale } from '@/lib/i18n/paths';
import { getIntlLocale } from '@/lib/i18n/format';
import { fetchPostBySlug, fetchPostBySlugAny, fetchRelatedPosts } from '@/lib/blog/queries';
import { extractHeadings, extractFaqs, estimateReadingTime, publishedDateIso, BLOG_FALLBACK_IMAGE } from '@/lib/blog/helpers';
import { SITE_URL } from '@/lib/constants';
import { truncateForMeta, safeJsonLd } from '@/lib/utils';
import BlogPostClient from './BlogPostClient';

type PageParams = { locale: string; slug: string };
type PageSearchParams = Record<string, string | string[] | undefined>;

async function resolvePost(slug: string, searchParams: PageSearchParams) {
  const post = await fetchPostBySlug(slug);
  if (post) return post;
  if (searchParams.preview === '1') return fetchPostBySlugAny(slug);
  return null;
}

export async function generateMetadata({
  params, searchParams,
}: {
  params: Promise<PageParams>;
  searchParams: Promise<PageSearchParams>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'blog.meta' });

  const post = await resolvePost(slug, await searchParams);
  if (!post) return { title: t('postNotFoundTitle') };

  const title = post.metaTitle || `${post.title} — Kynea`;
  const description = post.metaDescription || (post.excerpt ? truncateForMeta(post.excerpt) : undefined);
  const rawPostLocale = (post as { locale?: string }).locale;
  const postLocale: AppLocale = isAppLocale(rawPostLocale) ? rawPostLocale : DEFAULT_LOCALE;
  const pathname = `/blog/${post.slug}`;
  const canonical = buildLocalizedUrl(pathname, postLocale);
  const imageUrl = post.coverImage
    ? (post.coverImage.startsWith('http') ? post.coverImage : `${SITE_URL}${post.coverImage}`)
    : undefined;
  const ogImage = imageUrl || BLOG_FALLBACK_IMAGE;

  return {
    title,
    description,
    alternates: {
      canonical,
      languages: {
        [postLocale]: canonical,
        'x-default': canonical,
      },
    },
    ...(post.status !== 'published' && { robots: { index: false, follow: false } }),
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: 'Kynea',
      locale: OG_LOCALE_MAP[postLocale],
      type: 'article',
      publishedTime: publishedDateIso(post),
      modifiedTime: post.updatedAt,
      section: post.category,
      images: [{ url: ogImage }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function BlogPostPage({
  params, searchParams,
}: {
  params: Promise<PageParams>;
  searchParams: Promise<PageSearchParams>;
}) {
  const { locale: rawLocale, slug } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const post = await resolvePost(slug, await searchParams);
  if (!post) notFound();

  const [relatedPosts, t] = await Promise.all([
    fetchRelatedPosts(post),
    getTranslations({ locale, namespace: 'blog' }),
  ]);
  const headings = extractHeadings(post.content);
  const faqs = extractFaqs(post.content);
  const wordCount = post.content.trim().split(/\s+/).filter(Boolean).length;

  const rawPostLocale = (post as { locale?: string }).locale;
  const postLocale: AppLocale = isAppLocale(rawPostLocale) ? rawPostLocale : DEFAULT_LOCALE;
  const pathname = `/blog/${post.slug}`;
  const canonical = buildLocalizedUrl(pathname, postLocale);
  const homeUrl = buildLocalizedUrl('/', locale);
  const blogUrl = buildLocalizedUrl('/blog', locale);
  const inLanguage = getIntlLocale(postLocale);

  const jsonLdImage = post.coverImage
    ? (post.coverImage.startsWith('http') ? post.coverImage : `${SITE_URL}${post.coverImage}`)
    : BLOG_FALLBACK_IMAGE;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.excerpt || undefined,
    image: jsonLdImage,
    datePublished: publishedDateIso(post),
    dateModified: post.updatedAt,
    inLanguage,
    articleSection: post.category || undefined,
    wordCount,
    timeRequired: `PT${estimateReadingTime(post.content)}M`,
    author: { '@type': 'Organization', name: 'Kynea', url: SITE_URL },
    publisher: { '@type': 'Organization', name: 'Kynea', url: SITE_URL, logo: { '@type': 'ImageObject', url: `${SITE_URL}/logo.png` } },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
  };
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: t('breadcrumbs.home'), item: homeUrl },
      { '@type': 'ListItem', position: 2, name: t('breadcrumbs.blog'), item: blogUrl },
      { '@type': 'ListItem', position: 3, name: post.title, item: canonical },
    ],
  };
  const faqJsonLd = faqs && {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(faq => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }} />
      {faqJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqJsonLd) }} />
      )}
      <BlogPostClient post={post} relatedPosts={relatedPosts} headings={headings} />
    </>
  );
}
