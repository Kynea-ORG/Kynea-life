import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { buildAlternates, buildOpenGraph } from '@/lib/i18n/metadata';
import { translateStyleName } from '@/lib/i18n/catalog';
import SmartImage from '@/components/SmartImage';
import { fetchFeaturedProfiles } from '@/lib/profiles/queries';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import TrackedProfileLink from '@/components/TrackedProfileLink';

const ACADEMIAS_META: Record<AppLocale, { title: string; description: string }> = {
  es: {
    title: 'Academias de danza — Kynea',
    description: 'Descubre las mejores academias y escuelas de danza en Latinoamérica. Encuentra tu academia ideal en Kynea.',
  },
  en: {
    title: 'Dance Academies — Kynea',
    description: 'Discover the best dance academies and studios in Latin America. Find your ideal academy on Kynea.',
  },
  pt: {
    title: 'Academias de dança — Kynea',
    description: 'Descubra as melhores academias e escolas de dança da América Latina. Encontre sua academia ideal na Kynea.',
  },
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const { title, description } = ACADEMIAS_META[locale];

  return {
    title,
    description,
    alternates: buildAlternates('/academias', locale),
    openGraph: buildOpenGraph({
      locale,
      pathname: '/academias',
      title,
      description,
      type: 'website',
    }),
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function AcademiasPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const [academias, t] = await Promise.all([
    fetchFeaturedProfiles('academia'),
    getTranslations({ locale, namespace: 'catalog' }),
  ]);

  return (
    <div className="min-h-screen bg-white">
      <Header />
      <div className="max-w-[1200px] mx-auto px-6 py-12">
        <h1 className="text-[32px] font-black text-neutral-900 mb-2">{t('directories.academies.title')}</h1>
        <p className="text-neutral-600 mb-10">{t('directories.academies.subtitle')}</p>

        {academias.length > 0 && (
          <section className="mb-12">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {academias.map(t => (
                <TrackedProfileLink
                  key={t.id}
                  href={`/academias/${t.slug}`}
                  role="academia"
                  profileId={t.id}
                  profileName={t.name}
                  listName="academias_directorio"
                  className="flex items-start gap-4 border border-neutral-200 rounded-2xl p-4 transition-[box-shadow,border-color,transform] duration-150 ease-out hover:border-neutral-300 hover:shadow-[0_12px_28px_rgba(17,17,17,0.08)] hover:-translate-y-0.5 active:scale-[0.98] group"
                >
                  <div className="relative shrink-0 w-20 h-20 rounded-xl overflow-hidden bg-neutral-200 group-hover:scale-105 transition-transform duration-200">
                    {t.photo ? (
                      <SmartImage
                        src={t.photo}
                        alt={t.name}
                        fill
                        sizes="80px"
                        className="object-cover"
                        style={{ objectPosition: t.photoPosition || '50% 50%', transform: `scale(${t.photoZoom || 1})` }}
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <span className="text-2xl font-black text-neutral-400 select-none">
                          {t.name.charAt(0).toUpperCase()}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-neutral-900 text-[16px] truncate">{t.name}</h3>
                    {t.nationality && <p className="text-[12px] text-neutral-400 mt-0.5">{t.nationality}</p>}
                    <div className="flex flex-wrap gap-1 mt-2">
                      {t.styles.slice(0, 3).map(s => (
                        <span key={s} className="badge-pink text-[11px] px-2 py-0.5">
                          {translateStyleName({ name: s, translations: t.styleTranslations?.[s] }, locale)}
                        </span>
                      ))}
                      {t.styles.length > 3 && (
                        <span className="text-[11px] text-neutral-400 px-1">+{t.styles.length - 3}</span>
                      )}
                    </div>
                  </div>
                </TrackedProfileLink>
              ))}
            </div>
          </section>
        )}

        {academias.length === 0 && (
          <div className="text-center py-24 text-neutral-400 animate-fade-in">
            <p className="text-5xl mb-4 animate-pop">🏛️</p>
            <p className="text-[16px]">{t('directories.academies.empty')}</p>
          </div>
        )}

        <div className="mt-16 bg-neutral-50 rounded-2xl border border-neutral-200 p-8 sm:p-10 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div>
            <h3 className="text-xl font-bold text-neutral-900 mb-1">{t('directories.academies.ctaTitle')}</h3>
            <p className="text-neutral-600 text-sm">{t('directories.academies.ctaDescription')}</p>
          </div>
          <Link href="/academias/unete" className="btn-dark whitespace-nowrap text-sm px-6 py-3 shrink-0">
            {t('directories.academies.ctaButton')}
          </Link>
        </div>
      </div>
      <Footer />
    </div>
  );
}
