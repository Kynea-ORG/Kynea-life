import { headers } from 'next/headers';
import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import { buildAlternates } from '@/lib/i18n/metadata';
import { searchClassesWithAi } from '@/lib/ai/searchService';
import { searchBudget, within } from '@/lib/ai/budget';
import { classSearchIntent, hasNoRequirements } from '@/lib/search/normalize';
import { parseFilterParams } from '@/lib/ai/filterParams';
import { findRelaxations } from '@/lib/ai/relaxations';
import { slimHomeDanceStyle } from '@/lib/classes/homePayload';
import { fetchPublishedClasses } from '@/lib/classes/queries';
import { fetchDanceStyles } from '@/lib/catalog/queries';
import { buildStyleTranslationsMap } from '@/lib/i18n/catalog';
import { computeCatalogSignals } from '@/lib/search/catalogSignals';
import { formatRefinedTitle } from '@/lib/ai/refinedTitle';
import { searchProfilesByName } from '@/lib/profiles/queries';
import { getClientIpFromHeaders } from '@/lib/ratelimit';
import ResultadosClient from './ResultadosClient';

const CATALOG_CLIENT_NAMESPACES = ['common', 'header', 'catalog', 'booking'] as const;
const METADATA_STYLES_BUDGET_MS = 1000;
const INITIAL_PROFILES_BUDGET_MS = 1500;
const INITIAL_STYLES_BUDGET_MS = 1500;
const INITIAL_CATALOG_BUDGET_MS = 1800;
const POST_AI_BUDGET_MS = 2500;
const POST_AI_TEACHER_MIN_MS = 1200;
const POST_AI_CANDIDATES_MIN_MS = 1500;
const POST_AI_RELAXATIONS_MAX_MS = 800;
const POST_AI_RELAXATIONS_MIN_MS = 500;
const POST_AI_SUGGESTED_MIN_MS = 1000;

