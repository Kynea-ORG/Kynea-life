// lib/ai/gemini.ts
import { sanitizeDocument, validEmbedding, type EmbeddingPurpose } from './embeddingUtils';
import { CLASS_TYPES } from '@/lib/types';
import { isClassType } from '@/lib/search/normalize';
import type { AppLocale } from '@/i18n/routing';
import type { AiSearchInterpretation } from './types';
import { checkQueryDomain, type DomainGuardStyle } from './domainGuard';
import {
  getAiLanguageName,
  getFallbackResultsSummary,
  getOutOfDomainSummary,
  normalizeAiLocale,
} from './locale';

const GEMINI_BASE_URL = process.env.AI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/models';

function getApiKey(): string | null {
  return process.env.AI_API_KEY || null;
}

function embeddingModel() {
  return process.env.AI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-001';
}

function geminiInput(text: string, model: string, purpose: EmbeddingPurpose) {
  const task = purpose === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT';
  const prefix = model.startsWith('gemini-embedding-2')
    ? (purpose === 'query' ? 'task: search result | query: ' : 'title: clase | text: ')
    : '';
  return {
    model: `models/${model}`,
    ...(prefix ? {} : { taskType: task }),
    content: { parts: [{ text: prefix + text }] },
    outputDimensionality: 768,
  };
}

/**
 * Límite estricto de caracteres para consultas de búsqueda en lenguaje natural.
 * 120 caracteres (~20 palabras) es suficiente para cualquier búsqueda en lenguaje natural
 * y bloquea ataques de token-overflow, inyecciones extensas y payloads maliciosos.
 */
export const MAX_SEARCH_QUERY_LENGTH = 120;

/**
 * Sanitiza y trunca la consulta para mitigar ataques de inyección, caracteres de control
 * no imprimibles y repetición abusiva de caracteres.
 */
export function sanitizeSearchQuery(query: string): string {
  if (!query) return '';
  return query
    .replace(/[\x00-\x1F\x7F]/g, '') // Eliminar caracteres de control ASCII
    .replace(/([?!.,;:_/\\]){2,}/g, '$1') // Colapsar puntuación repetida abusiva
    .replace(/\s+/g, ' ') // Colapsar espacios múltiples
    .trim()
    .slice(0, MAX_SEARCH_QUERY_LENGTH);
}

// In-Memory TTL Cache (2 horas de vida, máximo 500 entradas para prevenir memory leaks)
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

const queryInterpretationCache = new Map<string, CacheEntry<AiSearchInterpretation | null>>();
const embeddingCache = new Map<string, CacheEntry<number[] | null>>();
const dynamicSuggestionsCache = new Map<string, CacheEntry<string[]>>();

