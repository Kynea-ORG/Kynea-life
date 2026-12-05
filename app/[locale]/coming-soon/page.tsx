import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'legal.comingSoon' });

  return buildLocalizedMetadata({
    locale,
    pathname: '/coming-soon',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function ComingSoonPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'legal.comingSoon' });

  return (
    <>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@1,500;1,600&display=swap"
      />
      <main className="flex min-h-screen flex-col items-center justify-center bg-black px-6 text-center text-white">
        <p className="text-xs font-medium tracking-[0.3em] text-neutral-400">
          {t('eyebrow')}
        </p>
        <h1
          className="mt-8 max-w-3xl font-serif text-3xl italic leading-snug sm:text-4xl md:text-5xl"
          style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
        >
          &ldquo;{t('quote')}&rdquo;
        </h1>
        <div className="mt-12 h-10 w-px bg-neutral-700" />
        <p className="mt-8 text-xs font-semibold tracking-[0.25em] text-neutral-200">
          {t('launchLabel')}
        </p>
        <p className="mt-1 text-sm text-neutral-400">{t('launchValue')}</p>
      </main>
    </>
  );
}