export async function generateMetadata({
  params: routeParams,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const [{ locale: rawLocale }, params] = await Promise.all([routeParams, searchParams]);
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const query = (params.q as string | undefined)?.trim() || '';
  const { filters, tags, refined } = parseFilterParams(params);
  const [t, styleTranslations] = await Promise.all([
    getTranslations({ locale, namespace: 'catalog' }),
    refined ? within(fetchDanceStyles().then(buildStyleTranslationsMap), METADATA_STYLES_BUDGET_MS, {}) : Promise.resolve({}),
  ]);
  const displayTitle = refined ? formatRefinedTitle(filters, tags, locale, styleTranslations) : query;

  return {
    title: displayTitle ? t('meta.resultsTitle', { query: displayTitle }) : t('meta.resultsDefaultTitle'),
    alternates: buildAlternates('/resultados', locale),
    // Página dinámica sobre texto arbitrario del visitante — mismo criterio
    // que categorías vacías/clases vencidas (ver docs/TASKS.md): no vale la
    // pena indexarla, es contenido delgado y duplicado por definición.
    robots: { index: false, follow: true },
  };
}

// Adónde cae una búsqueda AMBIGUA o en lenguaje natural
// — ver lib/search/resolveSearch.ts, que decide cuándo NO caer acá (estilo
// exacto → /clases?style=; profesor/academia exacto → su perfil directo).
export default async function ResultadosPage({
  params: routeParams,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale: rawLocale }, params] = await Promise.all([routeParams, searchParams]);
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  const query = (params.q as string | undefined)?.trim() || '';
  const city = (params.city as string | undefined) || undefined;

  if (!query) redirect({ href: '/clases', locale });

  const headerList = await headers();
  const userTimezone = headerList.get('x-vercel-ip-timezone') || 'America/Lima';
  const clientIp = getClientIpFromHeaders(headerList);

  // r=1 → el usuario editó los chips: se respetan sus filtros y no se vuelve a llamar a Gemini
  const { filters, tags, refined } = parseFilterParams(params);

  // Una promesa por ámbito y petición. Las señales de IA y el predictor
  // comparten el catálogo global y los estilos; los perfiles y alternativas respetan city.
  let catalog: ReturnType<typeof fetchPublishedClasses> | undefined;
  const loadCatalog = () => (catalog ??= fetchPublishedClasses());
  let danceStylesPromise: ReturnType<typeof fetchDanceStyles> | undefined;
  const loadDanceStyles = () => (danceStylesPromise ??= fetchDanceStyles());
  let localCatalog: ReturnType<typeof fetchPublishedClasses> | undefined;
  const loadLocalCatalog = () => city ? (localCatalog ??= fetchPublishedClasses({ city })) : loadCatalog();

  const [aiSearchResult, profiles, danceStyles, published] = await Promise.all([
    searchClassesWithAi(query, {
      city,
      userTimezone,
      locale,
      clientIp,
      loadCatalog,
      loadDanceStyles,
      refinement: refined ? { filters, tags } : undefined,
    }),
    within(searchProfilesByName(query), INITIAL_PROFILES_BUDGET_MS, []),
    within(loadDanceStyles(), INITIAL_STYLES_BUDGET_MS, []),
    within(loadCatalog(), INITIAL_CATALOG_BUDGET_MS, []),
  ]);

  // Presupuesto independiente posterior a la IA para no heredar 0 ms tras búsquedas en frío.
  const postAiRemainingMs = searchBudget(POST_AI_BUDGET_MS);
  const styleTranslations = buildStyleTranslationsMap(danceStyles);
  const activeNames = new Set(published.flatMap(cls => [cls.style, ...(cls.secondaryStyles ?? []).map(s => s.name)]));
  const searchStyles = danceStyles.filter(s => activeNames.has(s.name)).map(s => slimHomeDanceStyle(s, locale));
  const displayTitle = refined ? formatRefinedTitle(filters, tags, locale, styleTranslations) : query;

  // Si encontramos profesores o academias reales en la base de datos, la búsqueda
  // SIEMPRE es válida (invalida un posible falso positivo de isOutOfDomain de la IA)
  const matchedAnyProfile = profiles.length > 0;
  const isOutOfDomain = matchedAnyProfile ? false : Boolean(aiSearchResult.interpretation?.isOutOfDomain);

  // Separar perfiles
  const profesores = isOutOfDomain ? [] : profiles.filter(p => p.type === 'profesor');
  const academias = isOutOfDomain ? [] : profiles.filter(p => p.type === 'academia');

  // Si encontramos un perfil destacado (ej. "Mi Herencia Afro y Peruana"), buscar sus clases publicadas
  const targetProfile = academias[0] || profesores[0];
  const constraint = refined ? filters : classSearchIntent(query);
  const type = constraint.type ?? aiSearchResult.interpretation?.filters.type;
  const teacherClasses = targetProfile
    ? (await within(loadLocalCatalog(), Math.max(postAiRemainingMs(), POST_AI_TEACHER_MIN_MS), [])).filter(c =>
        c.teacher?.id === targetProfile.id && (!type || c.type === type)
        && (!constraint.noRequirements || hasNoRequirements(c.requirements)))
    : [];

  // Clases restantes que no sean del profesor o academia principal para la sección "Otras clases recomendadas"
  const teacherClassIds = new Set(teacherClasses.map(c => c.id));
  const isDirectProfile = Boolean(aiSearchResult.interpretation?.isDirectProfileSearch);
  // Un organizador externo puede parecer un nombre de perfil al modelo,
  // pero sólo existe en el índice de clases (teacher_id nulo).
  const candidates = isDirectProfile && !matchedAnyProfile
    ? await within(fetchPublishedClasses({ query, city }), Math.max(postAiRemainingMs(), POST_AI_CANDIDATES_MIN_MS), [])
    : aiSearchResult.classes;
  const otherClasses = matchedAnyProfile && isDirectProfile
    ? []
    : candidates.filter(c => !teacherClassIds.has(c.id) && (!type || c.type === type));
  // Lista unificada para la cantidad global de resultados: primero las de la academia/profesor, luego las demás
  const allClasses = [...teacherClasses, ...otherClasses];

  const noClasses = allClasses.length === 0;
  const interpreted = aiSearchResult.interpretation;
  const [relaxations, suggestedStyles] = noClasses
    ? await Promise.all([
        !isOutOfDomain
          ? findRelaxations({
              query,
              city,
              budgetMs: Math.min(POST_AI_RELAXATIONS_MAX_MS, Math.max(postAiRemainingMs(), POST_AI_RELAXATIONS_MIN_MS)),
              filters: interpreted?.filters ?? (refined ? filters : {}),
              tags: interpreted?.matchBadges ?? [],
              locale,
              styleTranslations,
              search: async o => (await searchClassesWithAi(query, { city: o.city, userTimezone, locale, clientIp, loadCatalog, loadDanceStyles, refinement: { filters: o.filters, tags: o.tags } })).classes.length,
            })
          : Promise.resolve([]),
        within(loadLocalCatalog(), Math.max(postAiRemainingMs(), POST_AI_SUGGESTED_MIN_MS), [])
          .then(cs => computeCatalogSignals(cs).styles.slice(0, 6).map(s => s.name))
          .catch(() => [] as string[]),
      ])
    : [[], [] as string[]];

  const [t, allMessages] = await Promise.all([
    getTranslations({ locale, namespace: 'catalog' }),
    getMessages(),
  ]);

  // Si la IA dijo fuera de dominio pero teníamos un perfil real, generamos un resumen natural
  const aiSummary = isOutOfDomain
    ? aiSearchResult.aiSummary
    : matchedAnyProfile && aiSearchResult.interpretation?.isOutOfDomain
      ? targetProfile.type === 'academia'
        ? t('results.aiProfileSummaryAcademy', { name: targetProfile.name })
        : t('results.aiProfileSummaryTeacher', { name: targetProfile.name })
      : aiSearchResult.aiSummary;

  const catalogMessages = pickNamespaces(allMessages, CATALOG_CLIENT_NAMESPACES);

  return (
    <NextIntlClientProvider locale={locale} messages={catalogMessages}>
      <ResultadosClient
        query={query}
        displayTitle={displayTitle}
        searchStyles={searchStyles}
        city={city}
        isOutOfDomain={isOutOfDomain}
        relaxations={relaxations}
        suggestedStyles={suggestedStyles}
        styleTranslations={styleTranslations}
        interpretedFilters={aiSearchResult.interpretation?.filters ?? (refined ? filters : null)}
        interpretedTags={aiSearchResult.interpretation?.matchBadges ?? (refined ? tags : [])}
        classes={allClasses}
        teacherClasses={teacherClasses}
        otherClasses={otherClasses}
        targetProfileName={targetProfile?.name ?? null}
        profesores={profesores}
        academias={academias}
        aiSummary={aiSummary}
        matchBadges={aiSearchResult.matchBadges}
      />
    </NextIntlClientProvider>
  );
}