function getFromCache<T>(cache: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setInCache<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function clearAiCache(): void {
  queryInterpretationCache.clear();
  embeddingCache.clear();
  dynamicSuggestionsCache.clear();
}

/**
 * Genera el vector embedding (768 dimensiones) para un texto usando gemini-embedding-001 / gemini-embedding-2.
 * Consulta primero el cache en memoria antes de consumir la API externa.
 * Falla silenciosamente devolviendo null si la API key no existe o hay un error.
 */
export async function generateEmbedding(text: string, purpose: EmbeddingPurpose = 'query'): Promise<number[] | null> {
  const model = embeddingModel();
  const sanitized = purpose === 'query' ? sanitizeSearchQuery(text) : sanitizeDocument(text, model);
  const apiKey = getApiKey();
  if (!apiKey || !sanitized) return null;

  const cacheKey = `${model}:${purpose}:${purpose === 'query' ? sanitized.trim().toLowerCase() : sanitized}`;
  const cached = getFromCache(embeddingCache, cacheKey);
  if (cached !== undefined) return cached;

  try {
    const res = await fetch(`${GEMINI_BASE_URL}/${model}:embedContent?key=${apiKey}`, {
      signal: AbortSignal.timeout(purpose === 'query' ? 1000 : 15000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(geminiInput(sanitized, model, purpose)),
    });
    if (!res.ok) return null;
    const values = (await res.json())?.embedding?.values;
    if (validEmbedding(values)) {
      setInCache(embeddingCache, cacheKey, values);
      return values;
    }
  } catch (err) {
    console.warn(`[gemini:generateEmbedding] Error with ${model}:`, err);
  }
  return null;
}

/**
 * Genera embeddings en lote para múltiples textos (máximo 100 por petición).
 */
export async function batchGenerateEmbeddings(texts: string[], purpose: EmbeddingPurpose = 'document'): Promise<(number[] | null)[]> {
  const apiKey = getApiKey();
  if (!apiKey || !texts.length) return texts.map(() => null);

  const model = embeddingModel();
  const requests = texts.map(t => geminiInput(
    purpose === 'query' ? sanitizeSearchQuery(t) : sanitizeDocument(t, model), model, purpose,
  ));
  try {
    const res = await fetch(`${GEMINI_BASE_URL}/${model}:batchEmbedContents?key=${apiKey}`, {
      signal: AbortSignal.timeout(purpose === 'query' ? 1000 : 15000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
    });
    if (res.ok) {
      const data = await res.json();
      return texts.map((_, i) => {
        const vector = data?.embeddings?.[i]?.values;
        return validEmbedding(vector) ? vector : null;
      });
    }
  } catch (err) {
    console.warn(`[gemini:batchGenerateEmbeddings] Error with ${model}:`, err);
  }
  return texts.map(() => null);
}


const SEARCH_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    isOutOfDomain: {
      type: 'BOOLEAN',
    },
    filters: {
      type: 'OBJECT',
      properties: {
        style: { type: 'STRING', nullable: true },
        district: { type: 'STRING', nullable: true },
        city: { type: 'STRING', nullable: true },
        maxPrice: { type: 'NUMBER', nullable: true },
        daysOfWeek: {
          type: 'ARRAY',
          items: { type: 'INTEGER' },
          nullable: true,
        },
        type: { type: 'STRING', enum: CLASS_TYPES, nullable: true },
        modality: { type: 'STRING', enum: ['Presencial', 'Online'], nullable: true },
        level: { type: 'STRING', nullable: true },
        ageGroup: { type: 'STRING', nullable: true },
        timeOfDay: {
          type: 'STRING',
          enum: ['morning', 'afternoon', 'evening', 'night'],
          nullable: true,
        },
      },
    },
    semanticQuery: { type: 'STRING' },
    aiSummary: { type: 'STRING' },
    matchBadges: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
    isDirectProfileSearch: { type: 'BOOLEAN' },
    profileTarget: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING' },
        role: { type: 'STRING', enum: ['profesor', 'academia'] },
      },
      nullable: true,
    },
  },
  required: ['isOutOfDomain', 'semanticQuery', 'aiSummary', 'matchBadges', 'isDirectProfileSearch'],
};

function getBadgeTaxonomyPrompt(locale: AppLocale): string {
  switch (locale) {
    case 'en':
      return `STANDARD BADGE TAXONOMY (write matchBadges in English using ONLY names consistent with these):
- Schedule: "After work", "Evening", "Mornings", "Weekend".
- Level: "For beginners", "From scratch".
- Price: "Budget-friendly", "< S/ 50".
- Age: "For kids", "Adults only".
- Benefit: "Stress relief", "Cardio / Fitness".`;
    case 'pt':
      return `TAXONOMIA PADRÃO DE BADGES (escreva matchBadges em português usando APENAS nomes consistentes com estes):
- Horário: "Pós-trabalho", "Horário noturno", "Manhãs", "Fim de semana".
- Nível: "Para iniciantes", "Do zero".
- Preço: "Econômico", "< S/ 50".
- Idade: "Para crianças", "Só adultos".
- Benefício: "Antiestresse", "Cardio / Fitness".`;
    default:
      return `TAXONOMÍA ESTÁNDAR DE BADGES (Usa únicamente nombres consistentes con estos):
- Horario: "Post-trabajo", "Horario nocturno", "Mañanas", "Fin de semana".
- Nivel: "Para principiantes", "Desde cero".
- Precio: "Económico", "< S/ 50".
- Edad: "Para niños", "Solo adultos".
- Beneficio: "Desestresante", "Cardio / Fitness".`;
  }
}

