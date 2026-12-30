// lib/ai/searchService.ts
import type { AppLocale } from '@/i18n/routing';
import { getPublicClient } from '@/lib/supabase/public';
import { fetchPublishedClasses, fetchClassesByIds } from '@/lib/classes/queries';
import { fetchDanceStyles } from '@/lib/catalog/queries';
import { translateStyleName } from '@/lib/i18n/catalog';
import { generateEmbedding, parseSearchQuery, sanitizeSearchQuery } from './gateway';
import { getValidClassBadges, matchesClassBadges, hasMorningBadgeIntent, hasMorningQueryIntent } from './badges';
import { searchBudget, within } from './budget';
import { matchesTypeTag } from './classLabels';
import { embeddingModelKey } from './embeddingUtils';
import { classSearchIntent, extractKeywords, hasNoRequirements, normalizeText } from '@/lib/search/normalize';
import { checkQueryDomain } from './domainGuard';
import {
  getNoBadgeMatchSummary,
  getNoResultsSummary,
  getOutOfDomainSummary,
  getRelaxedDistrictSummary,
  getRelaxedPriceDaysSummary,
  normalizeAiLocale,
} from './locale';
import { computeCatalogSignals } from '@/lib/search/catalogSignals';
import { getUser } from '@/lib/auth/getUser';
import { checkRateLimit, searchAiSessionRateLimiter } from '@/lib/ratelimit';
import type { DbDanceStyle } from '@/lib/types';
import type { AiSearchResult, AiSearchInterpretation, AiSearchFilters } from './types';

const COMMON_DISTRICTS = [
  'Miraflores', 'San Isidro', 'Santiago de Surco', 'Surco', 'Barranco',
  'Lince', 'San Miguel', 'Magdalena del Mar', 'Jesús María', 'Pueblo Libre',
  'San Borja', 'La Molina', 'Los Olivos', 'Independencia', 'Callao',
];

const SEARCH_TOTAL_BUDGET_MS = 8000;
const RATE_LIMIT_TIMEOUT_MS = 350;
const PRELOAD_STYLES_TIMEOUT_MS = 350;
const PRELOAD_CATALOG_TIMEOUT_MS = 200;
const PARSE_MAX_BUDGET_MS = 4000;
const PARSE_RESERVE_MS = 2200;
const STYLE_LOCALIZATION_TIMEOUT_MS = 500;
const EMBED_MIN_BUDGET_MS = 500;
const EMBED_MAX_BUDGET_MS = 1000;
const EMBED_RESERVE_MS = 1800;
const MATCH_MIN_BUDGET_MS = 1200;
const MATCH_MAX_BUDGET_MS = 1800;
const MATCH_RESERVE_MS = 500;
const HYDRATE_MIN_BUDGET_MS = 1200;
const FALLBACK_MIN_BUDGET_MS = 2500;
/**
 * Umbral mínimo de similitud coseno (`text-embedding-3-small`, 768d) para que
 * una clase sin coincidencia léxica entre por vía semántica en `match_classes_hybrid`.
 * Calibrado contra `kynea-dev`: corta ruido/relleno (<=0.303) y conserva consultas
 * semánticas de intención en ES/EN/PT (>=0.373) sin bloquear coincidencias léxicas.
 */
export const HYBRID_MATCH_THRESHOLD = 0.35;

/**
 * Defensa en profundidad del rate limit de /resultados: el proxy limita por IP,
 * pero `x-forwarded-for` es falsificable. Aquí se limita por sesión autenticada
 * (o por IP como respaldo anónimo) para no gastar cuota de Gemini.
 */
async function isSearchRateLimited(clientIp?: string): Promise<boolean> {
  let identifier = clientIp ? `ip:${clientIp}` : null;
  try {
    const user = await getUser();
    if (user) identifier = `user:${user.id}`;
  } catch {
    // Sin contexto de request (tests, scripts): se usa la IP si está disponible.
  }
  if (!identifier) return false;
  const { success } = await checkRateLimit(searchAiSessionRateLimiter, identifier);
  return !success;
}

