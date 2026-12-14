// lib/search/catalogSignals.ts
//
// Lo que Kynea realmente tiene publicado, resumido para dos usos:
//  1. Sugerencias del buscador (placeholders y chips): solo se ofrece algo
//     que sabemos que devuelve resultados.
//  2. Contexto del prompt de Gemini: estilos, distritos y niveles reales.
//
// Las condiciones tipo "para niños", "post-trabajo" o "principiantes" se
// verifican con getValidClassBadges — la misma regla que usa la búsqueda
// para validar resultados — así una sugerencia y su resultado nunca discrepan.
import type { AppLocale } from '@/i18n/routing';
import { getValidClassBadges } from '@/lib/ai/badges';
import { generateDynamicDaySuggestions } from '@/lib/ai/gateway';
import { normalizeAiLocale } from '@/lib/ai/locale';
import { translateStyleName } from '@/lib/i18n/catalog';
import { getIntlLocale } from '@/lib/i18n/format';
import { createAdminClient } from '@/lib/supabase/admin';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DanceClass, StyleTranslations } from '@/lib/types';

export interface CatalogSignals {
  totalClasses: number;
  styles: { name: string; count: number }[];
  districts: { name: string; count: number }[];
  levels: string[];
  /** Estilo + distrito con clases de nivel inicial; el par más frecuente. */
  beginnerPair: { style: string; district: string } | null;
  /** Estilo más frecuente entre las clases de nivel inicial. */
  beginnerStyle: string | null;
  /** Estilo + distrito más frecuente en general. */
  topPair: { style: string; district: string } | null;
  hasWellness: boolean;
  hasEnergy: boolean;
  hasEvening: boolean;
  hasKids: boolean;
  hasKidsWeekend: boolean;
  hasSaturdayMorning: boolean;
  hasEconomic: boolean;
}

function stylesOf(c: DanceClass): string[] {
  return [
    ...new Set(
      [c.style, ...(c.secondaryStyles ?? []).map(s => s.name)]
        .map(s => s?.trim())
        .filter(Boolean),
    ),
  ];
}

