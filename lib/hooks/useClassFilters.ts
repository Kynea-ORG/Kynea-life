'use client';
import { useState, useRef, useCallback, useEffect, useTransition } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/navigation';
import { EMPTY_FILTERS, TODAY_TAG, type Filters } from '@/components/FilterPanel';
import { searchKeywords, matchesAllKeywords } from '@/lib/search/normalize';
import type { DanceClass } from '@/lib/types';

const WEEKDAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isStartingToday(cls: DanceClass, today: string): boolean {
  return cls.startDate === today;
}

// Recurring (weekly) classes whose weekday is today, but only once they've
// actually started — a future 'mensual' class shouldn't show up under 'Hoy'
// just because its weekly slot lands on today's weekday.
function isRecurringToday(cls: DanceClass, today: string): boolean {
  if (cls.recurrence !== 'mensual') return false;
  if (!cls.startDate || cls.startDate > today) return false;
  if (cls.endDate && cls.endDate < today) return false;
  const weekday = WEEKDAY_NAMES[new Date(`${today}T12:00:00`).getDay()];
  return cls.timeSlots.some(s => s.days.includes(weekday));
}

function matchesPriceMax(cls: DanceClass, priceMax: number): boolean {
  const free = cls.priceType === 'Gratis' || cls.price === 0;
  if (free) return true;
  const p = cls.offerPrice ?? cls.price;
  return p <= priceMax;
}

function matchesTimeOfDay(cls: DanceClass, bucket: string): boolean {
  return cls.timeSlots.some(s => {
    const hour = parseInt(s.startTime.split(':')[0], 10);
    if (Number.isNaN(hour)) return false;
    if (bucket.startsWith('Mañana')) return hour >= 6 && hour < 12;
    if (bucket.startsWith('Tarde'))  return hour >= 12 && hour < 18;
    if (bucket.startsWith('Noche'))  return hour >= 18 && hour <= 23;
    return false;
  });
}

function buildSearchParams(query: string, filters: Filters, includeStyles: boolean, vista?: string | null): URLSearchParams {
  const p = new URLSearchParams();
  if (query) p.set('q', query);
  if (includeStyles) filters.styles.forEach(s => p.append('style', s));
  filters.levels.forEach(l => p.append('level', l));
  filters.modalities.forEach(m => p.append('modality', m));
  filters.types.forEach(t => p.append('type', t));
  filters.days.forEach(d => p.append('day', d));
  if (filters.city)      p.set('city', filters.city);
  if (filters.country)   p.set('country', filters.country);
  if (filters.district)  p.set('district', filters.district);
  if (filters.withSpots) p.set('spots', '1');
  if (filters.withWomenTeachers) p.set('profesoras', '1');
  if (vista)             p.set('vista', vista);
  return p;
}

function initFiltersFromUrl(sp: ReturnType<typeof useSearchParams>, includeStyles: boolean): Filters {
  return {
    ...EMPTY_FILTERS,
    styles:     includeStyles ? sp.getAll('style') : [],
    levels:     sp.getAll('level'),
    modalities: sp.getAll('modality'),
    types:      sp.getAll('type'),
    days:       sp.getAll('day'),
    city:       sp.get('city') || '',
    country:    sp.get('country') || '',
    district:   sp.get('district') || '',
    withSpots:  sp.get('spots') === '1',
    withWomenTeachers: sp.get('profesoras') === '1',
    // priceMax and timesOfDay are client-only: not in URL
  };
}

interface UseClassFiltersOptions {
  initialClasses: DanceClass[];
  baseUrl: string;
  /** Whether the style dimension is selectable here (hidden on a category-locked page, whose classes are already server-filtered to one style). */
  includeStyles: boolean;
}

/**
 * Shared filter/URL-sync/client-filtering behavior behind both the general
 * /clases browser and the style-locked /categorias/[slug] browser — only
 * `includeStyles` and `baseUrl` differ between the two call sites.
 */
