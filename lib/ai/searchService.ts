// lib/ai/searchService.ts
import type { AppLocale } from '@/i18n/routing';
import { getPublicClient } from '@/lib/supabase/public';
import { fetchPublishedClasses, fetchClassesByIds } from '@/lib/classes/queries';
import { fetchDanceStyles } from '@/lib/catalog/queries';
import { translateStyleName } from '@/lib/i18n/catalog';
import { generateEmbedding, parseSearchQuery, sanitizeSearchQuery } from './gateway';
import { getValidClassBadges, hasMorningBadgeIntent, hasMorningQueryIntent } from './badges';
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
  }
): Promise<AiSearchResult> {
  const locale = normalizeAiLocale(options?.locale);
  const trimmed = sanitizeSearchQuery(query);
  if (!trimmed) {
    const classes = await fetchPublishedClasses({ city: options?.city });
    return { classes, aiSummary: null, matchBadges: [], interpretation: null };
  }

  // Defensa en profundidad: si se agotó la cuota (por sesión o IP), se degrada
  // a la búsqueda relacional estándar sin llamar a Gemini.
  if (await isSearchRateLimited(options?.clientIp)) {
    const classes = await fetchPublishedClasses({ query: trimmed, city: options?.city });
    return { classes, aiSummary: null, matchBadges: [], interpretation: null };
  }

  // 0. Si la consulta está inequívocamente fuera del dominio de baile (ej. "que es json", programación, etc.)
  //    Inyectamos los estilos activos de dance_styles (name, slug, translations en/pt) desde caché.
  let catalogStyles: DbDanceStyle[] = [];
  if (!options?.refinement) {
    try {
      catalogStyles = await fetchDanceStyles();
    } catch {
      // Silencioso: domainGuard sigue evaluando términos genéricos de baile
    }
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
      semanticQuery: trimmed,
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
      const signals = computeCatalogSignals(await (options?.loadCatalog ?? fetchPublishedClasses)());
      danceStyles = signals.styles.map(s => s.name);
      if (signals.districts.length > 0) districts = signals.districts.map(d => d.name);
      levels = signals.levels;
    } catch {
      // Silencioso: la IA igual puede interpretar sin el contexto del catálogo
    }
    if (danceStyles.length === 0) {
      if (catalogStyles.length > 0) {
        danceStyles = catalogStyles.map(s => s.name);
      } else {
        try {
          catalogStyles = await fetchDanceStyles();
          danceStyles = catalogStyles.map(s => s.name);
        } catch {
          // Silencioso
        }
      }
    }

    // 2. Interpretar la consulta en lenguaje natural con Gemini
    try {
      interpretation = await parseSearchQuery(trimmed, {
        danceStyles,
        catalogStyles,
        districts,
        levels,
        userTimezone: options?.userTimezone,
        locale,
      });
    } catch (err) {
      console.warn('[searchClassesWithAi] Error parsing with Gemini:', err);
    }
  }

  // Si la consulta fue identificada por la IA como fuera de dominio
  if (interpretation?.isOutOfDomain) {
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

  const supabase = getPublicClient();

  // 3. Si la IA logró interpretar la consulta, intentamos búsqueda híbrida con pgvector
  if (interpretation) {
    try {
      const { filters, semanticQuery } = interpretation;

      if (locale !== 'es' && filters.style && catalogStyles.length === 0) {
        try {
          catalogStyles = await fetchDanceStyles();
        } catch {
          // Silencioso
        }
      }
      const localizedStyle = localizeStyleFilter(filters.style, catalogStyles, locale);

      // Generar embedding del concepto semántico si hay texto y API key
      const queryEmbedding = semanticQuery ? await generateEmbedding(semanticQuery) : null;

      // Ejecutar RPC match_classes_hybrid
      const { data: rpcMatches, error: rpcError } = await supabase.rpc('match_classes_hybrid', {
        query_embedding: queryEmbedding ?? null,
        filter_style: filters.style ?? null,
        filter_district: filters.district ?? null,
        filter_city: filters.city ?? options?.city ?? null,
        filter_max_price: filters.maxPrice ?? null,
        filter_days: filters.daysOfWeek ?? null,
        filter_modality: filters.modality ?? null,
        filter_level: filters.level ?? null,
        filter_age_group: filters.ageGroup ?? null,
        match_count: 24,
      });

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let classMatches: any[] | null =
        !rpcError && Array.isArray(rpcMatches) && rpcMatches.length > 0 ? rpcMatches : null;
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

      // Cascada Inteligente: Si los filtros estrictos dieron 0 resultados, relajamos restricciones secundarias
      // Solo relajamos si hay al menos un estilo o distrito definido; sin ellos, match_threshold=0.0 devolvería 24 clases arbitrarias.
      let isRelaxedResult = false;
      const canRelax = Boolean(filters.style || filters.district);
      if ((!classMatches || classMatches.length === 0) && canRelax) {
        // Nivel 2: Mantener estilo y distrito, pero relajar precio y días.
        // NUNCA relajar edad si es Niños (un padre buscando para su hijo no puede recibir clases de adultos).
        const targetCity = filters.city ?? options?.city ?? null;
        const { data: relaxedPriceAndDays } = await supabase.rpc('match_classes_hybrid', {
          query_embedding: queryEmbedding ?? null,
          filter_style: filters.style ?? null,
          filter_district: filters.district ?? null,
          filter_city: targetCity,
          filter_max_price: null,
          filter_days: null,
          filter_modality: filters.modality ?? null,
          filter_level: filters.level ?? null,
          filter_age_group: ageFilter,
          match_count: 24,
        });

        if (Array.isArray(relaxedPriceAndDays) && relaxedPriceAndDays.length > 0) {
          classMatches = relaxedPriceAndDays;
          isRelaxedResult = true;
          finalSummary = getRelaxedPriceDaysSummary(locale, localizedStyle);
        } else if (filters.district && (filters.style || queryEmbedding)) {
          // Nivel 3: Si tampoco había en ese distrito específico, relajar distrito dentro de la MISMA ciudad.
          // NUNCA relajar ciudad ni cruzar fronteras (por ejemplo, nunca sugerir clases de Lima a alguien que busca en Chile u otra ciudad/país).
          const { data: relaxedDistrict } = await supabase.rpc('match_classes_hybrid', {
            query_embedding: queryEmbedding ?? null,
            filter_style: filters.style ?? null,
            filter_district: null,
            filter_city: targetCity,
            filter_max_price: null,
            filter_days: null,
            filter_modality: null,
            filter_level: null,
            filter_age_group: ageFilter,
            match_count: 24,
          });

          if (Array.isArray(relaxedDistrict) && relaxedDistrict.length > 0) {
            classMatches = relaxedDistrict;
            isRelaxedResult = true;
            finalSummary = getRelaxedDistrictSummary(locale, localizedStyle, filters.district);
          }
        }
      }

      if (classMatches && classMatches.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const classIds = classMatches.map((m: any) => m.id as string).filter(Boolean);
        let hydratedClasses = await fetchClassesByIds(classIds);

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
        if (!isRelaxedResult) {
          if (queryBadges.length > 0) {
            hydratedClasses = hydratedClasses.filter(c => {
              const valid = getValidClassBadges(c, queryBadges);
              return valid.length > 0;
            });
          }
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

  // 4. Fallback estándar (solo si la IA no estuvo disponible o falló la interpretación)
  const fallbackClasses = await fetchPublishedClasses({
    query: trimmed,
    city: options?.city,
  });

  return {
    classes: fallbackClasses,
    aiSummary: null,
    matchBadges: [],
    interpretation: null,
  };
}

export { getValidClassBadges } from './badges';



