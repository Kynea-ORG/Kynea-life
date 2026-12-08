import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Info } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import LegalNav from '@/components/LegalNav';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'legal.terminosPublicacion' });

  return buildLocalizedMetadata({
    locale,
    pathname: '/terminos-publicacion',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function TerminosPublicacionPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const [t, tCommon] = await Promise.all([
    getTranslations({ locale, namespace: 'legal.terminosPublicacion' }),
    getTranslations({ locale, namespace: 'legal.common' }),
  ]);

  const rules = t.raw('rules') as Array<{ title: string; body: string }>;
  const translationNotice = tCommon('translationNotice');

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between">
      <div>
        <Header />
        <main className="max-w-[780px] mx-auto px-6 py-12 md:py-16">
          <LegalNav current="terminos-publicacion" />

          <h1 className="text-[32px] font-black text-neutral-900 mb-2 tracking-tight">{t('title')}</h1>
          <p className="text-neutral-500 text-sm mb-6 font-medium">{tCommon('version')}</p>

          {translationNotice && (
            <div className="flex items-start gap-2.5 bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-[13px] text-neutral-600 mb-8">
              <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <p>{translationNotice}</p>
            </div>
          )}

          <div className="prose prose-neutral max-w-none text-[15px] text-neutral-700 space-y-7 leading-relaxed font-figtree">
            {rules.map(rule => (
              <section key={rule.title}>
                <h2 className="text-[19px] font-bold text-neutral-900 mb-2">{rule.title}</h2>
                <p>{rule.body}</p>
              </section>
            ))}

            <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-5 text-[14px] not-prose mt-8">
              <p className="font-semibold text-neutral-900 mb-1">{tCommon('contactBoxTitle')}</p>
              <p className="text-neutral-600">
                {tCommon('contactBoxLead')}{' '}
                <a href="mailto:kynea.life@gmail.com" className="underline font-semibold text-neutral-900 hover:text-primary transition-colors">
                  kynea.life@gmail.com
                </a>
              </p>
            </div>
          </div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