export function useClassFilters({ initialClasses, baseUrl, includeStyles }: UseClassFiltersOptions) {
  const router = useRouter();
  const sp = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [query, setQuery] = useState(sp.get('q') || '');
  const [filters, setFilters] = useState<Filters>(() => initFiltersFromUrl(sp, includeStyles));

  const queryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestFilters = useRef(filters);
  useEffect(() => {
    latestFilters.current = filters;
  }, [filters]);

  const pushUrl = useCallback((q: string, f: Filters) => {
    const vista = sp.get('vista');
    const params = buildSearchParams(q, f, includeStyles, vista);
    const qs = params.toString();
    startTransition(() => {
      router.replace(`${baseUrl}${qs ? '?' + qs : ''}`, { scroll: false });
    });
  }, [router, baseUrl, includeStyles, sp]);

  const handleFiltersChange = (newFilters: Filters) => {
    setFilters(newFilters);
    pushUrl(query, newFilters);
  };

  const handleQueryChange = (q: string) => {
    setQuery(q);
    if (queryTimerRef.current) clearTimeout(queryTimerRef.current);
    queryTimerRef.current = setTimeout(() => {
      pushUrl(q, latestFilters.current);
    }, 400);
  };

  const handleClearAll = () => {
    // Cancel any pending debounced pushUrl from a query edit — otherwise it
    // fires after this and overwrites the just-cleared URL with the stale query.
    if (queryTimerRef.current) clearTimeout(queryTimerRef.current);
    setFilters(EMPTY_FILTERS);
    setQuery('');
    const vista = sp.get('vista');
    const qs = vista ? `?vista=${vista}` : '';
    startTransition(() => {
      router.replace(`${baseUrl}${qs}`, { scroll: false });
    });
  };

  // Server pre-filters by the dimensions it can resolve in a query
  // (styles/levels/days/city/modalities/types/withSpots/query). Client
  // applies priceMax + timesOfDay on top, plus the other dims again for
  // instant feedback while the server re-fetch is in progress.
  let results = initialClasses.filter(cls => {
    if (query) {
      // Misma regla que el server (lib/classes/queries.ts): cada palabra de
      // la búsqueda debe aparecer en ALGÚN lado — así "salsa miraflores" no
      // deja pasar una clase que solo coincide en una de las dos, y una
      // frase natural como "clases de salsa" no muestra "0 clases" acá
      // mientras se espera el refetch del server, que ya la entiende igual.
      const keywords = searchKeywords(query);
      const secondaryStyleNames = (cls.secondaryStyles ?? []).map(s => s.name).join(' ');
      const haystack = `${cls.title} ${cls.style} ${secondaryStyleNames} ${cls.teacher.name} ${cls.city} ${cls.district}`;
      if (!matchesAllKeywords(keywords, haystack)) return false;
    }
    if (filters.styles.length) {
      const classStyles = [cls.style, ...(cls.secondaryStyles ?? []).map(s => s.name)];
      if (!classStyles.some(s => filters.styles.includes(s))) return false;
    }
    if (filters.levels.length && !filters.levels.includes(cls.level)) return false;
    if (filters.modalities.length && !filters.modalities.includes(cls.modality)) return false;
    if (filters.types.length && !filters.types.includes(cls.type)) return false;
    if (filters.withSpots && ((cls.availableSpots ?? 0) === 0)) return false;
    if (filters.priceMax !== null && !matchesPriceMax(cls, filters.priceMax)) return false;
    if (filters.timesOfDay.length && !filters.timesOfDay.some(t => matchesTimeOfDay(cls, t))) return false;
    if (filters.days.includes(TODAY_TAG)) {
      const today = todayIso();
      if (!isStartingToday(cls, today) && !isRecurringToday(cls, today)) return false;
    } else if (filters.days.length) {
      const classdays = cls.timeSlots.flatMap(s => s.days);
      if (!filters.days.some(d => classdays.includes(d))) return false;
    }
    if (filters.city) {
      const normCity = filters.city.toLowerCase().replace(/provincia de | province/g, '').trim();
      if (!(cls.city || '').toLowerCase().includes(normCity)) return false;
    }
    if (filters.country && cls.countryCode !== filters.country) return false;
    if (filters.district) {
      const normDist = filters.district.toLowerCase().trim();
      const clsDist = (cls.district || '').toLowerCase().trim();
      const isSurco =
        (normDist === 'santiago de surco' || normDist === 'surco') &&
        (clsDist === 'santiago de surco' || clsDist === 'surco');
      if (clsDist !== normDist && !isSurco) return false;
    }
    return true;
  });

  // 'Hoy' has a two-tier priority: classes starting today first, then
  // already-started recurring classes whose weekly slot lands on today.
  if (filters.days.includes(TODAY_TAG)) {
    const today = todayIso();
    results = [...results].sort(
      (a, b) => Number(!isStartingToday(a, today)) - Number(!isStartingToday(b, today))
    );
  }

  const activeCount =
    filters.styles.length + filters.levels.length + filters.days.length +
    filters.timesOfDay.length + filters.modalities.length + (filters.priceMax !== null ? 1 : 0) +
    filters.types.length + (filters.withSpots ? 1 : 0) + (filters.city || filters.district ? 1 : 0) +
    (filters.withWomenTeachers ? 1 : 0) + (filters.country ? 1 : 0) + (query ? 1 : 0);

  return { query, filters, isPending, results, activeCount, handleQueryChange, handleFiltersChange, handleClearAll };
}