function rank(counter: Map<string, number>): { name: string; count: number }[] {
  return [...counter.entries()]
    .map(([name, count]) => ({ name, count }))
    // Desempate por nombre para que el resultado sea determinista.
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function bump(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function topPairOf(classes: DanceClass[]): { style: string; district: string } | null {
  const pairs = new Map<string, number>();
  for (const c of classes) {
    const district = c.district?.trim();
    if (!district) continue;
    for (const style of stylesOf(c)) bump(pairs, `${style}\u0000${district}`);
  }
  const best = rank(pairs)[0];
  if (!best) return null;
  const [style, district] = best.name.split('\u0000');
  return { style, district };
}

function topStyleOf(classes: DanceClass[]): string | null {
  const counter = new Map<string, number>();
  for (const c of classes) for (const s of stylesOf(c)) bump(counter, s);
  return rank(counter)[0]?.name ?? null;
}

const passes = (c: DanceClass, badge: string) => getValidClassBadges(c, [badge]).length > 0;

export function computeCatalogSignals(classes: DanceClass[]): CatalogSignals {
  const styleCount = new Map<string, number>();
  const districtCount = new Map<string, number>();
  const levels = new Set<string>();

  for (const c of classes) {
    for (const s of stylesOf(c)) bump(styleCount, s);
    const d = c.district?.trim();
    if (d) bump(districtCount, d);
    const l = c.level?.trim();
    if (l) levels.add(l);
  }

  const beginners = classes.filter(c => passes(c, 'Para principiantes'));
  const kids = classes.filter(c => passes(c, 'Para niños'));

  return {
    totalClasses: classes.length,
    styles: rank(styleCount),
    districts: rank(districtCount),
    levels: [...levels].sort((a, b) => a.localeCompare(b)),
    beginnerPair: topPairOf(beginners),
    beginnerStyle: topStyleOf(beginners),
    topPair: topPairOf(classes),
    hasWellness: classes.some(c => passes(c, 'Desestresante')),
    hasEnergy: classes.some(c => passes(c, 'Energizante')),
    hasEvening: classes.some(c => passes(c, 'Post-trabajo')),
    hasKids: kids.length > 0,
    hasKidsWeekend: kids.some(c => passes(c, 'Fin de semana')),
    hasSaturdayMorning: classes.some(c => passes(c, 'Sábados') && passes(c, 'Mañanas')),
    hasEconomic: classes.some(c => passes(c, 'Económico')),
  };
}

export interface AiSuggestions {
  /** Textos que rotan en el input. El primero es el estático del primer paint. */
  placeholders: string[];
  /** Chips clicables: se envían tal cual como consulta. */
  quickPrompts: string[];
}

export const NEUTRAL_PLACEHOLDER = 'Cuéntame qué tienes en mente…';
export const MAX_QUICK_PROMPTS = 5;

export function getNeutralPlaceholder(locale: AppLocale = 'es'): string {
  switch (locale) {
    case 'en':
      return 'Tell me what you have in mind…';
    case 'pt':
      return 'Me conta o que você tem em mente…';
    default:
      return NEUTRAL_PLACEHOLDER;
  }
}

export function getTodayLimaDateStr(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(date);
}

export function getTodayWeekdayName(date: Date = new Date(), locale: AppLocale = 'es'): string {
  const formatter = new Intl.DateTimeFormat(getIntlLocale(locale), { weekday: 'long', timeZone: 'America/Lima' });
  const day = formatter.format(date);
  return day.charAt(0).toUpperCase() + day.slice(1);
}

export function getTomorrowWeekdayName(date: Date = new Date(), locale: AppLocale = 'es'): string {
  const tomorrow = new Date(date);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const formatter = new Intl.DateTimeFormat(getIntlLocale(locale), { weekday: 'long', timeZone: 'America/Lima' });
  const day = formatter.format(tomorrow);
  return day.charAt(0).toUpperCase() + day.slice(1);
}

export function getTodayLimaHour(date: Date = new Date()): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'America/Lima',
    });
    const hour = parseInt(formatter.format(date), 10);
    return isNaN(hour) ? date.getHours() : (hour === 24 ? 0 : hour);
  } catch {
    return date.getHours();
  }
}

export function getClassesForToday(classes: DanceClass[], dayName?: string): DanceClass[] {
  const targetDay = (dayName ?? getTodayWeekdayName()).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return classes.filter(c =>
    (c.timeSlots ?? []).some(slot =>
      slot.days?.some(d =>
        d.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === targetDay
      )
    )
  );
}