export function buildSystemPrompt(
  knownStyles?: string[],
  knownDistricts?: string[],
  knownLevels?: string[],
  currentDateContext?: { dateStr: string; weekdayName: string; kyneaDayIndex: number; timeZone?: string },
  locale: AppLocale = 'es'
): string {
  const activeLocale = normalizeAiLocale(locale);
  const outputLanguage = getAiLanguageName(activeLocale);
  const hints: string[] = [];
  if (knownStyles?.length) hints.push(`Estilos con clases publicadas ahora en Kynea: ${knownStyles.join(', ')}.`);
  if (knownDistricts?.length) hints.push(`Distritos con clases publicadas ahora: ${knownDistricts.join(', ')}.`);
  if (knownLevels?.length) hints.push(`Niveles que existen: ${knownLevels.join(', ')}.`);
  const catalogHint = hints.length
    ? `\nCATÁLOGO REAL (lo único que podemos ofrecer hoy):\n${hints.join('\n')}\n` +
      'En filters.style, filters.district y filters.level usa EXACTAMENTE uno de esos nombres (corrige tildes, diminutivos, apodos y traducciones al nombre canónico de la lista). ' +
      'Si lo que pide el usuario NO está en la lista (un estilo, distrito o nivel que no ofrecemos), NO lo pongas en filters: ' +
      'déjalo fuera y descríbelo en semanticQuery para que la búsqueda semántica encuentre lo más parecido.\n'
    : '';

  const tzLabel = currentDateContext?.timeZone ? `Zona horaria: ${currentDateContext.timeZone}` : 'Zona horaria: America/Lima';
  const dateContextHint = currentDateContext
    ? `\nFECHA Y HORA ACTUAL (${tzLabel}):
Hoy es ${currentDateContext.weekdayName} (${currentDateContext.dateStr}).
Índice de día para hoy en daysOfWeek: [${currentDateContext.kyneaDayIndex}] (donde 0=Lunes/Monday/Segunda, 1=Martes/Tuesday/Terça, 2=Miércoles/Wednesday/Quarta, 3=Jueves/Thursday/Quinta, 4=Viernes/Friday/Sexta, 5=Sábado/Saturday, 6=Domingo/Sunday).
Si el usuario dice "hoy", "esta noche", "hoy día", "más tarde", "today", "tonight", "later today", "hoje", "esta noite", DEBES asignar daysOfWeek = [${currentDateContext.kyneaDayIndex}].\n`
    : '';

  return `Eres el motor de búsqueda inteligente de Kynea, la primera plataforma integral de danza en Latinoamérica.
Tu objetivo es interpretar consultas de usuarios en lenguaje natural (en español, inglés o portugués) y extraer una estructura JSON precisa:
${dateContextHint}
IDIOMA ACTIVO DE RESPUESTA: ${outputLanguage} (locale="${activeLocale}").
- Entiende consultas escritas en español, inglés o portugués indistintamente.
- Los valores en "filters" DEBEN mapearse SIEMPRE a los valores canónicos de la base de datos (en español / exactos del catálogo: p.ej. "beginner"/"iniciante" -> level="Principiante", "intermediate"/"intermediário" -> "Intermedio", "advanced"/"avançado" -> "Avanzado", "in-person" -> modality="Presencial", "kids"/"children"/"crianças" -> ageGroup="Niños", "adults" -> ageGroup="Adultos").
- Redacta "aiSummary" y "matchBadges" ESTRICTAMENTE en ${outputLanguage}.

1. "isOutOfDomain": Booleano de pertenencia al dominio de Kynea:
   - true: Únicamente si la consulta NO guarda ninguna relación con el baile, danza, movimiento corporal, música bailable, academias o profesores de baile (ej. preguntas de programación informática como "¿qué es json?", "what is sql?", recetas de cocina, tareas de matemáticas, medicina, mecánica, finanzas, política).
   - false: Si la consulta busca clases de baile, estilos, profesores, academias, organizadores, sedes, horarios, niveles, requisitos, vestimenta, ropa de ensayo, elementos a llevar, calzado, equipamiento, instrumentos o accesorios de danza (p. ej. rodilleras, polo manga larga, zapatillas, tacos, medias, castañuelas, abanico, mantón, bastón, pañuelo), música bailable, metas de bienestar físico/emocional a través del baile (sin importar ciudad o país), O si es un nombre propio de persona, profesor o academia (1 a 3 palabras sin señales claras de otro rubro como programación, cocina, medicina o finanzas, ej. "ari paitan", "zeus villanueva", "mi herencia").
2. "filters": Filtros relacionales con valores canónicos de BD (debe ser {} si isOutOfDomain es true):
   - style: Nombre canónico del estilo de baile reconocido (tal como aparece en el catálogo).
   - district: Distrito o zona específica.
   - city: Ciudad o país mencionado si el usuario lo especifica (default "Lima" únicamente si el distrito mencionado pertenece a Lima; null si el usuario no especifica ciudad, país ni distrito).
   - maxPrice: Precio máximo numérico en Soles.
   - daysOfWeek: Array de enteros donde 0=Lunes, 1=Martes, 2=Miércoles, 3=Jueves, 4=Viernes, 5=Sábado, 6=Domingo.
   - type: solo si hay un tipo explícito (taller, clase-suelta/drop-in/aula avulsa, programa/curso/course, masterclass, evento/event, workshop). "Clases de salsa" no implica taller. Usa null si no se especifica.
   - modality: "Presencial" u "Online".
   - level: "Principiante", "Intermedio", "Avanzado".
   - ageGroup: "Niños" (solo si pide infantil/chibolos/kids/children/crianças), "Adultos".
   - timeOfDay: "morning" (mañanas / mornings / manhã / 06:00 - 11:59), "afternoon" (tardes / afternoon / 12:00 - 17:59), "evening" (noches / after work / evening / pós-trabalho / >= 18:00).
3. "semanticQuery": Frase densa y descriptiva para búsqueda semántica vectorial (cadena vacía "" si isOutOfDomain es true).
4. "aiSummary": Resumen conciso, elegante y natural en ${outputLanguage} de lo que el usuario busca.
   - Si la consulta es de baile en otra ciudad o país donde aún no hay clases activas (ej. Chile, Colombia, Argentina, etc.): resume amablemente lo que busca en ${outputLanguage}. NUNCA digas que Kynea es "exclusiva para Perú" ni "solo para Perú".
   - Si isOutOfDomain es true: indica cortésmente en ${outputLanguage} que Kynea es una plataforma dedicada a la danza y el baile y que no se encontraron clases para esa consulta.
5. "matchBadges": Hasta 3 etiquetas cortas y verificables en ${outputLanguage} extraídas de la taxonomía estándar (array vacío [] si isOutOfDomain es true. JAMÁS inventes tags fuera de baile como "Educativo", "Tecnología", etc.).
6. "isDirectProfileSearch": true si la búsqueda es un nombre propio de persona, profesor o academia (1 a 3 palabras sin señales de otro rubro, ej. "ari paitan", "zeus villanueva", "mi herencia"). En estos casos, "isOutOfDomain" DEBE ser false.

${catalogHint}

REGLAS CRÍTICAS DE DOMINIO Y ALCANCE:
- ALCANCE GEOGRÁFICO: Kynea prioriza la danza en Latinoamérica. Aunque hoy la mayoría de clases presenciales activas se encuentran en Perú (donde nació la plataforma), NO es exclusiva de Perú.
- JAMÁS afirmes que Kynea es "exclusiva para Perú" o "solo disponible en Perú".
- Si el usuario busca clases de baile en otro país o ciudad (ej. "flamenco en chile"): la consulta SÍ pertenece a Kynea (isOutOfDomain = false). Extrae style: "Flamenco", city: "Chile" y resume con naturalidad en ${outputLanguage}.
- Si la consulta es ajena al baile (isOutOfDomain = true), NO intentes forzar relaciones ni inventar etiquetas como "Educativo" o "Aprendizaje". Asigna filters: {}, matchBadges: [], semanticQuery: "".

CONTEXTO LABORAL Y HORARIOS (ES / EN / PT):
- Jornada laboral estándar: Lunes a Viernes de 8:00 AM / 9:00 AM a 6:00 PM / 7:00 PM.
- "después del trabajo", "después de la chamba", "post-trabajo", "after office", "after work", "evening", "depois do trabalho", "pós-trabalho", "en la noche", "à noite", "nocturno":
  * Corresponde ESTRICTAMENTE a horario nocturno entre semana: a partir de las 18:00 hrs (6:00 PM) en adelante.
  * JAMÁS interpretar clases de la mañana (ej. 7:00 AM) como después del trabajo.
  * Asignar: timeOfDay = "evening".
- "antes del trabajo", "antes de la oficina", "mañanero", "temprano", "en la mañana", "morning", "before work", "de manhã", "manhãs":
  * Corresponde a clases matutinas entre 06:00 AM y 11:59 AM.
  * Asignar: timeOfDay = "morning".
- "este finde", "fin de semana", "weekend", "fim de semana", "sábado", "saturday", "domingo", "sunday":
  * daysOfWeek = [5, 6].
- "chibolos", "peques", "niños", "para mis hijos", "kids", "children", "crianças":
  * ageGroup = "Niños". NUNCA asociar a clases nocturnas (>= 20:00).
- "barato", "baratito", "económico", "cheap", "budget", "affordable", "econômico":
  * maxPrice = 35 o 40.
- "desestresarme", "soltar el cuerpo", "desconectar", "relajarme", "liberar tensiones", "stress relief", "unwind", "relax", "desestressar", "relaxar":
  * semanticQuery debe priorizar bienestar, soltar tensiones y diversión.
- "sin ritmo", "dos pies izquierdos", "para tímidos", "cero experiencia", "iniciación", "desde cero", "beginner", "from scratch", "two left feet", "iniciante", "do zero":
  * level = "Principiante".
- "salsita", "bachatita":
  * style = "Salsa", "Bachata".

${getBadgeTaxonomyPrompt(activeLocale)}
NO generes badges que contradigan el horario real de la jornada laboral.

Responde estrictamente con el JSON solicitado.`;
}

