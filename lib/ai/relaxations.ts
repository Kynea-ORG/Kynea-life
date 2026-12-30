// lib/ai/relaxations.ts
//
// Estado vacío guiado: cuando una búsqueda no devuelve clases, calcula qué
// pasaría al quitar cada filtro (o la ciudad) y propone solo las opciones que
// de verdad tienen resultados, con la cantidad exacta.
import type { AppLocale } from '@/i18n/routing';
import type { StyleTranslations } from '@/lib/types';
import { within } from './budget';
import { buildFilterChips, buildRefinementHref, removeChip } from './filterParams';
import type { AiSearchFilters } from './types';

export interface Relaxation {
  kind: 'filter' | 'city';
  /** Lo que se quita: "Sáb", "Barranco", "Lima"… */
  label: string;
  count: number;
  href: string;
}

type SearchCount = (opts: { city?: string; filters: AiSearchFilters; tags: string[] }) => Promise<number>;

export async function findRelaxations({
  query, city, filters, tags, search, max = 3, locale, styleTranslations, budgetMs = 200,
}: {
  query: string;
  city?: string;
  filters: AiSearchFilters;
  tags: string[];
  search: SearchCount;
  max?: number;
  budgetMs?: number;
  locale?: AppLocale;
  styleTranslations?: Record<string, StyleTranslations>;
}): Promise<Relaxation[]> {
  if (budgetMs <= 0) return [];
  const candidates: { kind: Relaxation['kind']; label: string; city?: string; filters: AiSearchFilters; tags: string[] }[] =
    buildFilterChips(filters, tags, locale, styleTranslations).map(chip => {
      const next = removeChip(filters, tags, chip);
      const kind: Relaxation['kind'] = chip.kind === 'city' ? 'city' : 'filter';
      return { kind, label: chip.label, city: chip.kind === 'city' ? undefined : city, ...next };
    });

  if (city && !candidates.some(c => c.kind === 'city' && c.label.toLowerCase() === city.toLowerCase())) {
    candidates.push({ kind: 'city', label: city, city: undefined, filters, tags });
  }

  const counted = await Promise.all(
    candidates.map(async c => {
      const count = await within(
        Promise.resolve().then(() => search({ city: c.city, filters: c.filters, tags: c.tags })), budgetMs, 0,
      );
      return { ...c, count };
    }),
  );

  return counted
    .filter(c => c.count > 0)
    // sort estable: a igual cantidad se conserva el orden de los chips
    .sort((a, b) => b.count - a.count)
    .slice(0, max)
    .map(c => ({
      kind: c.kind,
      label: c.label,
      count: c.count,
      href: buildRefinementHref(query, c.city, c.filters, c.tags),
    }));
}