// Un prompt por tipo de intención, en orden de prioridad; se toman los
// primeros MAX_QUICK_PROMPTS que el catálogo respalde.
export function buildAiSuggestions(
  s: CatalogSignals,
  isTomorrow: boolean = false,
  targetDayName?: string,
  locale: AppLocale = 'es',
  styleTranslations?: Record<string, StyleTranslations>,
): AiSuggestions {
  const activeLocale = normalizeAiLocale(locale);
  const tStyle = (name: string) =>
    translateStyleName({ name, translations: styleTranslations?.[name] }, activeLocale);
  const quick: string[] = [];
  const place: string[] = [getNeutralPlaceholder(activeLocale)];

  if (activeLocale === 'en') {
    if (s.hasWellness) {
      quick.push('🧘 Unwind by dancing');
      place.push('I want to relieve stress by dancing…');
    } else if (s.hasEvening && !isTomorrow) {
      quick.push('🧘 Something for after work');
    }

    if (s.beginnerStyle) {
      quick.push(`💃 Learn ${tStyle(s.beginnerStyle)} from scratch`);
      place.push("I've never danced before, where do I start?");
    }
    if (s.beginnerPair) {
      place.push(`${tStyle(s.beginnerPair.style)} for beginners in ${s.beginnerPair.district}…`);
    }

    if (s.hasKids) {
      quick.push(s.hasKidsWeekend ? '👧 Weekend dance classes for kids' : '👧 Dance classes for kids');
      place.push('A dance class for my kids…');
    }

    if (s.topPair) {
      quick.push(
        isTomorrow && targetDayName
          ? `📍 Dance ${tStyle(s.topPair.style)} in ${s.topPair.district} tomorrow`
          : `📍 Dance ${tStyle(s.topPair.style)} in ${s.topPair.district}`
      );
    }

    if (s.hasEnergy) quick.push('⚡ Boost my energy dancing');

    if (s.hasEvening && !isTomorrow) place.push('Something for after work…');
    if (s.hasSaturdayMorning) place.push('Something on Saturday mornings…');
    if (s.hasEconomic) place.push('Something budget-friendly to start…');

    if (s.totalClasses > 0 && !quick.some(p => p.toLowerCase().includes('salsa') || p.toLowerCase().includes('bachata'))) {
      quick.push(isTomorrow && targetDayName ? `🕺 Salsa or bachata tomorrow (${targetDayName})` : '🕺 Salsa or bachata this weekend');
    }

    return {
      quickPrompts: quick.slice(0, MAX_QUICK_PROMPTS),
      placeholders: [...new Set(place)],
    };
  }

  if (activeLocale === 'pt') {
    if (s.hasWellness) {
      quick.push('🧘 Desestressar dançando');
      place.push('Quero aliviar o estresse dançando…');
    } else if (s.hasEvening && !isTomorrow) {
      quick.push('🧘 Algo para depois do trabalho');
    }

    if (s.beginnerStyle) {
      quick.push(`💃 Aprender ${tStyle(s.beginnerStyle)} do zero`);
      place.push('Nunca dancei antes, por onde começo?');
    }
    if (s.beginnerPair) {
      place.push(`${tStyle(s.beginnerPair.style)} para iniciantes em ${s.beginnerPair.district}…`);
    }

    if (s.hasKids) {
      quick.push(s.hasKidsWeekend ? '👧 Aulas para crianças no fim de semana' : '👧 Aulas de dança para crianças');
      place.push('Uma aula de dança para crianças…');
    }

    if (s.topPair) {
      quick.push(
        isTomorrow && targetDayName
          ? `📍 Dançar ${tStyle(s.topPair.style)} em ${s.topPair.district} amanhã`
          : `📍 Dançar ${tStyle(s.topPair.style)} em ${s.topPair.district}`
      );
    }

    if (s.hasEnergy) quick.push('⚡ Aumentar a energia dançando');

    if (s.hasEvening && !isTomorrow) place.push('Algo para depois do trabalho…');
    if (s.hasSaturdayMorning) place.push('Algo aos sábados de manhã…');
    if (s.hasEconomic) place.push('Algo econômico para começar…');

    if (s.totalClasses > 0 && !quick.some(p => p.toLowerCase().includes('salsa') || p.toLowerCase().includes('bachata'))) {
      quick.push(isTomorrow && targetDayName ? `🕺 Salsa ou bachata amanhã (${targetDayName.toLowerCase()})` : '🕺 Salsa ou bachata neste fim de semana');
    }

    return {
      quickPrompts: quick.slice(0, MAX_QUICK_PROMPTS),
      placeholders: [...new Set(place)],
    };
  }

  if (s.hasWellness) {
    quick.push('🧘 Desestresarme bailando');
    place.push('Quiero soltar el estrés bailando…');
  } else if (s.hasEvening && !isTomorrow) {
    quick.push('🧘 Algo para después del trabajo');
  }

  if (s.beginnerStyle) {
    quick.push(`💃 Aprender ${s.beginnerStyle} desde cero`);
    place.push('Nunca he bailado, ¿por dónde empiezo?');
  }
  if (s.beginnerPair) {
    place.push(`${s.beginnerPair.style} para principiantes en ${s.beginnerPair.district}…`);
  }

  if (s.hasKids) {
    quick.push(s.hasKidsWeekend ? '👧 Clases para mis niños el fin de semana' : '👧 Clases para mis niños');
    place.push('Una clase para mis niños…');
  }

  if (s.topPair) {
    if (isTomorrow && targetDayName) {
      quick.push(`📍 Bailar ${s.topPair.style} en ${s.topPair.district} mañana`);
    } else {
      quick.push(`📍 Bailar ${s.topPair.style} en ${s.topPair.district}`);
    }
  }

  if (s.hasEnergy) quick.push('⚡ Subir la energía bailando');

  if (s.hasEvening && !isTomorrow) place.push('Algo para después del trabajo…');
  if (s.hasSaturdayMorning) place.push('Algo los sábados en la mañana…');
  if (s.hasEconomic) place.push('Algo baratito para empezar…');

  if (s.totalClasses > 0 && !quick.some(p => p.toLowerCase().includes('salsa') || p.toLowerCase().includes('bachata'))) {
    quick.push(isTomorrow && targetDayName ? `🕺 Salsa o bachata mañana ${targetDayName.toLowerCase()}` : '🕺 Salsa o bachata este fin de semana');
  }

  return {
    quickPrompts: quick.slice(0, MAX_QUICK_PROMPTS),
    placeholders: [...new Set(place)],
  };
}

function isMissingLocaleColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    /column .*locale|could not find .*locale/i.test(error.message ?? '')
  );
}

/**
 * Consulta la base de datos para obtener las sugerencias cacheadas del día para una ciudad, hora e idioma.
 * Si la columna `locale` aún no existe en BD, degrada con seguridad:
 * - Para `'es'`, consulta la tabla sin filtro de `locale` (compatibilidad con esquema actual).
 * - Para `'en'` / `'pt'`, devuelve `null` para no servir sugerencias en español ni romper el flujo.
 */
export async function fetchDailySuggestionsFromDb(
  client?: SupabaseClient | null,
  dateStr: string = getTodayLimaDateStr(),
  city: string = 'Lima',
  hour: number = getTodayLimaHour(),
  locale: AppLocale = 'es'
): Promise<AiSuggestions | null> {
  const activeLocale = normalizeAiLocale(locale);
  try {
    const sb = client ?? createAdminClient();
    let { data, error } = await sb
      .from('daily_search_suggestions')
      .select('quick_prompts, placeholders')
      .eq('suggestion_date', dateStr)
      .eq('city', city)
      .eq('suggestion_hour', hour)
      .eq('locale', activeLocale)
      .maybeSingle();

    if (error && isMissingLocaleColumnError(error)) {
      if (activeLocale !== 'es') {
        return null;
      }
      const fallback = await sb
        .from('daily_search_suggestions')
        .select('quick_prompts, placeholders')
        .eq('suggestion_date', dateStr)
        .eq('city', city)
        .eq('suggestion_hour', hour)
        .maybeSingle();
      data = fallback.data;
      error = fallback.error;
    }

    if (error || !data) return null;

    const quick = Array.isArray(data.quick_prompts) ? (data.quick_prompts as string[]) : [];
    const placeholders = Array.isArray(data.placeholders) ? (data.placeholders as string[]) : [];

    if (quick.length === 0) return null;

    return {
      quickPrompts: quick.slice(0, MAX_QUICK_PROMPTS),
      placeholders: placeholders.length > 0 ? placeholders : [getNeutralPlaceholder(activeLocale)],
    };
  } catch {
    return null;
  }
}

/**
 * Guarda las sugerencias generadas del día en la base de datos de forma atómica.
 * Para locales distintos a `'es'`, intenta pasar `p_locale` si la RPC lo soporta;
 * si el esquema aún no tiene `locale`, no sobrescribe la fila en español ni falla.
 */
