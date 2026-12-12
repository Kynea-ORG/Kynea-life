'use client';
import { useTranslations } from 'next-intl';
import ClassBrowser from '@/components/ClassBrowser';
import AdSlot from '@/components/ads/AdSlot';
import type { DanceClass, StyleTranslations, Teacher } from '@/lib/types';
import type { LocationOption } from '@/lib/catalog/queries';

export default function ClasesContent({
  initialClasses,
  academias = [],
  danceStyles = [],
  styleTranslations,
  levels = [],
  countries = [],
  locationOptions = [],
  fallbackLocation,
}: {
  initialClasses: DanceClass[];
  academias?: Teacher[];
  danceStyles?: string[];
  styleTranslations?: Record<string, StyleTranslations>;
  levels?: string[];
  countries?: string[];
  locationOptions?: LocationOption[];
  fallbackLocation?: { lat: number; lng: number } | null;
}) {
  const t = useTranslations('catalog');

  return (
    <ClassBrowser
      baseUrl="/clases"
      initialClasses={initialClasses}
      includeStyles
      danceStyles={danceStyles}
      styleTranslations={styleTranslations}
      levels={levels}
      countries={countries}
      searchPlaceholder={t('browser.searchPlaceholder')}
      renderResultsCount={count => (
        <><span className="font-bold text-neutral-900">{count}</span> {t('browser.availableCount', { count })}</>
      )}
      emptyText={t('browser.emptyText')}
      listName="clases_grid"
      enableMapView
      academias={academias}
      locationOptions={locationOptions}
      fallbackLocation={fallbackLocation}
      inFeedSlot={<AdSlot placement="clases_inline" className="my-4 md:my-2" />}
    />
  );
}