function localizeStyleFilter(
  styleName: string | null | undefined,
  catalogStyles: readonly DbDanceStyle[],
  locale: AppLocale,
): string | undefined {
  if (!styleName) return undefined;
  if (locale === 'es') return styleName;
  const target = styleName.trim().toLowerCase();
  const match = catalogStyles.find(s => s.name.trim().toLowerCase() === target);
  if (!match) return styleName;
  return translateStyleName(match, locale);
}

const DAY_NAMES_BY_INDEX = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const;

function hasStructuredFilters(filters: AiSearchFilters): boolean {
  return Boolean(
    filters.type ||
    filters.noRequirements ||
    filters.style ||
    filters.district ||
    filters.city ||
    filters.maxPrice != null ||
    filters.daysOfWeek?.length ||
    filters.modality ||
    filters.level ||
    filters.ageGroup ||
    filters.timeOfDay
  );
}

// Los filtros ya interpretados viven fuera del documento o en columnas dedicadas.
// Una vez capturados por la IA, no exigir también que aparezcan literalmente en el texto.
function hybridKeywords(lexical: string | null, filters: AiSearchFilters) {
  if (!lexical) return null;
  const structured = hasStructuredFilters(filters);
  if (structured && !extractKeywords(lexical).length) return null;
  let text = lexical;
  if (filters.daysOfWeek?.length) {
    text = text.replace(/\b(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|hoy|manana|este|fin semana|finde|today|tomorrow|weekends?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|hoje|amanha|fim semana|(?:segunda|terca|quarta|quinta|sexta)(?:-feira)?)\b/g, ' ');
  }
  if (filters.maxPrice != null) {
    text = text.replace(/(?:s\/|usd|\$)\s*\d*(?:[.,]\d+)?|\b(?:hasta|menos|under|below|max|ate|soles|pen|barat[oa]s?|baratit[oa]s?|economic[oa]s?|cheap|budget|affordable|gratis|gratuit[oa]s?|free|\d+(?:[.,]\d+)?)\b/g, ' ');
  }
  if (filters.timeOfDay) {
    text = text.replace(/\b(?:despues|antes|post|pre|depois|pos|trabajo|chamba|oficina|trabalho|work|office|mananas?|manhas?|mornings?|matutin[oa]s?|temprano|early|tardes?|afternoons?|vespertin[oa]s?|noches?|noites?|nocturn[oa]s?|noturn[oa]s?|evenings?|nights?|after|before)\b/g, ' ');
  }
  if (filters.ageGroup) {
    text = text.replace(/\b(?:ninos?|ninas?|chibolos?|peques?|infantil(?:es)?|hijos?|kids?|children|criancas?|adultos?|adults?|mayores)\b/g, ' ');
  }
  if (filters.level) {
    text = text.replace(/\b(?:principiantes?|basicos?|iniciacion|iniciantes?|beginners?|cero|zero|scratch|intermedios?|intermediarios?|intermediate|avanzados?|avancados?|advanced)\b/g, ' ');
  }
  if (filters.modality) {
    text = text.replace(/\b(?:presencial(?:es)?|in-person|person|online|virtual(?:es)?|remoto|casa)\b/g, ' ');
  }
  const cleaned = structured ? extractKeywords(text).join(' ') : text.replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

function stripFilterTerms(lexical: string | null, values: Array<string | null | undefined>): string | null {
  if (!lexical) return null;
  const blocked = new Set(
    values.flatMap(v => (v ? normalizeText(v).split(/\s+/).filter(Boolean) : [])),
  );
  if (!blocked.size) return lexical;
  return lexical.split(' ').filter(word => !blocked.has(word)).join(' ') || null;
}

function matchesTimeOfDaySlot(timeSlots: { startTime?: string }[] | undefined, timeOfDay: NonNullable<AiSearchFilters['timeOfDay']>): boolean {
  return (timeSlots ?? []).some(t => {
    const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
    if (Number.isNaN(hour)) return false;
    if (timeOfDay === 'morning') return hour >= 6 && hour < 12;
    if (timeOfDay === 'afternoon') return hour >= 12 && hour < 18;
    return hour >= 18;
  });
}

/**
 * Servicio unificado de búsqueda inteligente con IA (Filtros Duros + Semántica + Badges + Resumen).
 * Si la IA no está disponible o no hay clave configurada, degrada de forma transparente
 * a la búsqueda relacional estándar de Kynea.
 */
export async function searchClassesWithAi(
  query: string,
  options?: {
    city?: string;
    userTimezone?: string;
    locale?: AppLocale;
    /**
     * Filtros ya definidos por el usuario (chips editados en /resultados).
     * Reemplaza la interpretación de Gemini y desactiva las heurísticas sobre
     * el texto original: lo que se ve en los chips es exactamente lo que se aplica.
     */
    refinement?: { filters: AiSearchFilters; tags: string[] };
    /**
     * IP del cliente ya resuelta por el proxy/página. Se usa como identificador
     * anónimo del rate limit interno de búsqueda con IA.
     */
    clientIp?: string;
    /** Comparte la carga del catálogo activo con el predictor de /resultados. */
    loadCatalog?: () => ReturnType<typeof fetchPublishedClasses>;
    /** Comparte la carga de estilos de baile con /resultados para evitar llamadas duplicadas en frío. */
    loadDanceStyles?: () => ReturnType<typeof fetchDanceStyles>;
  }
): Promise<AiSearchResult> {
  const remainingMs = searchBudget(SEARCH_TOTAL_BUDGET_MS);
  const locale = normalizeAiLocale(options?.locale);
  const trimmed = sanitizeSearchQuery(query);
  const intent = classSearchIntent(trimmed);
  const refined = options?.refinement?.filters;

  // Presupuesto mínimo garantizado para la RPC léxica aunque el proveedor de IA haya agotado el presupuesto previo.
  async function fallback(): Promise<AiSearchResult> {
    const refinedDays = refined?.daysOfWeek
      ?.map(d => DAY_NAMES_BY_INDEX[d])
      .filter((d): d is (typeof DAY_NAMES_BY_INDEX)[number] => Boolean(d));
    const classes = await within(fetchPublishedClasses({
      query: refined ? undefined : trimmed || undefined,
      city: refined?.city ?? options?.city,
      ...(refined?.type && { types: [refined.type] }),
      ...(refined?.style && { styles: [refined.style] }),
      ...(refined?.district && { district: refined.district }),
      ...(refined?.modality && { modalities: [refined.modality] }),
      ...(refined?.level && { levels: [refined.level] }),
      ...(refinedDays?.length && { days: refinedDays }),
    }), Math.max(remainingMs(), FALLBACK_MIN_BUDGET_MS), []);
    const refinedAgeNorm = refined?.ageGroup ? normalizeText(refined.ageGroup) : '';
    const refinedKids = Boolean(
      refinedAgeNorm && (refinedAgeNorm.includes('nino') || refinedAgeNorm.includes('kid') ||
        refinedAgeNorm.includes('child') || refinedAgeNorm.includes('crianca') || refinedAgeNorm.includes('chibolo'))
    );
    const refinedAdults = Boolean(
      refinedAgeNorm && (refinedAgeNorm.includes('adult') || refinedAgeNorm.includes('+18'))
    );
    return {
      classes: classes.filter(c => {
        if (refined?.noRequirements && !hasNoRequirements(c.requirements)) return false;
        if (refined?.maxPrice != null && (c.offerPrice ?? c.price) > refined.maxPrice) return false;
        if (refined?.timeOfDay && !matchesTimeOfDaySlot(c.timeSlots, refined.timeOfDay)) return false;
        if (refinedAgeNorm) {
          if (refinedKids) return getValidClassBadges(c, ['Para niños']).length > 0;
          if (refinedAdults) return getValidClassBadges(c, ['Solo adultos']).length > 0;
          return normalizeText(c.ageGroup ?? '').includes(refinedAgeNorm);
        }
        return true;
      }),
      aiSummary: null, matchBadges: [], interpretation: null,
    };
  }

  if (!trimmed) return fallback();

  // 0. Si la consulta está inequívocamente fuera del dominio de baile (ej. "que es json", programación, etc.)
  //    En refinamientos (r=1) no se llama a ningún modelo de IA, así que se omite el rate limit de IA y la precarga.
  let catalogStyles: DbDanceStyle[] = [];
  let preloadedCatalog: Awaited<ReturnType<typeof fetchPublishedClasses>> = [];
  const loadStyles = options?.loadDanceStyles ?? fetchDanceStyles;
  if (!options?.refinement) {
    const [rateLimited, fetchedStyles, catalog] = await Promise.all([
      within(isSearchRateLimited(options?.clientIp), RATE_LIMIT_TIMEOUT_MS, false),
      within(Promise.resolve().then(() => loadStyles()), PRELOAD_STYLES_TIMEOUT_MS, [] as DbDanceStyle[]),
      within(Promise.resolve().then(() => (options?.loadCatalog ?? fetchPublishedClasses)()), PRELOAD_CATALOG_TIMEOUT_MS, []),
    ]);
    if (rateLimited) return fallback();
    catalogStyles = fetchedStyles;
    preloadedCatalog = catalog;
    const domainCheck = checkQueryDomain(trimmed, catalogStyles);
    if (domainCheck.isDefinitelyOutOfDomain) {
      const outSummary = getOutOfDomainSummary(locale);
      return {
        classes: [],
        aiSummary: outSummary,
        matchBadges: [],
        interpretation: {
          isOutOfDomain: true,
          filters: {},
          semanticQuery: '',
          aiSummary: outSummary,
          matchBadges: [],
          isDirectProfileSearch: false,
          profileTarget: null,
        },
      };
    }
  }

  // Texto sobre el que se detectan heurísticas (niños, noche, mañana). En un
  // refinamiento se ignora: si el usuario quitó "Niños", el texto original
  // "salsa para niños" no debe volver a filtrar por niños.
  const heuristicText = options?.refinement ? '' : trimmed.toLowerCase();

  let interpretation: AiSearchInterpretation | null = null;
  if (options?.refinement) {
    interpretation = {
      filters: options.refinement.filters,
      semanticQuery: '',
      aiSummary: '',
      matchBadges: options.refinement.tags,
      isDirectProfileSearch: false,
      profileTarget: null,
    };
  } else {
    // 1. Contexto real para el prompt: solo lo que hoy tiene clases publicadas
    //    (estilos, distritos, niveles). Si no se puede leer, se cae al catálogo
    //    de estilos y a la lista de distritos de respaldo.
    let danceStyles: string[] = [];
    let districts: string[] = COMMON_DISTRICTS;
    let levels: string[] = [];
    try {
      const signals = computeCatalogSignals(preloadedCatalog);
      danceStyles = signals.styles.map(s => s.name);
      if (signals.districts.length > 0) districts = signals.districts.map(d => d.name);
      levels = signals.levels;
    } catch {
      // Silencioso: la IA igual puede interpretar sin el contexto del catálogo
    }
    if (!danceStyles.length) danceStyles = catalogStyles.map(s => s.name);

    // 2. Interpretar la consulta en lenguaje natural con IA (respetando presupuesto restante)
    const parseBudget = Math.min(PARSE_MAX_BUDGET_MS, remainingMs() - PARSE_RESERVE_MS);
    if (parseBudget > 0) {
      try {
        interpretation = await within(parseSearchQuery(trimmed, {
          danceStyles,
          catalogStyles,
          districts,
          levels,
          userTimezone: options?.userTimezone,
          locale,
        }), parseBudget, null);
      } catch (err) {
        console.warn('[searchClassesWithAi] Error parsing with Gemini:', err);
      }
    }
  }

  // Si la consulta fue identificada por la IA como fuera de dominio (tras pasar domainGuard determinista),
  // contrastamos contra el índice léxico real para rescatar falsos positivos (p. ej. ropa/equipamiento de clase).
  if (interpretation?.isOutOfDomain) {
    const lexicalClasses = await within(
      fetchPublishedClasses({ query: trimmed, city: options?.city }),
      Math.max(remainingMs(), FALLBACK_MIN_BUDGET_MS),
      [],
    );
    if (lexicalClasses.length > 0) {
      return {
        classes: lexicalClasses,
        aiSummary: null,
        matchBadges: [],
        interpretation: {
          ...interpretation,
          isOutOfDomain: false,
          filters: {},
          matchBadges: [],
          aiSummary: '',
        },
      };
    }

    return {
      classes: [],
      aiSummary: interpretation.aiSummary || getOutOfDomainSummary(locale),
      matchBadges: [],
      interpretation: {
        ...interpretation,
        isOutOfDomain: true,
        filters: {},
        matchBadges: [],
      },
    };
  }

  if (interpretation && !refined) {
    // La intención explícita prevalece. No mutar interpretaciones compartidas en caché.
    const filters = { ...interpretation.filters };
    if (intent.type) filters.type = intent.type;
    else if (filters.type === 'taller' && /\b(clases?|classes|class|aulas?)\b/i.test(trimmed)) delete filters.type;
    if (intent.noRequirements) filters.noRequirements = true;
    // Una etiqueta de tipo inventada no debe convertir “clases” en “taller”.
    const matchBadges = interpretation.matchBadges.filter(badge => {
      const badgeType = classSearchIntent(badge).type;
      return !badgeType || (Boolean(filters.type) && matchesTypeTag(badge, filters.type!, badgeType));
    });
    interpretation = { ...interpretation, filters, matchBadges };
  }

  // Si la consulta es una búsqueda directa de perfil (profesor o academia),
  // no ejecutamos la búsqueda semántica de clases (que devolvería 24 clases arbitrarias con threshold 0.0);
  // app/resultados/page.tsx ya resuelve los perfiles y sus clases propias.
  if (interpretation?.isDirectProfileSearch) {
    return {
      classes: [],
      aiSummary: interpretation.aiSummary || null,
      matchBadges: [],
      interpretation,
    };
  }

  // 3. Si la IA logró interpretar la consulta, intentamos búsqueda híbrida con pgvector
  if (interpretation) {
    try {
      const { filters, semanticQuery } = interpretation;

      if (locale !== 'es' && filters.style && catalogStyles.length === 0) {
        try {
          catalogStyles = await within(Promise.resolve().then(() => loadStyles()), STYLE_LOCALIZATION_TIMEOUT_MS, []);
        } catch {
          // Silencioso
        }
      }
      const localizedStyle = localizeStyleFilter(filters.style, catalogStyles, locale);

      // Un refinamiento no reintroduce términos de chips eliminados.
      // Embebemos la consulta sanitizada del usuario (no `semanticQuery` expandida por el LLM),
      // porque las expansiones añaden términos genéricos ("clases de danza o baile") que inflan
      // el coseno de consultas sin coincidencia (>0.50) e impiden separar ruido de intención real.
      const lexical = refined ? null : hybridKeywords(intent.lexical, filters);
      const embedBudget = Math.min(EMBED_MAX_BUDGET_MS, remainingMs() - EMBED_RESERVE_MS);
      const queryEmbedding = semanticQuery && lexical && embedBudget >= EMBED_MIN_BUDGET_MS
        ? await within(generateEmbedding(trimmed, 'query'), embedBudget, null)
        : null;
      const supabase = getPublicClient();
      const strict = {
        p_query: lexical,
        p_model: embeddingModelKey(),
        query_embedding: queryEmbedding,
        match_threshold: HYBRID_MATCH_THRESHOLD,
        filter_type: filters.type ?? null,
        filter_no_requirements: !!filters.noRequirements,
        filter_style: filters.style ?? null,
        filter_district: filters.district ?? null,
        filter_city: filters.city ?? options?.city ?? null,
        filter_max_price: filters.maxPrice ?? null,
        filter_days: filters.daysOfWeek ?? null,
        filter_modality: filters.modality ?? null,
        filter_level: filters.level ?? null,
        filter_age_group: filters.ageGroup ?? null,
        match_count: 24,
      };
      async function match(params: typeof strict) {
        const matchBudget = Math.max(
          MATCH_MIN_BUDGET_MS,
          Math.min(MATCH_MAX_BUDGET_MS, remainingMs() - MATCH_RESERVE_MS),
        );
        const response = await within(
          signal => {
            const call = supabase.rpc('match_classes_hybrid', params) as PromiseLike<{
              data: unknown;
              error: { message: string } | null;
            }> & {
              abortSignal?: (s: AbortSignal) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
            };
            return typeof call.abortSignal === 'function' ? call.abortSignal(signal) : call;
          },
          matchBudget,
          null,
        );
        if (!response || response.error) throw new Error(response?.error?.message ?? 'Timeout RPC');
        return (response.data ?? []) as { id: string }[];
      }
      let classMatches = await match(strict);
      let finalSummary: string | null = interpretation.aiSummary || null;

      // Detectar si la consulta pide explícitamente público infantil (es / en / pt)
      const isKidsSearch = Boolean(
        filters.ageGroup?.toLowerCase().includes('niño') ||
        heuristicText.includes('chibolo') ||
        heuristicText.includes('niño') ||
        heuristicText.includes('kid') ||
        heuristicText.includes('child') ||
        heuristicText.includes('criança') ||
        heuristicText.includes('crianca') ||
        interpretation.matchBadges?.some(b => {
          const norm = b.toLowerCase();
          return norm.includes('niño') || norm.includes('kid') || norm.includes('child') || norm.includes('criança') || norm.includes('crianca');
        })
      );
      const ageFilter = isKidsSearch ? 'Niños' : null;

      // Nunca relajar el tipo, la ciudad ni el público infantil.
      let isRelaxedResult = false;
      const canRelax = Boolean(filters.style || filters.district || filters.type);
      if (!classMatches.length && canRelax && !refined) {
        const relaxedQuery = !queryEmbedding && filters.style ? null : lexical;
        const relaxed = {
          ...strict,
          p_query: relaxedQuery,
          filter_max_price: null,
          filter_days: null,
          filter_age_group: ageFilter,
        };
        classMatches = await match(relaxed);
        if (classMatches.length) {
          isRelaxedResult = true;
          finalSummary = getRelaxedPriceDaysSummary(locale, localizedStyle);
        } else if (filters.district && (filters.style || filters.type || queryEmbedding)) {
          const level3Query = !queryEmbedding && filters.style
            ? null
            : stripFilterTerms(relaxedQuery, [filters.district, filters.modality, filters.level]);
          classMatches = await match({
            ...relaxed,
            filter_district: null,
            filter_modality: null,
            filter_level: null,
            p_query: level3Query,
          });
          if (classMatches.length) {
            isRelaxedResult = true;
            finalSummary = getRelaxedDistrictSummary(locale, localizedStyle, filters.district);
          }
        }
      }

      if (classMatches.length) {
        const classIds = classMatches.map(m => m.id).filter(Boolean);
        const rows = await within(fetchClassesByIds(classIds), Math.max(remainingMs(), HYDRATE_MIN_BUDGET_MS), null);
        if (!rows) return fallback();
        let hydratedClasses = rows.filter(c => !filters.type || c.type === filters.type);

        // A. Si la búsqueda pedía público infantil, descartar cualquier clase que no sea para niños
        if (isKidsSearch) {
          hydratedClasses = hydratedClasses.filter(c => {
            const validKids = getValidClassBadges(c, ['Para niños']);
            return validKids.length > 0;
          });
        }

        // B. Horario post-trabajo / noche (Jornada laboral en Perú termina ~18:00 - 19:00)
        // Solo aplicar filtro estricto de horario si los resultados NO provienen ya de una relajación de horario
        if (!isRelaxedResult) {
          const isEveningSearch = Boolean(
            filters.timeOfDay === 'evening' ||
            filters.timeOfDay === 'night' ||
            heuristicText.includes('despues del trabajo') ||
            heuristicText.includes('post-trabajo') ||
            heuristicText.includes('post trabajo') ||
            heuristicText.includes('despues de la chamba') ||
            heuristicText.includes('nocturno') ||
            heuristicText.includes('noche') ||
            heuristicText.includes('after office') ||
            heuristicText.includes('after work') ||
            heuristicText.includes('evening') ||
            heuristicText.includes('depois do trabalho') ||
            heuristicText.includes('pós-trabalho') ||
            heuristicText.includes('pos-trabalho') ||
            heuristicText.includes('noite') ||
            interpretation.matchBadges?.some(b => {
              const norm = b.toLowerCase();
              return (
                norm.includes('post-trabajo') ||
                norm.includes('nocturno') ||
                norm.includes('noche') ||
                norm.includes('after work') ||
                norm.includes('evening') ||
                norm.includes('pós-trabalho') ||
                norm.includes('pos-trabalho') ||
                norm.includes('noturno') ||
                norm.includes('noite')
              );
            })
          );

          if (isEveningSearch) {
            hydratedClasses = hydratedClasses.filter(c => {
              return (c.timeSlots ?? []).some(t => {
                const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
                return !isNaN(hour) && hour >= 18;
              });
            });
          }

          // B2. Horario mañanero / pre-trabajo (antes de entrar a la oficina)
          const isMorningSearch = Boolean(
            filters.timeOfDay === 'morning' ||
            hasMorningQueryIntent(heuristicText) ||
            interpretation.matchBadges?.some(b => hasMorningBadgeIntent(b))
          );

          if (isMorningSearch) {
            hydratedClasses = hydratedClasses.filter(c => {
              return (c.timeSlots ?? []).some(t => {
                const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
                return !isNaN(hour) && hour >= 6 && hour < 12;
              });
            });
          }

          // B3. Horario de tarde / vespertino (12:00 - 17:59)
          const isAfternoonSearch = Boolean(
            filters.timeOfDay === 'afternoon' ||
            heuristicText.includes('tarde') ||
            heuristicText.includes('afternoon') ||
            heuristicText.includes('vespertino') ||
            interpretation.matchBadges?.some(b => {
              const norm = b.toLowerCase();
              return norm.includes('tarde') || norm.includes('afternoon') || norm.includes('vespertino');
            })
          );

          if (isAfternoonSearch) {
            hydratedClasses = hydratedClasses.filter(c => {
              return (c.timeSlots ?? []).some(t => {
                const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
                return !isNaN(hour) && hour >= 12 && hour < 18;
              });
            });
          }
        }

        // C. Coincidencia Mínima de tags: Solo si no es relajado
        const queryBadges = interpretation.matchBadges ?? [];
        if (!isRelaxedResult && queryBadges.length) {
          hydratedClasses = hydratedClasses.filter(c => matchesClassBadges(c, queryBadges));
        }

        // C. Banner Coherente: Solo conservar los badges que al menos una clase mostrada realmente posee
        const activeBadges = queryBadges.filter(b =>
          hydratedClasses.some(c => getValidClassBadges(c, [b]).length > 0)
        );

        if (hydratedClasses.length > 0) {
          return {
            classes: hydratedClasses,
            aiSummary: finalSummary,
            matchBadges: activeBadges,
            interpretation,
          };
        } else {
          // Si ninguna clase cumplió el mínimo de coincidencia (0 matches relevantes)
          const filterDetails = queryBadges.length > 0 ? ` (${queryBadges.join(', ')})` : '';
          return {
            classes: [],
            aiSummary: getNoBadgeMatchSummary(locale, localizedStyle, filterDetails),
            matchBadges: [],
            interpretation,
          };
        }
      } else {
        // RPC no encontró resultados en ningún nivel de relajación
        const queryBadges = interpretation.matchBadges ?? [];
        const filterDetails = queryBadges.length > 0 ? ` (${queryBadges.join(', ')})` : '';
        const summary = getNoResultsSummary(locale, {
          style: localizedStyle,
          city: filters.city,
          district: filters.district,
          filterDetails,
        });
        return {
          classes: [],
          aiSummary: summary,
          matchBadges: [],
          interpretation,
        };
      }
    } catch (err) {
      console.warn('[searchClassesWithAi] Hybrid RPC match failed, falling back to standard search:', err);
    }
  }

  return fallback();
}

export { getValidClassBadges } from './badges';