/**
 * Interpreta la consulta del usuario con Gemini Flash y devuelve la estructura de búsqueda.
 * Aplica sanitización, límite de 120 caracteres y consulta previa a cache en memoria.
 */
export async function parseSearchQuery(
  query: string,
  options?: {
    danceStyles?: string[];
    catalogStyles?: DomainGuardStyle[];
    districts?: string[];
    levels?: string[];
    userTimezone?: string;
    locale?: AppLocale;
  }
): Promise<AiSearchInterpretation | null> {
  const sanitized = sanitizeSearchQuery(query);
  const apiKey = getApiKey();
  if (!apiKey || !sanitized) return null;

  const locale = normalizeAiLocale(options?.locale);

  // Calcular la fecha y día actual según la zona horaria del usuario (o America/Lima por defecto)
  const now = new Date();
  const timeZone = options?.userTimezone?.trim() || 'America/Lima';
  let dateStr: string;
  let weekdayName: string;
  let kyneaDayIndex: number;
  try {
    dateStr = new Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
    weekdayName = new Intl.DateTimeFormat('es-PE', { weekday: 'long', timeZone }).format(now);
    const jsDay = new Date(now.toLocaleString('en-US', { timeZone })).getDay();
    kyneaDayIndex = (jsDay + 6) % 7; // 0=Lunes, 1=Martes, ..., 5=Sábado, 6=Domingo
  } catch {
    const fallbackTz = 'America/Lima';
    dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: fallbackTz }).format(now);
    weekdayName = new Intl.DateTimeFormat('es-PE', { weekday: 'long', timeZone: fallbackTz }).format(now);
    const jsDay = new Date(now.toLocaleString('en-US', { timeZone: fallbackTz })).getDay();
    kyneaDayIndex = (jsDay + 6) % 7;
  }

  // Clave de caché particionada por texto, fecha, zona horaria e idioma
  const cacheKey = `${process.env.AI_SEARCH_MODEL ?? 'gemini'}::${sanitized.toLowerCase()}::${dateStr}::${timeZone}::${locale}`;
  const cached = getFromCache(queryInterpretationCache, cacheKey);
  if (cached !== undefined) return cached;

  // Guarda de Dominio de Alta Precisión: si la consulta es inequívocamente ajena al baile
  // (ej. "que es json", "sql", recetas, etc.), respondemos de inmediato en 0ms y $0 costo
  const knownGuardStyles: DomainGuardStyle[] = [
    ...(options?.danceStyles ?? []),
    ...(options?.catalogStyles ?? []),
  ];
  const domainCheck = checkQueryDomain(sanitized, knownGuardStyles);
  if (domainCheck.isDefinitelyOutOfDomain) {
    const outResult: AiSearchInterpretation = {
      isOutOfDomain: true,
      filters: {},
      semanticQuery: '',
      aiSummary: getOutOfDomainSummary(locale),
      matchBadges: [],
      isDirectProfileSearch: false,
      profileTarget: null,
    };
    setInCache(queryInterpretationCache, cacheKey, outResult);
    return outResult;
  }

  const modelsToTry = [
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash',
  ];

  const systemPrompt = buildSystemPrompt(
    options?.danceStyles,
    options?.districts,
    options?.levels,
    { dateStr, weekdayName, kyneaDayIndex, timeZone },
    locale
  );

  const signal = AbortSignal.timeout(3500);
  for (const model of modelsToTry) {
    if (signal.aborted) return null;
    try {
      const url = `${GEMINI_BASE_URL}/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: sanitized }],
            },
          ],
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: SEARCH_RESPONSE_SCHEMA,
            temperature: 0.1,
          },
        }),
      });

      if (!res.ok) {
        if (res.status === 429) return null;
        // If model doesn't exist or 404, try next fallback model
        if (res.status === 404 || res.status === 400) {
          continue;
        }
        console.warn(`[gemini:parseSearchQuery] Model ${model} returned HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;

      const parsed = JSON.parse(rawText) as AiSearchInterpretation;
      const isOutOfDomain = Boolean(parsed.isOutOfDomain);
      const rawFilters = isOutOfDomain ? {} : (parsed.filters ?? {});
      const filters = { ...rawFilters };
      if (!isClassType(filters.type)) delete filters.type;

      // Si el LLM confundió el grupo etario con el nivel (ej. level: 'Adultos'), corregir a ageGroup
      if (filters.level) {
        const l = filters.level.toLowerCase();
        if (l.includes('adult') || l.includes('niñ') || l.includes('kid') || l.includes('child') || l.includes('crian') || l.includes('chibolo')) {
          if (!filters.ageGroup) {
            filters.ageGroup = l.includes('adult') ? 'Adultos' : 'Niños';
          }
          delete filters.level;
        }
      }

      const result: AiSearchInterpretation = {
        isOutOfDomain,
        filters,
        semanticQuery: isOutOfDomain ? '' : sanitizeSearchQuery(parsed.semanticQuery ?? sanitized),
        aiSummary: isOutOfDomain
          ? getOutOfDomainSummary(locale)
          : (parsed.aiSummary ?? getFallbackResultsSummary(locale, sanitized)),
        matchBadges: isOutOfDomain ? [] : (Array.isArray(parsed.matchBadges) ? parsed.matchBadges.slice(0, 3) : []),
        isDirectProfileSearch: isOutOfDomain ? false : Boolean(parsed.isDirectProfileSearch),
        profileTarget: isOutOfDomain ? null : (parsed.profileTarget ?? null),
      };
      setInCache(queryInterpretationCache, cacheKey, result);
      return result;
    } catch (err) {
      console.warn(`[gemini:parseSearchQuery] Error with model ${model}:`, err);
    }
  }

  return null;
}

