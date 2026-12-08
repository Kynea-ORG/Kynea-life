import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Info } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import LegalNav from '@/components/LegalNav';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';

const SECTION_IDS = [
  'identificacion',
  'naturaleza-del-servicio',
  'registro-y-cuentas',
  'publicacion',
  'perfil-verificado',
  'normas-comunidad',
  'medidas-moderacion',
  'informacion-publica',
  'contenido-usuarios',
  'contacto-usuarios',
  'limitaciones',
  'suspension-cuentas',
  'datos-personales',
  'propiedad-intelectual',
  'modificaciones',
  'legislacion',
] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'legal.terminos' });

  return buildLocalizedMetadata({
    locale,
    pathname: '/terminos',
    title: t('metaTitle'),
    description: t('metaDescription'),
  });
}

export default async function TerminosPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const [t, tCommon] = await Promise.all([
    getTranslations({ locale, namespace: 'legal.terminos' }),
    getTranslations({ locale, namespace: 'legal.common' }),
  ]);

  const translationNotice = tCommon('translationNotice');

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between">
      <div>
        <Header />
        <main className="max-w-[780px] mx-auto px-6 py-12 md:py-16">
          <LegalNav current="terminos" />

          <h1 className="text-[32px] font-black text-neutral-900 mb-2 tracking-tight">{t('title')}</h1>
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
            <section id="identificacion" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.identificacion.title')}</h2>
              <p className="mb-3">{t('sections.identificacion.p1')}</p>
              <p className="mb-3">{t('sections.identificacion.p2')}</p>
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
              <p>{t('sections.identificacion.p3')}</p>
            </section>

            <section id="naturaleza-del-servicio" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.naturaleza-del-servicio.title')}</h2>
              <p className="mb-3">{t('sections.naturaleza-del-servicio.p1')}</p>
              <p>{t('sections.naturaleza-del-servicio.p2')}</p>
            </section>

            <section id="registro-y-cuentas" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.registro-y-cuentas.title')}</h2>
              <p className="mb-3">{t('sections.registro-y-cuentas.p1')}</p>
              <p>{t('sections.registro-y-cuentas.p2')}</p>
            </section>

            <section id="publicacion" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.publicacion.title')}</h2>
              <p className="mb-3">{t('sections.publicacion.p1')}</p>
              <p>
                {t('sections.publicacion.p2')}{' '}
                <Link href="/terminos-publicacion" className="underline text-neutral-900 hover:text-primary transition-colors">
                  {t('links.publishingRules')}
                </Link>.
              </p>
            </section>

            {(['perfil-verificado', 'normas-comunidad', 'medidas-moderacion', 'informacion-publica', 'contenido-usuarios', 'contacto-usuarios', 'limitaciones', 'suspension-cuentas'] as const).map(id => (
              <section key={id} id={id} className="scroll-mt-24">
                <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t(`sections.${id}.title`)}</h2>
                <p>{t(`sections.${id}.p1`)}</p>
              </section>
            ))}

            <section id="datos-personales" className="scroll-mt-24">
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">{t('sections.datos-personales.title')}</h2>
              <p>
                {t('sections.datos-personales.p1')}{' '}
                <Link href="/privacidad" className="underline text-neutral-900 hover:text-primary transition-colors">
                  {t('links.privacyPolicy')}
                </Link>.
              </p>
            </section>

            {(['propiedad-intelectual', 'modificaciones', 'legislacion'] as const).map(id => (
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