export async function saveDailySuggestionsToDb(
  suggestions: AiSuggestions,
  client?: SupabaseClient | null,
  dateStr: string = getTodayLimaDateStr(),
  weekday: string = getTodayWeekdayName(),
  city: string = 'Lima',
  hour: number = getTodayLimaHour(),
  locale: AppLocale = 'es'
): Promise<{ ok: boolean; error?: string }> {
  const activeLocale = normalizeAiLocale(locale);
  try {
    const sb = client ?? createAdminClient();
    const payload: Record<string, unknown> = {
      p_date: dateStr,
      p_weekday: weekday,
      p_quick_prompts: suggestions.quickPrompts,
      p_placeholders: suggestions.placeholders,
      p_city: city,
      p_hour: hour,
    };
    if (activeLocale !== 'es') {
      payload.p_locale = activeLocale;
    }
    const { error } = (await sb.rpc('save_daily_search_suggestions', payload)) ?? {};
    if (error) {
      const message = error.message ?? 'Error al guardar sugerencias diarias';
      console.error(`[catalogSignals] Error saving daily suggestions (${activeLocale}):`, error);
      return { ok: false, error: message };
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[catalogSignals] Error saving daily suggestions (${activeLocale}):`, err);
    return { ok: false, error: message };
  }
}

export interface CatalogSuggestionOptions {
  force?: boolean;
  city?: string;
  hour?: number;
  locale?: AppLocale;
  onSaveError?: (error: string) => void;
}

interface SuggestionContext {
  activeLocale: AppLocale;
  todayWeekdayEs: string;
  todayWeekdayLocalized: string;
  targetCity: string;
  targetHour: number;
  isTomorrow: boolean;
  targetWeekdayLocalized: string;
  signals: CatalogSignals;
  styleTranslationsMap: Record<string, StyleTranslations>;
  localizeStyle: (name: string) => string;
  realCombinations: string[];
  hasMorning: boolean;
  hasEvening: boolean;
}

/**
 * Resuelve el día/ciudad/idioma objetivo y resume el catálogo relevante.
 * Es puro (0 red, 0 IA): lo comparten la generación con LLM y el fallback
 * determinista que se sirve en el render.
 */
function resolveSuggestionContext(
  classes: DanceClass[],
  options?: CatalogSuggestionOptions,
): SuggestionContext {
  const activeLocale = normalizeAiLocale(options?.locale);
  const todayWeekdayEs = getTodayWeekdayName(new Date(), 'es');
  const todayWeekdayLocalized = getTodayWeekdayName(new Date(), activeLocale);
  const targetCity = options?.city?.trim() || 'Lima';
  const targetHour = options?.hour ?? getTodayLimaHour();

  // Sensibilidad Horaria: a partir de las 23:00 (11pm), los estudios cierran y el foco pasa a MAÑANA
  const isTomorrow = targetHour >= 23;
  const targetWeekdayEs = isTomorrow ? getTomorrowWeekdayName(new Date(), 'es') : todayWeekdayEs;
  const targetWeekdayLocalized = isTomorrow ? getTomorrowWeekdayName(new Date(), activeLocale) : todayWeekdayLocalized;

  // Filtrar clases según el día objetivo (hoy o mañana) y ciudad/modalidad
  const isOnlineBucket = targetCity === 'Online';
  const dayClasses = getClassesForToday(classes, targetWeekdayEs);

  // Si aún es hoy durante el día, priorizamos las clases que aún no hayan comenzado
  const upcomingClasses = !isTomorrow
    ? dayClasses.filter(c =>
        (c.timeSlots ?? []).some(slot => {
          const startH = parseInt(slot.startTime?.split(':')[0] ?? '0', 10);
          return startH >= targetHour;
        })
      )
    : dayClasses;

  const candidateClasses = upcomingClasses.length >= 2 ? upcomingClasses : dayClasses;

  const cityClasses = isOnlineBucket
    ? classes.filter(c => c.modality === 'Online')
    : candidateClasses.filter(c => !targetCity || c.city?.toLowerCase() === targetCity.toLowerCase());

  const targetClasses = cityClasses.length >= 2
    ? cityClasses
    : (isOnlineBucket ? classes : (candidateClasses.length >= 2 ? candidateClasses : classes));

  const signals = computeCatalogSignals(targetClasses);

  // Recolecta traducciones de estilos disponibles en las clases para no mezclar español en en/pt
  const styleTranslationsMap: Record<string, StyleTranslations> = {};
  for (const c of classes) {
    if (c.style && c.styleTranslations && !styleTranslationsMap[c.style]) {
      styleTranslationsMap[c.style] = c.styleTranslations;
    }
  }
  const localizeStyle = (name: string) =>
    translateStyleName({ name, translations: styleTranslationsMap[name] }, activeLocale);

  // Extraer combinaciones 100% reales existentes en el catálogo para el día objetivo: (estilo, distrito)
  const locationPrep = activeLocale === 'en' ? 'in' : activeLocale === 'pt' ? 'em' : 'en';
  const realCombosSet = new Set<string>();
  if (!isOnlineBucket) {
    for (const c of targetClasses) {
      const district = c.district || c.venueName;
      const mainStyle = c.style;
      if (mainStyle && district) {
        realCombosSet.add(`${localizeStyle(mainStyle)} ${locationPrep} ${district}`);
      }
    }
  }
  const realCombinations = Array.from(realCombosSet).slice(0, 15);

  const hasMorning = isTomorrow
    ? signals.hasSaturdayMorning || targetClasses.some(c => (c.timeSlots ?? []).some(t => {
        const h = parseInt(t.startTime?.split(':')[0] ?? '12', 10);
        return h >= 6 && h < 12;
      }))
    : targetHour < 12 && (signals.hasSaturdayMorning || targetClasses.some(c => (c.timeSlots ?? []).some(t => {
        const h = parseInt(t.startTime?.split(':')[0] ?? '12', 10);
        return h >= 6 && h < 12;
      })));

  const hasEvening = isTomorrow
    ? signals.hasEvening
    : targetHour < 21 && signals.hasEvening;

  return {
    activeLocale,
    todayWeekdayEs,
    todayWeekdayLocalized,
    targetCity,
    targetHour,
    isTomorrow,
    targetWeekdayLocalized,
    signals,
    styleTranslationsMap,
    localizeStyle,
    realCombinations,
    hasMorning,
    hasEvening,
  };
}

/**
 * Sugerencias 100% deterministas calculadas con el catálogo en memoria.
 * No consulta BD ni LLM: es lo que se sirve en el primer render de una
 * combinación hora/ciudad/idioma todavía sin caché.
 */
export function buildLocalCatalogAiSuggestions(
  classes: DanceClass[],
  options?: CatalogSuggestionOptions,
): AiSuggestions {
  const ctx = resolveSuggestionContext(classes, options);
  return buildAiSuggestions(
    ctx.signals,
    ctx.isTomorrow,
    ctx.targetWeekdayLocalized,
    ctx.activeLocale,
    ctx.styleTranslationsMap,
  );
}

export interface HomeCatalogAiSuggestions {
  suggestions: AiSuggestions;
  /** 'cache' = fila del día reutilizada; 'local' = fallback determinista servido sin esperar al LLM. */
  source: 'cache' | 'local';
}

/**
 * Camino caliente del Home: una única lectura de BD y, si no hay fila para
 * esta hora/ciudad/idioma, fallback local inmediato. Nunca llama al LLM:
 * el refresco real se dispara aparte (ver `refreshCatalogAiSuggestions`).
 */
export async function getHomeCatalogAiSuggestions(
  classes: DanceClass[],
  supabase?: SupabaseClient | null,
  options?: CatalogSuggestionOptions,
): Promise<HomeCatalogAiSuggestions> {
  const activeLocale = normalizeAiLocale(options?.locale);
  const targetCity = options?.city?.trim() || 'Lima';
  const targetHour = options?.hour ?? getTodayLimaHour();

  const cachedFromDb = await fetchDailySuggestionsFromDb(
    supabase,
    getTodayLimaDateStr(),
    targetCity,
    targetHour,
    activeLocale,
  );
  if (cachedFromDb) {
    return { suggestions: cachedFromDb, source: 'cache' };
  }

  return {
    suggestions: buildLocalCatalogAiSuggestions(classes, { ...options, city: targetCity, hour: targetHour, locale: activeLocale }),
    source: 'local',
  };
}

// Refrescos en vuelo por combinación fecha/ciudad/hora/idioma: si varios
// visitantes caen en el mismo cache miss, solo se paga una llamada al LLM.
const inFlightRefreshes = new Map<string, Promise<void>>();

/** Si la persistencia falla, no reintentamos el LLM para esa combinación hasta pasado este TTL. */
export const REFRESH_FAILURE_BACKOFF_MS = 15 * 60 * 1000;

// Backoff en memoria por clave: una persistencia rota no debe convertirse en
// una llamada al LLM por visita. Vive en el proceso, es best-effort.
const refreshBackoffUntil = new Map<string, number>();

function catalogRefreshKey(options?: CatalogSuggestionOptions): string {
  return [
    getTodayLimaDateStr(),
    options?.city?.trim() || 'Lima',
    options?.hour ?? getTodayLimaHour(),
    normalizeAiLocale(options?.locale),
  ].join('|');
}

/** Solo para tests: limpia el estado en memoria del backoff y de los refrescos en vuelo. */
export function resetCatalogRefreshStateForTesting(): void {
  inFlightRefreshes.clear();
  refreshBackoffUntil.clear();
}

/**
 * Regenera con IA y persiste la fila del día. Pensado para ejecutarse en
 * background (`after()`), fuera del camino del render: los errores se loguean
 * y nunca se propagan a la respuesta.
 *
 * Si la generación o la persistencia fallan, la combinación entra en backoff
 * (`REFRESH_FAILURE_BACKOFF_MS`) para no pagar una llamada al LLM por visita
 * mientras la escritura siga rota. Con escritura sana, el siguiente visitante
 * ya recibe cache hit y no se vuelve a refrescar.
 */
export function refreshCatalogAiSuggestions(
  classes: DanceClass[],
  supabase?: SupabaseClient | null,
  options?: CatalogSuggestionOptions,
): Promise<void> {
  const key = catalogRefreshKey(options);

  const backoffUntil = refreshBackoffUntil.get(key);
  if (backoffUntil && Date.now() < backoffUntil) {
    return Promise.resolve();
  }

  const inFlight = inFlightRefreshes.get(key);
  if (inFlight) return inFlight;

  const refresh = (async () => {
    const state: { failure: string | null } = { failure: null };
    try {
      const suggestions = await generateCatalogAiSuggestions(classes, supabase, {
        ...options,
        force: true,
        onSaveError: error => {
          state.failure = error;
          options?.onSaveError?.(error);
        },
      });
      // Sin prompts no se escribe fila (ver generateCatalogAiSuggestions):
      // contar eso como éxito haría que cada visita volviera a llamar al LLM.
      if (suggestions.quickPrompts.length === 0 && !state.failure) {
        state.failure = 'sin sugerencias que cachear';
      }
    } catch (err) {
      state.failure = err instanceof Error ? err.message : String(err);
      console.error('[catalogSignals] Error refrescando sugerencias en background:', err);
    }

    if (state.failure) {
      refreshBackoffUntil.set(key, Date.now() + REFRESH_FAILURE_BACKOFF_MS);
      console.warn(`[catalogSignals] Refresco en backoff ${REFRESH_FAILURE_BACKOFF_MS}ms (${key}): ${state.failure}`);
      return;
    }
    refreshBackoffUntil.delete(key);
  })().finally(() => {
    inFlightRefreshes.delete(key);
  });

  inFlightRefreshes.set(key, refresh);
  return refresh;
}

/**
 * Genera sugerencias de búsqueda con IA dinámicas según las clases que hay en el día de hoy,
 * la ciudad del visitante (o bucket 'Online'), la hora actual y el idioma activo.
 * 1. Lee primero desde la base de datos (0ms y $0 para visitas subsecuentes de la misma hora, ciudad e idioma).
 * 2. Si es la primera visita de esa hora y ubicación, genera con Gemini y guarda el resultado en PostgreSQL.
 * 3. En caso de fallo de IA o de BD, degrada silenciosamente a las sugerencias deterministas del catálogo.
 */
export async function generateCatalogAiSuggestions(
  classes: DanceClass[],
  supabase?: SupabaseClient | null,
  options?: CatalogSuggestionOptions
): Promise<AiSuggestions> {
  const activeLocale = normalizeAiLocale(options?.locale);
  const todayDateStr = getTodayLimaDateStr();
  const targetCity = options?.city?.trim() || 'Lima';
  const targetHour = options?.hour ?? getTodayLimaHour();

  // 1. Verificamos si ya existen sugerencias guardadas en la base de datos para esta ciudad, fecha, hora e idioma
  if (!options?.force) {
    const cachedFromDb = await fetchDailySuggestionsFromDb(supabase, todayDateStr, targetCity, targetHour, activeLocale);
    if (cachedFromDb) {
      return cachedFromDb;
    }
  }

  const ctx = resolveSuggestionContext(classes, { city: targetCity, hour: targetHour, locale: activeLocale });
  const isOnlineBucket = targetCity === 'Online';

  const styles = ctx.signals.styles.map(s => ctx.localizeStyle(s.name));
  const districts = isOnlineBucket ? [] : ctx.signals.districts.map(d => d.name);
  const levels = ctx.signals.levels;

  const aiGenerated = await generateDynamicDaySuggestions({
    todayWeekday: ctx.todayWeekdayLocalized,
    city: ctx.targetCity,
    hour: ctx.targetHour,
    isTomorrow: ctx.isTomorrow,
    targetWeekday: ctx.targetWeekdayLocalized,
    locale: activeLocale,
    styles,
    districts,
    levels,
    realCombinations: ctx.realCombinations,
    hasEvening: ctx.hasEvening,
    hasMorning: ctx.hasMorning,
    hasKids: ctx.signals.hasKids,
    hasBeginners: Boolean(ctx.signals.beginnerStyle || ctx.signals.beginnerPair),
  }).catch(() => null);

  const baseSuggestions = buildAiSuggestions(
    ctx.signals,
    ctx.isTomorrow,
    ctx.targetWeekdayLocalized,
    activeLocale,
    ctx.styleTranslationsMap,
  );

  const finalSuggestions: AiSuggestions = (aiGenerated && aiGenerated.length >= 3)
    ? {
        placeholders: baseSuggestions.placeholders,
        quickPrompts: aiGenerated.slice(0, MAX_QUICK_PROMPTS),
      }
    : baseSuggestions;

  // 3. Persistimos de forma atómica en PostgreSQL para que las próximas visitas de esta hora y ciudad tarden 0ms
  //    (usa service_role internamente porque la RPC está restringida a service_role).
  if (finalSuggestions.quickPrompts.length > 0) {
    const saveResult = await saveDailySuggestionsToDb(
      finalSuggestions,
      undefined,
      todayDateStr,
      ctx.todayWeekdayEs,
      targetCity,
      targetHour,
      activeLocale
    );
    if (!saveResult.ok && saveResult.error) {
      options?.onSaveError?.(saveResult.error);
    }
  }

  return finalSuggestions;
}
