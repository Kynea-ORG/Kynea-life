'use client';
import { isValidElement, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import ReactMarkdown from 'react-markdown';
import AdSlot from '@/components/ads/AdSlot';
import type { Components } from 'react-markdown';
import { ArrowRight, ChevronRight, Clock, Link2, Check, List, MessageCircle, Send, Mail, Globe } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import SmartImage from '@/components/SmartImage';
import { Link } from '@/i18n/navigation';
import { LOCALES, type AppLocale } from '@/i18n/routing';
import { BOOKING_TIME_ZONE, formatDate, getIntlLocale } from '@/lib/i18n/format';
import { buildLocalizedUrl } from '@/lib/i18n/metadata';
import type { BlogPost } from '@/lib/blog/types';
import { estimateReadingTime, slugifyHeading, getBlogAccent, type Heading } from '@/lib/blog/helpers';
import { trackBlogCtaClick, trackBlogShare, trackViewPost, trackSelectPost } from '@/lib/analytics';
import { createClient } from '@/lib/supabase/client';

function InlineCta({
  label, href, image, style, postSlug,
}: {
  label: string; href: string; image: string; style: string; postSlug: string;
}) {
  if (!label || !href) return null;
  if (style === 'compacto') {
    return (
      <Link
        href={href}
        onClick={() => trackBlogCtaClick({ postSlug, ctaHref: href })}
        className="group inline-flex items-center gap-2 rounded-full border-2 border-neutral-900 pl-4 pr-3 py-2 text-[13px] font-bold text-neutral-900 no-underline hover:bg-neutral-900 hover:text-white transition-colors my-4"
      >
        {label}
        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
      </Link>
    );
  }
  return (
    <Link
      href={href}
      onClick={() => trackBlogCtaClick({ postSlug, ctaHref: href })}
      className="group relative block my-8 rounded-lg overflow-hidden border border-neutral-900 no-underline"
    >
      {image ? (
        <div className="relative aspect-[21/9]">
          <SmartImage src={image} alt="" fill sizes="760px" className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/0" />
          <div className="absolute inset-x-0 bottom-0 p-6 flex items-center justify-between gap-4">
            <span className="text-[18px] font-extrabold text-white tracking-tight">{label}</span>
            <ArrowRight className="w-5 h-5 text-white shrink-0" />
          </div>
        </div>
      ) : (
        <div className="bg-neutral-900 p-6 flex items-center justify-between gap-4">
          <span className="text-[18px] font-extrabold text-white tracking-tight">{label}</span>
          <ArrowRight className="w-5 h-5 text-white shrink-0" />
        </div>
      )}
    </Link>
  );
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
  return formatBlogDate(post.publishedAt ?? post.createdAt, locale);
}

function TableOfContents({ headings, activeSlug }: { headings: Heading[]; activeSlug: string | null }) {
  return (
    <ul className="space-y-1">
      {headings.map(h => (
        <li key={h.slug}>
          <a
            href={`#${h.slug}`}
            className={`block text-[13.5px] leading-snug py-1 border-l-2 pl-3 transition-colors ${
              activeSlug === h.slug
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-neutral-500 hover:text-neutral-900 hover:border-neutral-300'
            }`}
          >
            {h.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

function ReadingProgressBar({ targetRef }: { targetRef: React.RefObject<HTMLElement | null> }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let ticking = false;
    function update() {
      ticking = false;
      const el = targetRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = rect.height - window.innerHeight;
      const scrolled = -rect.top;
      const pct = total > 0 ? Math.min(100, Math.max(0, (scrolled / total) * 100)) : 0;
      setProgress(pct);
    }
    function onScroll() {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [targetRef]);

  return (
    <div className="fixed top-0 left-0 right-0 z-[51] h-[3px] bg-transparent pointer-events-none">
      <div className="h-full bg-primary transition-[width] duration-100 ease-out" style={{ width: `${progress}%` }} />
    </div>
  );
}

function FacebookGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M22.675 0h-21.35c-.732 0-1.325.593-1.325 1.325v21.351c0 .731.593 1.324 1.325 1.324h11.495v-9.294h-3.128v-3.622h3.128v-2.671c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12v9.293h6.116c.73 0 1.323-.593 1.323-1.325v-21.35c0-.732-.593-1.325-1.325-1.325z" />
    </svg>
  );
}

function XGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function ShareRow({
  postSlug, title, canonicalUrl, iconButtonClass,
}: {
  postSlug: string; title: string; canonicalUrl: string;
  iconButtonClass?: string;
}) {
  const t = useTranslations('blog.article.share');
  const [copied, setCopied] = useState(false);
  const resolvedIconClass = iconButtonClass ?? 'flex items-center justify-center w-9 h-9 rounded-full border border-neutral-200 text-neutral-500 hover:border-neutral-900 hover:text-neutral-900 transition-colors shrink-0';

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(canonicalUrl);
      setCopied(true);
      trackBlogShare({ postSlug, channel: 'copy_link' });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  const encodedUrl = encodeURIComponent(canonicalUrl);
  const encodedTitle = encodeURIComponent(title);

  const channels = [
    { key: 'whatsapp' as const, label: t('whatsapp'), href: `https://wa.me/?text=${encodedTitle}%20${encodedUrl}`, icon: <MessageCircle className="w-4 h-4" /> },
    { key: 'facebook' as const, label: t('facebook'), href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`, icon: <FacebookGlyph className="w-4 h-4" /> },
    { key: 'x' as const, label: t('x'), href: `https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}`, icon: <XGlyph className="w-3.5 h-3.5" /> },
    { key: 'telegram' as const, label: t('telegram'), href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedTitle}`, icon: <Send className="w-4 h-4" /> },
    { key: 'email' as const, label: t('email'), href: `mailto:?subject=${encodedTitle}&body=${encodedUrl}`, icon: <Mail className="w-4 h-4" /> },
  ];

  return (
    <div className="flex items-center gap-2">
      {channels.map(channel => (
        <a
          key={channel.key}
          href={channel.href}
          target={channel.key === 'email' ? undefined : '_blank'}
          rel={channel.key === 'email' ? undefined : 'noopener noreferrer'}
          onClick={() => trackBlogShare({ postSlug, channel: channel.key })}
          title={channel.label}
          aria-label={channel.label}
          className={resolvedIconClass}
        >
          {channel.icon}
        </a>
      ))}
      <button
        type="button"
        onClick={handleCopy}
        title={copied ? t('copied') : t('copyLink')}
        aria-label={copied ? t('copiedAria') : t('copyLink')}
        className={resolvedIconClass}
      >
        {copied ? <Check className="w-4 h-4 text-green-dark" /> : <Link2 className="w-4 h-4" />}
      </button>
    </div>
  );
}

export default function BlogPostClient({
  post,
  relatedPosts,
  headings,
}: {
  post: BlogPost;
  relatedPosts: BlogPost[];
  headings: Heading[];
}) {
  const t = useTranslations('blog');
  const rawLocale = useLocale();
  const locale: AppLocale = (LOCALES as readonly string[]).includes(rawLocale) ? (rawLocale as AppLocale) : 'es';
  const articleRef = useRef<HTMLElement>(null);
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const canonicalUrl = buildLocalizedUrl(`/blog/${post.slug}`, locale);
  const accent = getBlogAccent(post.accentColor);
  const avatarClass = accent
    ? (accent.text === 'text-white' ? 'bg-white text-neutral-900' : 'bg-neutral-900 text-white')
    : 'bg-primary text-white';
  const shareIconClass = accent
    ? (accent.text === 'text-white'
        ? 'flex items-center justify-center w-9 h-9 rounded-full border border-white/30 text-white hover:bg-white/10 transition-colors shrink-0'
        : 'flex items-center justify-center w-9 h-9 rounded-full border border-neutral-900/25 text-neutral-900 hover:bg-neutral-900/5 transition-colors shrink-0')
    : undefined;

  useEffect(() => {
    if (post.status !== 'published') return;
    trackViewPost({ postSlug: post.slug, postTitle: post.title, category: post.category });
    const viewKey = `kynea_viewed_post_${post.id}`;
    if (!sessionStorage.getItem(viewKey)) {
      sessionStorage.setItem(viewKey, '1');
      createClient().rpc('increment_blog_post_views', { target_post_id: post.id }).then(() => {}, () => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id]);

  useEffect(() => {
    if (headings.length === 0) return;
    const observer = new IntersectionObserver(
      entries => {
        const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveSlug(visible[0].target.id);
      },
      { rootMargin: '-96px 0px -70% 0px' }
    );
    headings.forEach(h => {
      const el = document.getElementById(h.slug);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [headings]);

  const markdownComponents: Components = {
    h2: ({ children, ...rest }) => {
      const text = String(children);
      return <h2 id={slugifyHeading(text)} {...rest}>{children}</h2>;
    },
    h3: ({ children, ...rest }) => {
      const text = String(children);
      return <h3 id={slugifyHeading(text)} {...rest}>{children}</h3>;
    },
    code: ({ className, children }) => {
      if (className === 'language-cta') {
        let data: { label?: string; href?: string; image?: string; style?: string } = {};
        try { data = JSON.parse(String(children).trim()); } catch {
          // Malformed fence — skip gracefully
        }
        return (
          <InlineCta
            label={data.label ?? ''}
            href={data.href ?? ''}
            image={data.image ?? ''}
            style={data.style ?? 'grande'}
            postSlug={post.slug}
          />
        );
      }
      return <code className={className}>{children}</code>;
    },
    pre: ({ children }) => {
      const child = Array.isArray(children) ? children[0] : children;
      if (isValidElement(child) && (child.props as { className?: string })?.className === 'language-cta') {
        return <>{children}</>;
      }
      return <pre>{children}</pre>;
    },
  };

  return (
    <div className="min-h-screen bg-white">
      {post.status !== 'published' && (
        <div className="bg-yellow text-neutral-900 text-center text-[13px] font-bold py-2 px-4">
          {t('article.previewBanner')}
        </div>
      )}
      <Header />
      <ReadingProgressBar targetRef={articleRef} />

      {locale !== 'es' && (
        <div className="bg-neutral-50 border-b border-neutral-200 px-6 py-2.5">
          <div className="max-w-[1080px] mx-auto flex flex-wrap items-center justify-between gap-2 text-[13px] text-neutral-600">
            <span className="inline-flex items-center gap-2">
              <Globe className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              {t('article.originalLanguageNotice')}
            </span>
            <Link
              href={`/blog/${post.slug}`}
              locale="es"
              prefetch={false}
              className="font-bold text-primary hover:underline"
            >
              {t('article.viewInSpanish')}
            </Link>
          </div>
        </div>
      )}

      <div className={accent ? accent.bg : undefined}>
        <div className="max-w-[1080px] mx-auto px-6 pt-8 sm:pt-12 pb-8 sm:pb-12">
          <nav className={`flex items-center gap-1.5 text-[12.5px] mb-6 ${accent ? accent.muted : 'text-neutral-400'}`}>
            <Link href="/blog" className={`shrink-0 font-semibold transition-colors ${accent?.text === 'text-white' ? 'hover:text-white' : 'hover:text-neutral-900'}`}>
              {t('breadcrumbs.blog')}
            </Link>
            <ChevronRight className="w-3 h-3 shrink-0" />
            <span className="truncate min-w-0">{post.title}</span>
          </nav>

          <div className={`grid gap-8 ${post.coverImage ? 'sm:grid-cols-2 sm:gap-12 sm:items-center' : ''}`}>
            <div className="sm:order-2">
              {post.category && (
                <Link
                  href={`/blog?categoria=${encodeURIComponent(post.category)}`}
                  className="badge-purple-soft text-[11px] mb-4"
                >
                  {post.category}
                </Link>
              )}
              <h1 className={`text-[28px] sm:text-[36px] font-black tracking-tight leading-[1.12] mb-4 ${accent ? accent.text : 'text-neutral-900'}`}>
                {post.title}
              </h1>
              {post.excerpt && (
                <p className={`flex items-start gap-3 text-[16px] sm:text-[17px] leading-snug mb-6 ${accent ? accent.muted : 'text-neutral-600'}`}>
                  <span className={`font-black text-[22px] sm:text-[24px] leading-[0.9] shrink-0 ${accent ? accent.text : 'text-primary'}`} aria-hidden="true">/</span>
                  {post.excerpt}
                </p>
              )}
              <div className={`flex items-center gap-3 text-[13px] mb-5 ${accent ? accent.muted : 'text-neutral-500'}`}>
                <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${avatarClass}`}>K</span>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`font-semibold ${accent ? accent.text : 'text-neutral-800'}`}>{t('article.authorTeam')}</span>
                  <span>·</span>
                  <span>{displayDate(post, locale)}</span>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {t('article.readingTime', { minutes: estimateReadingTime(post.content) })}
                  </span>
                </div>
              </div>
              <ShareRow postSlug={post.slug} title={post.title} canonicalUrl={canonicalUrl} iconButtonClass={shareIconClass} />
            </div>

            {post.coverImage && (
              <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-neutral-100 sm:order-1">
                <SmartImage
                  src={post.coverImage}
                  alt={post.title}
                  fill
                  sizes="(min-width: 640px) 500px, 100vw"
                  priority
                  className="object-cover"
                  style={{ objectPosition: post.coverImagePosition }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-[1080px] mx-auto px-6 pt-10 pb-10 sm:pb-14">
        <div className="lg:grid lg:grid-cols-[1fr_220px] lg:gap-12">
          <article ref={articleRef} className="min-w-0">
            {headings.length > 1 && (
              <details className="lg:hidden mb-8 rounded-lg border border-neutral-200 bg-neutral-50 open:pb-2">
                <summary className="flex items-center gap-2 px-4 py-3 text-[13.5px] font-bold text-neutral-900 cursor-pointer select-none">
                  <List className="w-4 h-4" /> {t('article.inThisArticle')}
                </summary>
                <div className="px-4">
                  <TableOfContents headings={headings} activeSlug={activeSlug} />
                </div>
              </details>
            )}

            <div className="blog-content">
              <ReactMarkdown components={markdownComponents}>{post.content}</ReactMarkdown>
            </div>

            <AdSlot placement="blog_post_inline" className="mt-12" />

            {post.category && (
              <div className="flex items-center gap-2.5 mt-12">
                <span className="text-[12px] font-semibold text-neutral-400">{t('article.filedUnder')}</span>
                <Link href={`/blog?categoria=${encodeURIComponent(post.category)}`} className="badge-purple-soft text-[11px]">
                  {post.category}
                </Link>
              </div>
            )}

            <div className="flex items-center justify-between gap-4 mt-6 pt-6 border-t border-neutral-100">
              <ShareRow postSlug={post.slug} title={post.title} canonicalUrl={canonicalUrl} />
            </div>
          </article>

          {headings.length > 1 && (
            <aside className="hidden lg:block">
              <div className="sticky top-[88px]">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-neutral-400 mb-3">
                  <List className="w-3.5 h-3.5" /> {t('article.inThisArticle')}
                </p>
                <TableOfContents headings={headings} activeSlug={activeSlug} />
                <AdSlot placement="blog_post_sidebar" className="mt-8" />
              </div>
            </aside>
          )}
        </div>

        {relatedPosts.length > 0 && (
          <div className="mt-16 pt-10 border-t border-neutral-100">
            <h2 className="text-[19px] font-extrabold text-neutral-900 tracking-tight mb-5">{t('article.readAlso')}</h2>
            <div className="grid sm:grid-cols-3 gap-5">
              {relatedPosts.map(related => (
                <Link
                  key={related.id}
                  href={`/blog/${related.slug}`}
                  className="group"
                  onClick={() => trackSelectPost({ postSlug: related.slug, postTitle: related.title, category: related.category, listName: 'blog_related' })}
                >
                  <div className="relative w-full aspect-[16/10] rounded-lg overflow-hidden bg-neutral-100 mb-2.5">
                    {related.coverImage ? (
                      <SmartImage
                        src={related.coverImage}
                        alt={related.title}
                        fill
                        sizes="240px"
                        className="object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
                        style={{ objectPosition: related.coverImagePosition }}
                      />
                    ) : (
                      <div className="absolute inset-0 bg-gradient-to-br from-primary-bg to-neutral-100" />
                    )}
                  </div>
                  {related.category && (
                    <span className="badge-purple-soft text-[10.5px] mb-1.5">{related.category}</span>
                  )}
                  <h3 className="text-[14px] font-bold text-neutral-900 leading-snug group-hover:text-primary transition-colors">
                    {related.title}
                  </h3>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      <Footer />
    </div>
  );
}