/**
 * Genera con Gemini 5 sugerencias de búsqueda rápida personalizadas para el día de hoy,
 * basadas en los estilos, distritos y clases que realmente se imparten hoy en Kynea.
 */
export async function generateDynamicDaySuggestions(params: {
  todayWeekday: string;
  city?: string;
  hour?: number;
  isTomorrow?: boolean;
  targetWeekday?: string;
  locale?: AppLocale;
  styles: string[];
  districts: string[];
  levels: string[];
  realCombinations?: string[];
  hasEvening?: boolean;
  hasMorning?: boolean;
  hasKids?: boolean;
  hasBeginners?: boolean;
}): Promise<string[] | null> {
  const apiKey = getApiKey();
  if (!apiKey || params.styles.length === 0) return null;

  const locale = normalizeAiLocale(params.locale);
  const outputLanguage = getAiLanguageName(locale);
  const targetCity = params.city || 'Lima';
  const targetHour = params.hour ?? new Date().getHours();
  const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());
  const targetDayLabel = params.isTomorrow ? `tomorrow-${params.targetWeekday || 'next'}` : params.todayWeekday.toLowerCase();
  const cacheKey = `${targetCity.toLowerCase()}::${dateStr}::${targetHour}::${targetDayLabel}::${locale}::${params.styles.slice(0, 5).join(',')}`;
  const cached = getFromCache(dynamicSuggestionsCache, cacheKey);
  if (cached !== undefined) return cached;

  const modelsToTry = [
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.1-flash-lite',
  ];

  const isOnline = targetCity === 'Online';
  const combosHint = (!isOnline && params.realCombinations?.length)
    ? `\nCOMBINACIONES REALES VERIFICADAS PARA EL DÍA OBJETIVO (SOLO combina estilos y distritos de esta lista):\n${params.realCombinations.map(c => `- ${c}`).join('\n')}\n`
    : '';

  const onlineGuidance = isOnline
    ? '\nIMPORTANTE: El usuario busca clases desde cualquier lugar. Genera sugerencias orientadas a clases virtuales/online, soltar el cuerpo desde casa o aprender estilos populares (ej. "💃 Clases online de Heels para principiantes", "✨ Soltar el cuerpo y bailar desde casa", "🕺 Bachata virtual"). NO menciones distritos presenciales.\n'
    : '';

  const ruleLocation = isOnline
    ? 'NO menciones distritos ni sedes físicas (enfócate en modalidad online, virtual, o bailar desde casa).'
    : 'Si mencionas estilo y distrito juntos en la misma frase, DEBE ser una de las COMBINACIONES REALES VERIFICADAS de la lista. JAMÁS inventes que un estilo se dicta en un distrito si no está en la lista de combinaciones reales.';

  const isLateNight = Boolean(params.isTomorrow || targetHour >= 23);
  const tomorrowWord = locale === 'en' ? 'tomorrow' : locale === 'pt' ? 'amanhã' : 'mañana';
  const targetDayName = params.targetWeekday || (isLateNight ? tomorrowWord : params.todayWeekday);

  const prompt = isLateNight
    ? `Eres el generador de sugerencias de búsqueda de Kynea, la primera plataforma integral de danza en Latinoamérica.
Son las ${targetHour}:00 (11:00 pm o noche avanzada). Las academias ya cerraron por hoy.
Por lo tanto, tus sugerencias deben enfocarse en MAÑANA ${targetDayName}, en el fin de semana o en aprender estilos desde cero.
Clases programadas para mañana ${targetDayName}:
- Estilos con clases: ${params.styles.slice(0, 8).join(', ')}.
${!isOnline ? `- Distritos con clases: ${params.districts.slice(0, 6).join(', ')}.\n` : ''}${combosHint}${onlineGuidance}- Niveles disponibles: ${params.levels.slice(0, 4).join(', ') || 'Principiante, Intermedio'}.
${params.hasEvening ? '- Hay clases disponibles en la tarde/noche.' : ''}
${params.hasMorning ? '- Hay clases disponibles en la mañana.' : ''}
${params.hasKids ? '- Hay clases infantiles / para niños.' : ''}
${params.hasBeginners ? '- Hay opciones para principiantes / desde cero.' : ''}

Genera exactamente 5 sugerencias de búsqueda rápida atractivas, variadas y naturales para los usuarios que exploran clases a esta hora de la noche.
Reglas estrictas de tiempo y formato:
1. Cada una debe comenzar con UN solo emoji representativo (ej. 💃, 🕺, ✨, 🔥, 🧘).
2. Son las ${targetHour}:00. Está ESTRICTAMENTE PROHIBIDO decir "hoy", "esta noche" o mencionar horas del día de hoy (como "a las 6pm").
3. Las sugerencias con día deben decir "mañana" o "mañana ${targetDayName.toLowerCase()}" o "este fin de semana", o ser búsquedas atemporales (ej. '💃 Salsa en Miraflores mañana', '🔥 Bachata principiante este fin de semana', '🧘 Soltar el estrés bailando').
4. ${ruleLocation}
5. JAMÁS menciones horas numéricas fijas (como 'a las 6pm').
6. Longitud entre 25 y 55 caracteres.
7. Escribe TODAS las sugerencias estrictamente en ${outputLanguage} (manteniendo intactos los nombres propios de distritos y estilos del catálogo).

Responde únicamente un JSON con formato: {"suggestions": ["...", "..."]}`
    : `Eres el generador de sugerencias de búsqueda de Kynea, la primera plataforma integral de danza en Latinoamérica.
Hoy es ${params.todayWeekday}. Hora actual: exactamente las ${targetHour}:00.
Clases programadas para hoy:
- Estilos con clases hoy: ${params.styles.slice(0, 8).join(', ')}.
${!isOnline ? `- Distritos con clases hoy: ${params.districts.slice(0, 6).join(', ')}.\n` : ''}${combosHint}${onlineGuidance}- Niveles disponibles: ${params.levels.slice(0, 4).join(', ') || 'Principiante, Intermedio'}.
${params.hasEvening ? '- Hay clases disponibles más tarde en la noche.' : ''}
${params.hasMorning ? '- Hay clases disponibles en la mañana.' : ''}
${params.hasKids ? '- Hay clases infantiles / para niños.' : ''}
${params.hasBeginners ? '- Hay opciones para principiantes / desde cero.' : ''}

Genera exactamente 5 sugerencias de búsqueda rápida atractivas, variadas y naturales para los usuarios que buscan bailar hoy ${params.todayWeekday}.
Reglas estrictas de tiempo y formato:
1. Cada una debe comenzar con UN solo emoji representativo (ej. 💃, 🕺, ✨, 🔥, 🧘).
2. Son las ${targetHour}:00. JAMÁS menciones horas o momentos del día que ya hayan pasado respecto a las ${targetHour}:00 (por ejemplo, si son las ${targetHour}:00, está ESTRICTAMENTE PROHIBIDO decir horas pasadas como 'a las 6pm' o 'en la mañana').
3. JAMÁS inventes horas numéricas fijas (como 'a las 6pm'). Si te refieres a un momento, usa 'esta tarde', 'esta noche' o 'más tarde' únicamente si aún no ha ocurrido hoy.
4. ${ruleLocation}
5. Longitud entre 25 y 55 caracteres.
6. Escribe TODAS las sugerencias estrictamente en ${outputLanguage} (manteniendo intactos los nombres propios de distritos y estilos del catálogo).

Responde únicamente un JSON con formato: {"suggestions": ["...", "..."]}`;

  for (const model of modelsToTry) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);

      const url = `${GEMINI_BASE_URL}/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: 'application/json',
          },
        }),
      });
      clearTimeout(timeoutId);

      if (!res.ok) continue;

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) continue;

      const parsed = JSON.parse(rawText);
      const suggestions = Array.isArray(parsed?.suggestions) ? parsed.suggestions : null;
      if (Array.isArray(suggestions) && suggestions.length >= 3) {
        const clean = suggestions
          .filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s: string) => s.trim().slice(0, 60))
          .slice(0, 5);

        if (clean.length >= 3) {
          setInCache(dynamicSuggestionsCache, cacheKey, clean);
          return clean;
        }
      }
    } catch {
      // Intentar el siguiente modelo o fallback silencioso
    }
  }

  return null;
}
