import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildLocalizedMetadata } from '@/lib/i18n/metadata';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import LegalNav from '@/components/LegalNav';
import CookieChoice from './CookieChoice';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  return buildLocalizedMetadata({
    locale,
    pathname: '/cookies',
    title: 'Política de Cookies – Kynea',
    description: 'Qué cookies usa Kynea, para qué sirven y cómo aceptarlas, rechazarlas o cambiar tu elección.',
  });
}

// Texto legal por ahora solo en español (pendiente de traducir a en/pt).
export default async function CookiesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'legal.cookieChoice' });
  const labels = {
    granted: t('granted'),
    denied: t('denied'),
    none: t('none'),
    accept: t('accept'),
    reject: t('reject'),
  };

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between">
      <div>
        <Header />
        <main className="max-w-[780px] mx-auto px-6 py-12 md:py-16">
          <LegalNav current="cookies" />
          <h1 className="text-[32px] font-black text-neutral-900 mb-2 tracking-tight">Política de Cookies</h1>
          <p className="text-neutral-500 text-sm mb-8 font-medium">KYNEA · Versión 1.0 – Noviembre de 2026</p>

          <div className="space-y-8 text-[15px] leading-relaxed text-neutral-700">
            <section>
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">1. Qué son las cookies</h2>
              <p>Son pequeños archivos que el navegador guarda al visitar un sitio. Sirven para recordar tu sesión, medir el uso de la plataforma y, en el caso de la publicidad, elegir los anuncios que se muestran.</p>
            </section>

            <section>
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">2. Qué cookies usa Kynea</h2>
              <ul className="list-disc list-inside space-y-1.5 pl-1">
                <li><strong>Necesarias:</strong> mantienen tu sesión iniciada y el funcionamiento básico. No se pueden desactivar.</li>
                <li><strong>Analítica y medición:</strong> Google Analytics, Google Tag Manager, Google Ads Conversion Tracking y Meta Pixel, para entender el uso de Kynea y medir campañas.</li>
                <li><strong>Publicidad:</strong> Google AdSense muestra anuncios en la página de inicio, en el blog y en el listado de clases. Solo se cargan si las aceptas.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">3. Tu elección sobre la publicidad</h2>
              <p>Si rechazas las cookies publicitarias, no se carga nada de Google AdSense y Kynea funciona igual. Puedes cambiar tu elección cuando quieras:</p>
              <CookieChoice labels={labels} />
            </section>

            <section>
              <h2 className="text-[19px] font-bold text-neutral-900 mb-3">4. Más control</h2>
              <p>También puedes borrar o bloquear cookies desde la configuración de tu navegador, y administrar los anuncios personalizados de Google en <a className="text-primary underline" href="https://adssettings.google.com" target="_blank" rel="noopener noreferrer">adssettings.google.com</a>. Para saber cómo tratamos tus datos personales, revisa la <Link className="text-primary underline" href="/privacidad">Política de Privacidad</Link>.</p>
            </section>
          </div>
        </main>
      </div>
      <Footer />
    </div>
  );
}
