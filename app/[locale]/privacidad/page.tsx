import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Info } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import LegalNav from '@/components/LegalNav';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';

const SECTION_IDS = [
  'introduccion',
  'responsable',
  'consentimiento',
  'datos-recopilados',
  'perfil-publico',
  'finalidades',
  'seguridad-moderacion',
  'compartimos-datos',
  'transferencias',
  'conservacion',
  'seguridad',
  'derechos-titular',
  'cookies',
  'mayores-edad',
  'modificaciones',
  'contacto',
] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'legal.privacidad' });

  return buildLocalizedMetadata({
    locale,
    pathname: '/privacidad',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function PrivacidadPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const [t, tCommon] = await Promise.all([
    getTranslations({ locale, namespace: 'legal.privacidad' }),
    getTranslations({ locale, namespace: 'legal.common' }),
  ]);

  const translationNotice = tCommon('translationNotice');

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between">
      <div>
        <Header />
        <main className="max-w-[780px] mx-auto px-6 py-12 md:py-16">
          <LegalNav current="privacidad" />

          <h1 className="text-[32px] font-black text-neutral-900 mb-2 tracking-tight">
            {t('title')}
          </h1>
          <p className="text-neutral-500 text-sm mb-6 font-medium">{tCommon('version')}</p>

          {translationNotice && (
            <div className="flex items-start gap-2.5 bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-[13px] text-neutral-600 mb-8">
              <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <p>{translationNotice}</p>
            </div>
          )}

          {/* Índice rápido */}
          <div className="bg-neutral-50 border border-neutral-200 rounded-2xl p-5 mb-10 text-[13.5px]">
            <p className="font-bold mb-3 uppercase tracking-wider text-[11px] text-neutral-500">
              {tCommon('tocTitle')}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-neutral-700">
              {SECTION_IDS.map(id => (
                <a
                  key={id}
                  href={`#${id}`}
                  className="hover:text-primary transition-colors hover:underline"
                >
                  {t(`sections.${id}.title`)}
                </a>
              ))}
            </div>
          </div>

          <div className="prose prose-neutral max-w-none text-[15px] text-neutral-700 space-y-8 leading-relaxed font-figtree">
            <section id="introduccion" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.introduccion.title')}</h2>
              <p className="mb-3">{t('sections.introduccion.p1')}</p>
              <p className="mb-3">{t('sections.introduccion.p2')}</p>
              <p>{t('sections.introduccion.p3')}</p>
            </section>

            <section id="responsable" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.responsable.title')}</h2>
              <p className="mb-3">{t('sections.responsable.p1')}</p>
              <div className="bg-neutral-50 border border-neutral-200 rounded-xl px-5 py-4 text-[14px] not-prose mb-3 space-y-1">
                <p className="font-bold text-neutral-900">Kinverlyn Joshelyn Ampuero Camones</p>
                <p className="text-neutral-600">{tCommon('locationLima')}</p>
                <p className="text-neutral-600">
                  {tCommon('emailLabel')}{' '}
                  <a href="mailto:kynea.life@gmail.com" className="underline text-neutral-900 hover:text-primary transition-colors">
                    kynea.life@gmail.com
                  </a>
                </p>
              </div>
            </section>

            {(['consentimiento', 'datos-recopilados', 'perfil-publico', 'finalidades', 'seguridad-moderacion', 'compartimos-datos', 'transferencias', 'conservacion', 'seguridad', 'derechos-titular', 'cookies', 'mayores-edad', 'modificaciones', 'contacto'] as const).map(id => (
              <section key={id} id={id} className="scroll-mt-24">
                <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t(`sections.${id}.title`)}</h2>
                <p>{t(`sections.${id}.p1`)}</p>
              </section>
            ))}
          </div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
