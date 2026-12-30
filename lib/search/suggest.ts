import { createClient } from '@/lib/supabase/client';
import type { ClassType, DbDanceStyle, StyleTranslations } from '@/lib/types';
import { normalizeText } from './normalize';

export type SearchStyleOption = Pick<DbDanceStyle, 'id' | 'name' | 'slug'> & {
  translations?: StyleTranslations | null;
};
export interface SuggestedClass {
  id: string;
  slug: string;
  title: string;
  type: ClassType;
  teacherId: string | null;
  styleSlug: string;
  mainStyle: Omit<SearchStyleOption, 'id'> | null;
}
export interface SuggestedProfile {
  id: string;
  slug: string;
  name: string;
  role: 'profesor' | 'academia';
  photo: string | null;
}
export type RemoteSuggestions = { classes: SuggestedClass[]; profiles: SuggestedProfile[] };

export function normalizeQuery(query: string) {
  return normalizeText(query.replace(/\p{Cc}/gu, ' ')).replace(/\s+/g, ' ');
}

export function canSuggestRemotely(normalized: string) {
  const length = Array.from(normalized).length;
  return length >= 2 && length <= 120 && new TextEncoder().encode(normalized).length <= 512;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !/\p{Cc}/u.test(value);
}

function validSlug(value: unknown): value is string {
  return nonEmpty(value) && !/[\s/\\?#]/.test(value) && value !== '.' && value !== '..';
}

const types = new Set<string>(['taller', 'clase-suelta', 'programa', 'masterclass', 'evento', 'workshop'] satisfies ClassType[]);
function isClassType(value: unknown): value is ClassType {
  return typeof value === 'string' && types.has(value);
}

function parseClass(row: unknown): SuggestedClass | null {
  if (!isRecord(row) || !nonEmpty(row.id) || !validSlug(row.slug) || !nonEmpty(row.title) ||
      !isClassType(row.type) || !validSlug(row.style_slug) ||
      !(row.teacher_id === null || nonEmpty(row.teacher_id))) return null;
  const style = row.main_style;
  let mainStyle: SuggestedClass['mainStyle'] = null;
  if (style !== null) {
    if (!isRecord(style) || !nonEmpty(style.name) || style.slug !== row.style_slug) return null;
    const translations: StyleTranslations = {};
    if (isRecord(style.translations)) {
      for (const locale of ['es', 'en', 'pt']) {
        const label = style.translations[locale];
        if (nonEmpty(label)) translations[locale] = label.trim();
      }
    }
    mainStyle = { name: style.name, slug: row.style_slug, translations };
  }
  return { id: row.id, slug: row.slug, title: row.title, type: row.type,
    teacherId: row.teacher_id, styleSlug: row.style_slug, mainStyle };
}

function parseProfile(row: unknown): SuggestedProfile | null {
  if (!isRecord(row) || !nonEmpty(row.id) || !validSlug(row.slug) || !nonEmpty(row.name) ||
      (row.role !== 'profesor' && row.role !== 'academia') ||
      !(row.photo_url === null || nonEmpty(row.photo_url))) return null;
  return { id: row.id, slug: row.slug, name: row.name, role: row.role, photo: row.photo_url };
}

export function parseSuggestRpcResponse(data: unknown): RemoteSuggestions {
  if (!isRecord(data) || !Array.isArray(data.classes) || !Array.isArray(data.profiles)) {
    throw new Error('Invalid suggest_home_search response');
  }
  return {
    classes: data.classes.map(parseClass).filter(row => row !== null),
    profiles: data.profiles.map(parseProfile).filter(row => row !== null),
  };
}

// El payload slim solo incluye la traducción del idioma actual.
export function matchStylesLocally(query: string, styles: SearchStyleOption[], limit = 4) {
  const q = normalizeQuery(query);
  if (!q) return [];
  function rank(label: string) {
    const text = normalizeQuery(label);
    if (text === q) return 0;
    if (text.startsWith(q)) return 1;
    if (text.includes(' ' + q)) return 2;
    return text.includes(q) ? 3 : 4;
  }
  return styles.map(style => ({
    style,
    rank: Math.min(rank(style.name), rank(style.slug.replace(/-/g, ' ')),
      ...Object.values(style.translations ?? {}).filter(nonEmpty).map(rank)),
  })).filter(item => item.rank < 4).sort((a, b) => a.rank - b.rank)
    .slice(0, limit).map(item => item.style);
}

type RequestEntry = {
  controller: AbortController;
  promise: Promise<RemoteSuggestions>;
  subscribers: number;
};
const inFlight = new Map<string, RequestEntry>();

async function request(query: string, signal: AbortSignal) {
  const { data, error } = await createClient().rpc('suggest_home_search', { p_query: query }).abortSignal(signal);
  if (error) throw error;
  return parseSuggestRpcResponse(data);
}

function startRequest(query: string): RequestEntry {
  const controller = new AbortController();
  const { signal } = controller;
  // El límite también se cumple si el transporte no respeta abort().
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const timer = setTimeout(() => controller.abort(new DOMException('Search timeout', 'TimeoutError')), 4000);
  const promise = Promise.race([request(query, signal), aborted]).finally(() => {
    clearTimeout(timer);
    if (inFlight.get(query)?.controller === controller) inFlight.delete(query);
  });
  const entry = { controller, promise, subscribers: 0 };
  inFlight.set(query, entry);
  return entry;
}

export async function fetchRemoteSuggestions(query: string, signal?: AbortSignal): Promise<RemoteSuggestions> {
  signal?.throwIfAborted();
  const key = normalizeQuery(query);
  if (!canSuggestRemotely(key)) return { classes: [], profiles: [] };
  const entry = inFlight.get(key) ?? startRequest(key);
  entry.subscribers++;
  return new Promise((resolve, reject) => {
    function onAbort() {
      // A→B→A puede volver a suscribirse antes del finally de la primera A.
      if (--entry.subscribers === 0 && inFlight.get(key) === entry) {
        inFlight.delete(key);
        entry.controller.abort();
      }
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    entry.promise.then(resolve, reject).finally(() => signal?.removeEventListener('abort', onAbort));
  });
}
