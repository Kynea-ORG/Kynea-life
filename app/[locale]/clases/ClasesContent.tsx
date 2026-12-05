'use client';
import { useTranslations } from 'next-intl';
import ClassBrowser from '@/components/ClassBrowser';
import type { DanceClass, Teacher } from '@/lib/types';
import type { LocationOption } from '@/lib/catalog/queries';

export default function ClasesContent({
  initialClasses,
  academias = [],
  danceStyles = [],
  levels = [],
  countries = [],
  locationOptions = [],
  fallbackLocation,
}: {
  initialClasses: DanceClass[];
  academias?: Teacher[];
  danceStyles?: string[];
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
    />
  );
}
