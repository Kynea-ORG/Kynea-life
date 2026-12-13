import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth/getUser';
import { getPublicClient } from '@/lib/supabase/public';
import { safeCache } from '@/lib/cache';
import { normalizeText, extractKeywords } from '@/lib/search/normalize';
import { withPublicProfilesFallback } from './publicView';
import type { Teacher, DanceStyle, StyleTranslations } from '@/lib/types';

// The caller's own dashboard profile — columns shared by DashboardLayout,
// AdminLayout/fetchIsAdmin, and most /dashboard/* pages (role, name,
// photo_url, is_admin, academia status, contact-visibility toggles).
// Memoized per-request like getUser(): before this, each of those files ran
// its own SELECT for a handful of these same columns, so one navigation
// could trigger 3-4 near-identical 'profiles' queries in series. Pages
// needing a richer profile (e.g. Perfil, with bio/redes/profile_styles)
// still run their own dedicated query — this only covers the common subset.
export const getCurrentProfile = cache(async () => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from('profiles')
    .select('id, name, role, photo_url, is_admin, academia_approved_at, academia_welcome_seen_at, show_whatsapp, show_spots, views_count')
    .eq('id', user.id)
    .single();
  return data;
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapTeacher(t: any): Teacher {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const profileStyles = (t.profile_styles ?? []) as any[];
  const styles = profileStyles
    .map((ps) => ps.dance_styles?.name as DanceStyle)
    .filter(Boolean);
  const styleTranslations: Record<string, StyleTranslations> = {};
  for (const ps of profileStyles) {
    const name = ps.dance_styles?.name as string | undefined;
    const tr = ps.dance_styles?.translations as StyleTranslations | null | undefined;
    if (name && tr && Object.keys(tr).length > 0) {
      styleTranslations[name] = tr;
    }
  }
  return {
    id:           t.id,
    slug:         t.slug ?? t.id,
    name:         t.name,
    type:         t.role as 'profesor' | 'academia',
    photo:        t.photo_url ?? '',
    photoPosition: t.photo_position || '50% 50%',
    photoZoom:    t.photo_zoom ?? 1,
    nationality:  t.nationality ?? undefined,
    bio:          t.bio ?? '',
    experience:   t.years_experience ?? 0,
    styles,
    ...(Object.keys(styleTranslations).length > 0 ? { styleTranslations } : {}),
    // En public_profiles (migración 102) whatsapp ya viene enmascarado a NULL
    // cuando show_whatsapp = false; mantenemos el guard aquí para el fallback
    // temporal contra profiles y filas parciales en tests.
    whatsapp:     t.show_whatsapp === false ? '' : (t.whatsapp ?? ''),
    // Same "only when selected" caveat as show_whatsapp above — defaults to
    // visible when the caller's SELECT doesn't include the column.
    showSpots:    t.show_spots !== false,
    email:        '',
    instagram:    t.instagram,
    tiktok:       t.tiktok,
    youtube:      t.youtube,
    website:      t.website,
    rating:       t.rating,
    totalClasses: t.total_classes,
    // Campos corporativos — undefined si el caller no los seleccionó (p.ej.
    // el sub-select de teacher en CLASS_SELECT), harmless para 'profesor'.
    teamSize:           t.team_size ?? undefined,
    branchCount:        t.branch_count ?? undefined,
    coverImage:         t.cover_image_url ?? undefined,
    coverImagePosition: t.cover_image_position || undefined,
    coverImageZoom:     t.cover_image_zoom ?? undefined,
    venueAddress:       t.venue?.address ?? undefined,
    venueDistrict:      t.venue?.district ?? undefined,
    venueCity:          t.venue?.city ?? undefined,
    venueLat:           t.venue?.lat ?? undefined,
    venueLng:           t.venue?.lng ?? undefined,
    academiaApprovedAt: t.academia_approved_at ?? undefined,
  };
}

export const PROFILE_SELECT = `
  id, slug, name, role, photo_url, photo_position, photo_zoom, bio, years_experience,
  nationality, whatsapp, show_whatsapp, instagram, tiktok, youtube, website,
  team_size, branch_count, cover_image_url, cover_image_position, cover_image_zoom,
  academia_approved_at,
  profile_styles(style_id, dance_styles(name, translations))
`;

export interface TeacherClassActivity { count: number; lastPublishedAt: string | null }

// Pure — no I/O, so it's unit-testable without mocking Supabase. Groups raw
// classes rows (status='published', not expired) by teacher_id.
export function aggregateActiveClassCounts(
  rows: { teacher_id: string; published_at: string | null }[]
): Map<string, TeacherClassActivity> {
  const map = new Map<string, TeacherClassActivity>();
  for (const row of rows) {
    const entry = map.get(row.teacher_id) ?? { count: 0, lastPublishedAt: null };
    entry.count += 1;
    if (row.published_at && (!entry.lastPublishedAt || row.published_at > entry.lastPublishedAt)) {
      entry.lastPublishedAt = row.published_at;
    }
    map.set(row.teacher_id, entry);
  }
  return map;
}

// Pure — no I/O. Drops teachers with zero active classes, then orders by
// most active classes first, tie-broken by most recently published — there's
// no rating/popularity system in this schema to sort by instead (see Notion
// task "Home: ordenar/filtrar profesores destacados").
export function filterAndRankByActiveClasses(
  teachers: Teacher[],
  activityByTeacherId: Map<string, TeacherClassActivity>,
  limit: number
): Teacher[] {
  return teachers
    .filter(t => (activityByTeacherId.get(t.id)?.count ?? 0) > 0)
    .sort((a, b) => {
      const aAct = activityByTeacherId.get(a.id)!;
      const bAct = activityByTeacherId.get(b.id)!;
      if (bAct.count !== aAct.count) return bAct.count - aAct.count;
      return (bAct.lastPublishedAt ?? '').localeCompare(aAct.lastPublishedAt ?? '');
    })
    .slice(0, limit);
}

async function getFeaturedProfiles(role: 'profesor' | 'academia', limit?: number): Promise<Teacher[]> {
  const supabase = getPublicClient();

  // Home's featured-profesor row is a curated preview (unlike the unlimited
  // call below, used by the "/profesores" directory, which must list
  // everyone including brand-new profiles) — it should only surface
  // profesores who actually have something bookable right now.
  const filterByActiveClasses = role === 'profesor' && limit !== undefined;

  const { data, error } = await withPublicProfilesFallback(source => {
    let query = supabase
      .from(source)
      .select(PROFILE_SELECT)
      .eq('role', role);

    // Las academias deben haber sido aprobadas por el admin para figurar en la lista pública
    if (role === 'academia') {
      query = query.not('academia_approved_at', 'is', null);
    }

    // No limit = every profile with this role. When filtering by activity we
    // also skip the DB-level limit here — the real limit only applies after
    // ranking by class activity, below.
    if (limit !== undefined && !filterByActiveClasses) query = query.limit(limit);

    return query;
  });
  if (error) {
    console.error('fetchFeaturedProfiles error:', error.message);
    return [];
  }
  const teachers = (data ?? []).map(mapTeacher);
  if (!filterByActiveClasses) return teachers;

  // Current scale (tens of profesores) makes an unbounded fetch here trivial;
  // revisit with a DB-side aggregate if the profesor count grows a lot.
  const { data: classRows, error: classError } = await supabase
    .from('classes')
    .select('teacher_id, published_at')
    .eq('status', 'published')
    .or('end_date.is.null,end_date.gte.today')
    .in('teacher_id', teachers.map(t => t.id));
  if (classError) {
    console.error('fetchFeaturedProfiles (activity) error:', classError.message);
    return [];
  }
  const activity = aggregateActiveClassCounts(classRows ?? []);
  return filterAndRankByActiveClasses(teachers, activity, limit as number);
}

export const fetchFeaturedProfiles = safeCache(
  getFeaturedProfiles,
  ['featured_profiles'],
  { revalidate: 600, tags: ['profiles'] }
);

async function getTeacherBySlug(slug: string): Promise<Teacher | null> {
  const supabase = getPublicClient();
  const { data, error } = await withPublicProfilesFallback(source =>
    supabase
      .from(source)
      .select(PROFILE_SELECT)
      .eq('slug', slug)
      .single(),
  );
  if (error || !data) return null;

  // Sede principal — solo relevante para academia, y se busca aparte en vez
  // de un embed porque venues no tiene una FK única hacia profiles desde acá
  // (es owner_id, uno-a-muchos) y queremos filtrar por is_primary sin pelear
  // con la sintaxis de embed filtrado de PostgREST.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let venue: any = null;
  if (data.role === 'academia') {
    const { data: venueRow } = await supabase
      .from('venues')
      .select('address, district, city, lat, lng')
      .eq('owner_id', data.id)
      .eq('is_primary', true)
      .maybeSingle();
    venue = venueRow;
  }

  return mapTeacher({ ...data, venue });
}

export const fetchTeacherBySlug = safeCache(
  getTeacherBySlug,
  ['teacher_by_slug'],
  { revalidate: 600, tags: ['profiles'] }
);

// Academias con coordenadas reales en su sede principal — para pintarlas
// como pines en la vista Mapa de /clases (ver ClasesMapView.tsx). Academias
// sin lat/lng (dirección cargada como texto libre antes del autocompletado
// de Google, o que nunca completaron esa sección) simplemente no aparecen
// — no inventamos una ubicación aproximada.
async function getAcademiasWithLocation(): Promise<Teacher[]> {
  const supabase = getPublicClient();
  const { data, error } = await withPublicProfilesFallback(source =>
    supabase
      .from(source)
      .select(`${PROFILE_SELECT}, venues!inner(address, district, city, lat, lng, is_primary)`)
      .eq('role', 'academia')
      .not('academia_approved_at', 'is', null)
      .eq('venues.is_primary', true)
      .not('venues.lat', 'is', null)
      .not('venues.lng', 'is', null),
  );
  if (error) {
    console.error('fetchAcademiasWithLocation error:', error.message);
    return [];
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data ?? []).map((row: any) => {
    const venue = Array.isArray(row.venues) ? row.venues[0] : row.venues;
    return mapTeacher({ ...row, venue });
  });
}

export const fetchAcademiasWithLocation = safeCache(
  getAcademiasWithLocation,
  ['academias_with_location'],
  { revalidate: 600, tags: ['profiles'] }
);

const PROFILE_SEARCH_CANDIDATE_LIMIT = 24;
const PROFILE_SEARCH_ROLE_LIMIT = 6;

/**
 * Elimina caracteres reservados de la sintaxis de filtros .or() de PostgREST
 * y comodines de ILIKE para evitar filtros malformados o inyección de operadores.
 */
export function sanitizePostgrestIlike(value: string): string {
  return value
    .replace(/[%*,()"'\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildProfileSearchOrFilter(query: string): {
  orFilter: string;
  keywords: string[];
} {
  const trimmed = query.trim();
  const keywords = extractKeywords(trimmed);
  const conds = new Set<string>();

  const safeTrimmed = sanitizePostgrestIlike(trimmed);
  if (safeTrimmed) {
    conds.add(`name.ilike.%${safeTrimmed}%`);
  }

  const safeKeywords = keywords.map(sanitizePostgrestIlike).filter(Boolean);
  if (safeKeywords.length > 0) {
    if (safeKeywords.length > 1) {
      const allKeywordsCondition = safeKeywords.map(kw => `name.ilike.%${kw}%`).join(',');
      conds.add(`and(${allKeywordsCondition})`);
    }
    const significant = safeKeywords.filter(kw => kw.length >= 3);
    for (const kw of significant) {
      conds.add(`name.ilike.%${kw}%`);
    }
  }

  return {
    orFilter: [...conds].join(','),
    keywords,
  };
}

function countWordPrefixMatches(normalizedName: string, keywords: string[]): number {
  if (keywords.length === 0) return 0;
  const words = normalizedName.split(/[\s/\-_]+/).filter(Boolean);
  return keywords.filter(kw => words.some(w => w.startsWith(kw))).length;
}

export function rankProfileMatches(
  matches: Teacher[],
  query: string,
  keywords: string[] = extractKeywords(query)
): Teacher[] {
  const normalizedQuery = normalizeText(query);
  return [...matches].sort((a, b) => {
    const aNorm = normalizeText(a.name);
    const bNorm = normalizeText(b.name);

    // 1. Coincidencia exacta normalizada
    const aExact = aNorm === normalizedQuery ? 1 : 0;
    const bExact = bNorm === normalizedQuery ? 1 : 0;
    if (aExact !== bExact) return bExact - aExact;

    // 2. Frase completa contenida
    const aPhrase = normalizedQuery && aNorm.includes(normalizedQuery) ? 1 : 0;
    const bPhrase = normalizedQuery && bNorm.includes(normalizedQuery) ? 1 : 0;
    if (aPhrase !== bPhrase) return bPhrase - aPhrase;

    // 3. Mayor cantidad de tokens coincidentes
    const aTokenHits = keywords.filter(kw => aNorm.includes(kw)).length;
    const bTokenHits = keywords.filter(kw => bNorm.includes(kw)).length;
    if (aTokenHits !== bTokenHits) return bTokenHits - aTokenHits;

    // 4. Desempate por prefijo de palabra (ej. "ari" al inicio de "Aridancestudio")
    const aPrefixHits = countWordPrefixMatches(aNorm, keywords);
    const bPrefixHits = countWordPrefixMatches(bNorm, keywords);
    if (aPrefixHits !== bPrefixHits) return bPrefixHits - aPrefixHits;

    return aNorm.localeCompare(bNorm);
  });
}

// Búsqueda por nombre de profesor/academia — usada tanto por el resolver del
// buscador (Home, botón "Buscar"/Enter) como por /resultados.
// Limpia palabras de rol y stopwords, buscando por coincidencia de tokens
// individuales (>= 3 letras) y frase completa para tolerar nombres parciales.
export async function searchProfilesByName(query: string): Promise<Teacher[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const { orFilter, keywords } = buildProfileSearchOrFilter(trimmed);
  if (!orFilter) return [];

  const supabase = getPublicClient();

  const [{ data: profesores }, { data: academias }] = await Promise.all([
    withPublicProfilesFallback(source =>
      supabase
        .from(source)
        .select(PROFILE_SELECT)
        .eq('role', 'profesor')
        .or(orFilter)
        .limit(PROFILE_SEARCH_CANDIDATE_LIMIT),
    ),
    withPublicProfilesFallback(source =>
      supabase
        .from(source)
        .select(PROFILE_SELECT)
        .eq('role', 'academia')
        .not('academia_approved_at', 'is', null)
        .or(orFilter)
        .limit(PROFILE_SEARCH_CANDIDATE_LIMIT),
    ),
  ]);

  const rankedProfesores = rankProfileMatches(
    (profesores ?? []).map(mapTeacher),
    trimmed,
    keywords
  ).slice(0, PROFILE_SEARCH_ROLE_LIMIT);

  const rankedAcademias = rankProfileMatches(
    (academias ?? []).map(mapTeacher),
    trimmed,
    keywords
  ).slice(0, PROFILE_SEARCH_ROLE_LIMIT);

  return rankProfileMatches(
    [...rankedProfesores, ...rankedAcademias],
    trimmed,
    keywords
  );
}
