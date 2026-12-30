// lib/ai/filterParams.ts
//
// Filtros interpretados por la IA <-> parámetros de URL de /resultados.
// Cuando el usuario quita un chip, la página se recarga con r=1 más los
// filtros que quedan: así searchClassesWithAi se salta a Gemini y respeta
// exactamente lo que se ve en pantalla (incluso si ya no queda ningún filtro).
import type { AppLocale } from '@/i18n/routing';
import { translateStyleName } from '@/lib/i18n/catalog';
import type { StyleTranslations } from '@/lib/types';
import { normalizeAiLocale } from './locale';
import { classSearchIntent, isClassType, normalizeText } from '@/lib/search/normalize';
import { typeLabel, requirementsLabel, matchesTypeTag } from './classLabels';
import type { AiSearchFilters } from './types';

type RawParams = Record<string, string | string[] | undefined>;

export type FilterChipKind =
  | 'style' | 'district' | 'city' | 'price' | 'days'
  | 'type' | 'noRequirements' | 'time' | 'modality' | 'level' | 'age' | 'tag';

export interface FilterChip {
  kind: FilterChipKind;
  label: string;
  /** Solo para kind === 'tag': el valor exacto a quitar. */
  value?: string;
}

const DAY_LABELS_BY_LOCALE: Record<AppLocale, readonly string[]> = {
  es: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  pt: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'],
};

const TIME_LABELS_BY_LOCALE: Record<
  AppLocale,
  Record<NonNullable<AiSearchFilters['timeOfDay']>, string>
