'use client';
import Image from 'next/image';
import { useMessages, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ChevronLeft } from 'lucide-react';
import ClassBrowser from '@/components/ClassBrowser';
import { translateStyleName } from '@/lib/i18n/catalog';
import { STYLE_IMAGES, FALLBACK_CATEGORY_IMAGES } from '@/lib/catalog/styleImages';
import type { DanceClass, DbDanceStyle } from '@/lib/types';
import type { LocationOption } from '@/lib/catalog/queries';

export default function CategoriaDetailContent({
  style,
  initialClasses,
  levels = [],
  countries = [],
  locationOptions = [],
  fallbackLocation,
}: {
  style: DbDanceStyle;
  initialClasses: DanceClass[];
  levels?: string[];
  countries?: string[];
  locationOptions?: LocationOption[];
  fallbackLocation?: { lat: number; lng: number } | null;
}) {
  const t = useTranslations('catalog');
  const messages = useMessages() as Record<string, unknown>;
  const displayStyle = translateStyleName(messages, style.name, style.slug);
  const heroImage = STYLE_IMAGES[style.slug] ?? FALLBACK_CATEGORY_IMAGES[0];

  return (
    <ClassBrowser
      baseUrl={`/categorias/${style.slug}`}
      initialClasses={initialClasses}
      includeStyles={false}
      levels={levels}
      countries={countries}
      locationOptions={locationOptions}
      fallbackLocation={fallbackLocation}
      searchPlaceholder={t('categories.detailSearchPlaceholder', { style: displayStyle })}
      renderResultsCount={count => (
        <><span className="font-bold text-neutral-900">{count}</span> {t('categories.detailResultsCount', { count, style: displayStyle })}</>
      )}
      emptyText={t('categories.detailEmpty', { style: displayStyle })}
      listName="categorias_grid"
      topSlot={
        <div className="relative h-48 sm:h-56 overflow-hidden">
          <Image src={heroImage} alt="" aria-hidden="true" fill sizes="100vw" className="object-cover" priority />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10" />
          <div className="relative z-10 h-full max-w-[1200px] mx-auto px-6 flex flex-col justify-end pb-6">
            <Link href="/categorias" className="inline-flex items-center gap-1 text-white/80 text-[13px] font-medium mb-2 hover:text-white transition-colors w-fit">
              <ChevronLeft className="w-3.5 h-3.5" /> {t('categories.backToCategories')}
            </Link>
            <h1 className="text-[32px] sm:text-[40px] font-black tracking-tight text-white leading-none">{displayStyle}</h1>
          </div>
        </div>
      }
    />
  );
}