> = {
  es: { morning: 'Mañana', afternoon: 'Tarde', evening: 'Noche', night: 'Noche' },
  en: { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' },
  pt: { morning: 'Manhã', afternoon: 'Tarde', evening: 'Noite', night: 'Noite' },
};

const VALID_TIME_KEYS = new Set(['morning', 'afternoon', 'evening', 'night']);
const MODALITIES = ['Presencial', 'Online'] as const;
const MAX_TEXT = 60;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function text(v: string | string[] | undefined): string | undefined {
  const s = first(v)?.trim().slice(0, MAX_TEXT);
  return s ? s : undefined;
}

export function parseFilterParams(params: RawParams): {
  filters: AiSearchFilters;
  tags: string[];
  refined: boolean;
} {
  const filters: AiSearchFilters = {};

  const style = text(params.style);
  if (style) filters.style = style;
  const district = text(params.district);
  if (district) filters.district = district;
  const city = text(params.fcity);
  if (city) filters.city = city;

  const price = Number(first(params.price));
  if (Number.isFinite(price) && price > 0) filters.maxPrice = price;

  const days = (first(params.days) ?? '')
    .split(',')
    .map(d => d.trim())
    .filter(d => /^[0-6]$/.test(d))
    .map(Number);
  if (days.length > 0) filters.daysOfWeek = days;

  const type = first(params.type);
  if (isClassType(type)) filters.type = type;
  if (first(params.noRequirements) === '1') filters.noRequirements = true;
  const modality = first(params.modality);
  if (MODALITIES.includes(modality as (typeof MODALITIES)[number])) {
    filters.modality = modality as AiSearchFilters['modality'];
  }
  const level = text(params.level);
  if (level) {
    const l = normalizeText(level);
    if (!isAgeLikeTerm(l)) {
      filters.level = level;
    }
  }
  const age = text(params.age);
  if (age) filters.ageGroup = age;

  const time = first(params.time);
  if (time && VALID_TIME_KEYS.has(time)) filters.timeOfDay = time as AiSearchFilters['timeOfDay'];

  const tags = (first(params.tags) ?? '')
    .split(',')
    .map(t => t.trim().slice(0, MAX_TEXT))
    .filter(Boolean);

  return { filters, tags, refined: first(params.r) === '1' };
}

export function buildRefinementHref(
  query: string,
  city: string | undefined,
  filters: AiSearchFilters,
  tags: string[],
): string {
  const p = new URLSearchParams({ q: query });
  if (city) p.set('city', city);
  p.set('r', '1');
  if (filters.style) p.set('style', filters.style);
  if (filters.district) p.set('district', filters.district);
  if (filters.city) p.set('fcity', filters.city);
  if (filters.maxPrice) p.set('price', String(filters.maxPrice));
  if (filters.daysOfWeek?.length) p.set('days', filters.daysOfWeek.join(','));
  if (filters.timeOfDay) p.set('time', filters.timeOfDay);
  if (filters.type) p.set('type', filters.type);
  if (filters.noRequirements) p.set('noRequirements', '1');
  if (filters.modality) p.set('modality', filters.modality);
  if (filters.level) p.set('level', filters.level);
  if (filters.ageGroup) p.set('age', filters.ageGroup);
  if (tags.length) p.set('tags', tags.join(','));
  return `/resultados?${p.toString()}`;
}

function isBeginnerTerm(norm: string): boolean {
  return (
    norm.includes('principiante') ||
    norm.includes('desde cero') ||
    norm.includes('iniciacion') ||
    norm.includes('sin experiencia') ||
    norm.includes('basico') ||
    norm.includes('beginner') ||
    norm.includes('from scratch') ||
    norm.includes('no experience') ||
    norm.includes('basic') ||
    norm.includes('iniciante') ||
    norm.includes('do zero') ||
    norm.includes('sem experiencia')
  );
}

function isIntermediateTerm(norm: string): boolean {
  return norm.includes('intermedio') || norm.includes('intermediate') || norm.includes('intermediario');
}

function isAdvancedTerm(norm: string): boolean {
  return norm.includes('avanzado') || norm.includes('advanced') || norm.includes('avancado');
}

function isAdultTerm(norm: string): boolean {
  return norm.includes('adult') || norm.includes('+18') || norm.includes('mayor') || norm.includes('maior');
}

function isAgeLikeTerm(norm: string): boolean {
  return (
    norm.includes('adult') ||
    /\bnin[oa]s?\b/.test(norm) ||
    /\bkids?\b/.test(norm) ||
    /\bchild(?:ren)?\b/.test(norm) ||
    /\bcriancas?\b/.test(norm) ||
    /\bchibolos?\b/.test(norm)
  );
}

function isKidsTerm(norm: string): boolean {
  return (
    /\bnin[oa]s?\b/.test(norm) ||
    /\bkids?\b/.test(norm) ||
    /\bchild(?:ren)?\b/.test(norm) ||
    /\bcriancas?\b/.test(norm) ||
    /\bchibolos?\b/.test(norm) ||
    /\bpeque(?:s|n[oa]s?)?\b/.test(norm) ||
    /\binfantil(?:es)?\b/.test(norm)
  );
}

function isMorningTag(norm: string): boolean {
  return (
    norm === 'manana' ||
    norm === 'mananas' ||
    norm.includes('horario manana') ||
    /\b(?:por|en|de)\s+la\s+manana\b/.test(norm) ||
    /\bmornings?\b/.test(norm) ||
    /^manhas?$/.test(norm) ||
    /\b(?:de|pela|na|da)\s+manha\b/.test(norm) ||
    /\bmanhas\b/.test(norm)
  );
}

function isAfternoonTag(norm: string): boolean {
  return (
    norm === 'tarde' ||
    norm === 'tardes' ||
    norm.includes('horario tarde') ||
    norm.includes('por la tarde') ||
    norm.includes('afternoon') ||
    norm.includes('vespertin')
  );
}

function isEveningTag(norm: string): boolean {
  return (
    norm === 'noche' ||
    norm === 'noches' ||
    norm.includes('horario nocturno') ||
    norm.includes('post-trabajo') ||
    norm.includes('post trabajo') ||
    norm.includes('after office') ||
    norm.includes('after work') ||
    norm.includes('after-work') ||
    norm.includes('evening') ||
    norm.includes('night') ||
    norm.includes('noite') ||
    norm.includes('noturn') ||
    norm.includes('pos-trabalho') ||
    norm.includes('depois do trabalho')
  );
}

function isPresencialTerm(norm: string): boolean {
  return norm.includes('presencial') || norm.includes('in-person') || norm.includes('in person');
}

function isOnlineTerm(norm: string): boolean {
  return norm.includes('online') || norm.includes('virtual');
}

function formatPriceChip(maxPrice: number, locale: AppLocale): string {
  switch (locale) {
    case 'en':
      return `Up to PEN ${maxPrice}`;
    case 'pt':
      return `Até PEN ${maxPrice}`;
    default:
      return `Hasta PEN ${maxPrice}`;
  }
}

function formatModalityChip(modality: NonNullable<AiSearchFilters['modality']>, locale: AppLocale): string {
  if (modality === 'Online') return 'Online';
  return locale === 'en' ? 'In-person' : 'Presencial';
}

function formatLevelChip(level: string, locale: AppLocale): string {
  if (locale === 'es') return level;
  const norm = normalizeText(level);
  if (norm.includes('todos') || /\ball\b/.test(norm)) {
    return locale === 'en' ? 'All levels' : 'Todos os níveis';
  }
  if (isBeginnerTerm(norm)) return locale === 'en' ? 'Beginner' : 'Iniciante';
  if (isIntermediateTerm(norm)) return locale === 'en' ? 'Intermediate' : 'Intermediário';
  if (isAdvancedTerm(norm)) return locale === 'en' ? 'Advanced' : 'Avançado';
  return level;
}

function formatAgeChip(ageGroup: string, locale: AppLocale): string {
  if (locale === 'es') return ageGroup;
  const norm = normalizeText(ageGroup);
  if (isKidsTerm(norm)) return locale === 'en' ? 'Kids' : 'Crianças';
  if (isAdultTerm(norm)) return locale === 'en' ? 'Adults' : 'Adultos';
  if (norm.includes('todos') || norm.includes('apto')) {
    return locale === 'en' ? 'All ages' : 'Todas as idades';
  }
  return ageGroup;
}

export function isTagRedundantWithFilter(
  tag: string,
  filters: AiSearchFilters,
  styleTranslations?: Record<string, StyleTranslations>,
): boolean {
  const normTag = normalizeText(tag);
  if (!normTag) return true;

  const intent = classSearchIntent(normTag);
  if (filters.type && matchesTypeTag(normTag, filters.type, intent.type)) return true;
  if (filters.noRequirements && intent.noRequirements) return true;

  // 1. Estilo
  if (filters.style) {
    const candidateStyles = new Set<string>([normalizeText(filters.style)]);
    const translations = styleTranslations?.[filters.style];
    if (translations) {
      for (const val of Object.values(translations)) {
        if (val) candidateStyles.add(normalizeText(val));
      }
    }
    for (const normStyle of candidateStyles) {
      if (
        normTag === normStyle ||
        normTag === `clases de ${normStyle}` ||
        normTag === `${normStyle} classes` ||
        normTag === `aulas de ${normStyle}`
      ) {
        return true;
      }
    }
  }

  // 2. Distrito
  if (filters.district) {
    const normDist = normalizeText(filters.district);
    if (normTag === normDist) {
      return true;
    }
  }

  // 3. Ciudad
  if (filters.city) {
    const normCity = normalizeText(filters.city);
    if (normTag === normCity) {
      return true;
    }
  }

  // 4. Modalidad
  if (filters.modality) {
    const normMod = normalizeText(filters.modality);
    if (
      normTag === normMod ||
      (isPresencialTerm(normMod) && isPresencialTerm(normTag)) ||
      (isOnlineTerm(normMod) && isOnlineTerm(normTag))
    ) {
      return true;
    }
  }

  // 5. Nivel
  if (filters.level) {
    const normLevel = normalizeText(filters.level);
    if (normTag === normLevel) {
      return true;
    }
    if (isBeginnerTerm(normLevel) && isBeginnerTerm(normTag)) {
      return true;
    } else if (isIntermediateTerm(normLevel) && isIntermediateTerm(normTag)) {
      return true;
    } else if (isAdvancedTerm(normLevel) && isAdvancedTerm(normTag)) {
      return true;
    }
  }

  // 6. Grupo etario
  if (filters.ageGroup) {
    const normAge = normalizeText(filters.ageGroup);
    if (normTag === normAge) {
      return true;
    }
    if (isAdultTerm(normAge) && isAdultTerm(normTag)) {
      return true;
    }
    if (isKidsTerm(normAge) && isKidsTerm(normTag)) {
      return true;
    }
  }

  // 7. Horario
  if (filters.timeOfDay) {
    if (filters.timeOfDay === 'morning' && isMorningTag(normTag)) {
      return true;
    } else if (filters.timeOfDay === 'afternoon' && isAfternoonTag(normTag)) {
      return true;
    } else if ((filters.timeOfDay === 'evening' || filters.timeOfDay === 'night') && isEveningTag(normTag)) {
      return true;
    }
  }

  return false;
}

const DAY_SYNONYM_GROUPS = [
  ['lun', 'lunes', 'mon', 'monday', 'mondays', 'seg', 'segunda', 'segundas'],
  ['mar', 'martes', 'tue', 'tuesday', 'tuesdays', 'ter', 'terca', 'tercas'],
  ['mie', 'miercoles', 'wed', 'wednesday', 'wednesdays', 'qua', 'quarta', 'quartas'],
  ['jue', 'jueves', 'thu', 'thursday', 'thursdays', 'qui', 'quinta', 'quintas'],
  ['vie', 'viernes', 'fri', 'friday', 'fridays', 'sex', 'sexta', 'sextas'],
  ['sab', 'sabado', 'sabados', 'sat', 'saturday', 'saturdays'],
  ['dom', 'domingo', 'domingos', 'sun', 'sunday', 'sundays'],
] as const;

const DAY_SYNONYM_REGEXES = DAY_SYNONYM_GROUPS.map(
  group => new RegExp(`\\b(?:${group.join('|')})\\b`),
);

function isTagRelatedToChip(tag: string, chip: FilterChip): boolean {
  const normTag = normalizeText(tag);
  const normLabel = normalizeText(chip.label);
  if (!normTag) return true;
  if (normTag === normLabel || (chip.value && normTag === normalizeText(chip.value))) return true;

  switch (chip.kind) {
    case 'type':
      return Boolean(chip.value && isClassType(chip.value) && matchesTypeTag(normTag, chip.value, classSearchIntent(normTag).type));
    case 'noRequirements':
      return classSearchIntent(normTag).noRequirements;
    case 'age':
      if (isAdultTerm(normLabel)) return isAdultTerm(normTag);
      if (isKidsTerm(normLabel)) return isKidsTerm(normTag);
      return false;

    case 'level':
      if (isBeginnerTerm(normLabel)) return isBeginnerTerm(normTag);
      if (isIntermediateTerm(normLabel)) return isIntermediateTerm(normTag);
      if (isAdvancedTerm(normLabel)) return isAdvancedTerm(normTag);
      return false;

    case 'time':
      if (isMorningTag(normLabel)) return isMorningTag(normTag);
      if (isAfternoonTag(normLabel)) return isAfternoonTag(normTag);
      if (isEveningTag(normLabel)) return isEveningTag(normTag);
      return false;

    case 'days': {
      const labelTokens = normLabel.split(/[\s,]+/).filter(Boolean);
      return DAY_SYNONYM_GROUPS.some((group, idx) => {
        const list = group as readonly string[];
        return labelTokens.some(tok => list.includes(tok)) && DAY_SYNONYM_REGEXES[idx].test(normTag);
      });
    }

    case 'style':
    case 'district':
    case 'city': {
      const candidates = [normLabel];
      if (chip.value) {
        const normVal = normalizeText(chip.value);
        if (normVal && normVal !== normLabel) candidates.push(normVal);
      }
      return candidates.some(
        c =>
          normTag === c ||
          normTag === `clases de ${c}` ||
          normTag === `${c} classes` ||
          normTag === `aulas de ${c}`,
      );
    }

    case 'modality':
      return (
        normTag === normLabel ||
        (isPresencialTerm(normLabel) && isPresencialTerm(normTag)) ||
        (isOnlineTerm(normLabel) && isOnlineTerm(normTag))
      );

    default:
      return false;
  }
}

export function buildFilterChips(
  filters: AiSearchFilters,
  tags: string[],
  locale?: AppLocale,
  styleTranslations?: Record<string, StyleTranslations>,
): FilterChip[] {
  const activeLocale = normalizeAiLocale(locale);
  const dayLabels = DAY_LABELS_BY_LOCALE[activeLocale];
  const timeLabels = TIME_LABELS_BY_LOCALE[activeLocale];
  const chips: FilterChip[] = [];
  const seenLabels = new Set<string>();

  const addChip = (chip: FilterChip) => {
    const key = normalizeText(chip.label);
    if (!key || seenLabels.has(key)) return;
    seenLabels.add(key);
    chips.push(chip);
  };

  if (filters.style) {
    const localizedStyle = translateStyleName(
      { name: filters.style, translations: styleTranslations?.[filters.style] },
      activeLocale,
    );
    addChip({ kind: 'style', label: localizedStyle, value: filters.style });
  }
  if (filters.type) addChip({ kind: 'type', label: typeLabel(filters.type, activeLocale), value: filters.type });
  if (filters.noRequirements) addChip({ kind: 'noRequirements', label: requirementsLabel[activeLocale] });
  if (filters.district) addChip({ kind: 'district', label: filters.district });
  if (filters.city) addChip({ kind: 'city', label: filters.city });
  if (filters.maxPrice) addChip({ kind: 'price', label: formatPriceChip(filters.maxPrice, activeLocale) });
  if (filters.daysOfWeek?.length) {
    const label = [...filters.daysOfWeek].sort((a, b) => a - b).map(d => dayLabels[d]).join(', ');
    addChip({ kind: 'days', label });
  }
  if (filters.timeOfDay) addChip({ kind: 'time', label: timeLabels[filters.timeOfDay] });
  if (filters.modality) addChip({ kind: 'modality', label: formatModalityChip(filters.modality, activeLocale) });
  if (filters.level) {
    const l = normalizeText(filters.level);
    if (!isAgeLikeTerm(l)) {
      addChip({ kind: 'level', label: formatLevelChip(filters.level, activeLocale) });
    }
  }
  if (filters.ageGroup) addChip({ kind: 'age', label: formatAgeChip(filters.ageGroup, activeLocale) });

  for (const tag of tags) {
    const trimmed = tag.trim();
    if (!trimmed) continue;
    if (isTagRedundantWithFilter(trimmed, filters, styleTranslations)) continue;
    addChip({ kind: 'tag', label: trimmed, value: trimmed });
  }

  return chips;
}

const KIND_TO_FILTER_KEYS: Record<Exclude<FilterChipKind, 'tag'>, (keyof AiSearchFilters)[]> = {
  style: ['style'],
  district: ['district'],
  city: ['city'],
  price: ['maxPrice'],
  days: ['daysOfWeek'],
  time: ['timeOfDay'],
  type: ['type'],
  noRequirements: ['noRequirements'],
  modality: ['modality'],
  level: ['level'],
  age: ['ageGroup'],
};

export function removeChip(
  filters: AiSearchFilters,
  tags: string[],
  chip: FilterChip,
): { filters: AiSearchFilters; tags: string[] } {
  if (chip.kind === 'tag') {
    const target = normalizeText(chip.value || chip.label);
    return { filters: { ...filters }, tags: tags.filter(t => normalizeText(t) !== target) };
  }
  const next = { ...filters };
  for (const key of KIND_TO_FILTER_KEYS[chip.kind]) delete next[key];

  if (chip.kind === 'age' && next.level) {
    const l = normalizeText(next.level);
    if (isAgeLikeTerm(l)) {
      delete next.level;
    }
  }

  // Limpiar cualquier tag que esté directamente relacionado con el chip eliminado
  const remainingTags = tags.filter(t => !isTagRelatedToChip(t, chip));

  return { filters: next, tags: remainingTags };
}
