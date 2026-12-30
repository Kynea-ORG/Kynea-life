import { CLASS_TYPES, type ClassType } from '@/lib/types';

// Shared text-normalization for search matching — strips accents/case so
// "salsa", "Salsa" and "sálsa" all compare equal, and pulls the meaningful
// words out of a natural-language search phrase so intent behind something
// like "clases de salsa" or "profesor Zeus Villanueva" can still be matched
// against a plain style/profile name.

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// Filler words people type around their real intent — verbs, articles,
// prepositions, and generic dance/role nouns that never narrow down a
// specific style, profesor or academia by themselves. None of these is
// itself a dance style or a name in the catalog, so dropping them never
// costs us a real match.
const STOPWORDS = new Set([
  // Español
  'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'al',
  'en', 'con', 'sin', 'para', 'por', 'y', 'o', 'u', 'que', 'se', 'mi', 'tu', 'su',
  'quiero', 'quisiera', 'busco', 'buscar', 'necesito', 'deseo', 'encontrar',
  'aprender', 'bailar', 'baile', 'danza', 'clase', 'clases', 'curso', 'cursos',
  'taller', 'talleres',
  'profesor', 'profesora', 'profesores', 'profesoras', 'profe', 'profes',
  'instructor', 'instructora', 'instructores', 'instructoras',
  'academia', 'academias', 'estudio', 'estudios', 'escuela', 'escuelas',
  'cerca', 'cercano', 'cercanos', 'cercana', 'cercanas',
  // English
  'the', 'an', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'without', 'by', 'from',
  'and', 'or', 'that', 'my', 'your', 'some', 'any',
  'want', 'need', 'looking', 'look', 'find', 'search', 'learn', 'take', 'try', 'start',
  'dance', 'dancing', 'class', 'classes', 'lesson', 'lessons', 'course', 'courses',
  'workshop', 'workshops', 'session', 'sessions',
  'teacher', 'teachers', 'instructors', 'coach', 'coaches',
  'academy', 'academies', 'studio', 'studios', 'school', 'schools',
  'near', 'nearby', 'around', 'close',
  // Português (sem acentos após normalizeText)
  'do', 'da', 'dos', 'das', 'no', 'na', 'nos', 'nas', 'os', 'as',
  'um', 'uma', 'uns', 'umas', 'ao', 'aos', 'em', 'com', 'sem',
  'pelo', 'pela', 'pelos', 'pelas', 'ou', 'meu', 'minha', 'teu', 'sua', 'seu',
  'quero', 'gostaria', 'procuro', 'procurar', 'procurando', 'preciso', 'desejo',
  'dancar', 'fazer', 'danca', 'aula', 'aulas', 'oficina', 'oficinas',
  'professor', 'professora', 'professores', 'professoras',
  'instrutor', 'instrutora', 'instrutores', 'instrutoras',
  'escola', 'escolas', 'perto', 'proximo', 'proxima', 'proximos', 'proximas',
]);

// Extracts, in order of first appearance and de-duplicated, the words that
// actually carry search intent — e.g. "clases de salsa" -> ["salsa"],
// "quiero un profesor de bachata cerca" -> ["bachata"]. An empty result
// means the whole phrase was filler (or already just one bare keyword),
// which the caller should treat as "cleaning found nothing new to try".
export function extractKeywords(query: string): string[] {
  const normalized = normalizeText(query);
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const word of normalized.split(/\s+/)) {
    if (word.length > 1 && !STOPWORDS.has(word) && !seen.has(word)) {
      seen.add(word);
      keywords.push(word);
    }
  }
  return keywords;
}

// The keywords a free-text search should actually run with — extractKeywords
// with a safety-net fallback to the whole normalized phrase on the rare
// query that's somehow all filler, so it still gets tried verbatim instead
// of silently matching nothing.
export function searchKeywords(query: string): string[] {
  const keywords = extractKeywords(query);
  if (keywords.length) return keywords;
  const whole = normalizeText(query);
  return whole ? [whole] : [];
}

// Coincidencia local para los consumidores que ya tienen el texto completo.
export function matchesAllKeywords(keywords: string[], haystack: string): boolean {
  if (!keywords.length) return true;
  const normalizedHaystack = normalizeText(haystack);
  return keywords.every(kw => normalizedHaystack.includes(kw));
}

export function isClassType(value: unknown): value is ClassType {
  return CLASS_TYPES.some(type => type === value);
}

// M37: "clase" sin calificativo sigue siendo genérico. No alterar el análisis
// compartido por perfiles ni las redirecciones del buscador clásico.
const TYPE_PATTERNS: [ClassType, RegExp][] = [
  ['clase-suelta', /\b(?:clases?[ -]sueltas?|aulas? avulsas?|drop[ -]?ins?|single classes|single class)\b/g],
  ['masterclass', /\b(?:master[ -]?class(?:es)?|clases? magistral(?:es)?|aulas? magnas?)\b/g],
  ['workshop', /\bworkshops?\b/g],
  // En portugués "oficina" equivale a taller, pero en español "la/mi oficina" es lugar de trabajo.
  ['taller', /\btaller(?:es)?\b|(?<!\b(?:la|mi|tu|su|esta|esa|una|las|mis|tus|sus)\s+)\boficinas?\b/g],
  ['programa', /\b(?:program(?:a|me)?s?|cursos?|courses?)\b/g],
  ['evento', /\beventos?\b|\bevents?\b/g],
];

// El wizard guarda la ausencia de experiencia necesaria como una opción de
// requirements. Si además hay una exigencia real, la clase sí tiene requisitos.
export function hasNoRequirements(values?: string[] | null) {
  return !values?.some(value => !['', 'sin experiencia previa', 'sin requisitos'].includes(normalizeText(value)));
}

export function classSearchIntent(query: string) {
  let text = normalizeText(query).replace(/\s+/g, ' ');
  const without = /\b(?:sin (?:pre[- ]?)?requisitos?|sem (?:pre[- ]?)?requisitos?|(?:no|without) (?:requirements?|prerequisites?))\b/;
  const noRequirements = without.test(text);
  text = text.replace(without, ' ');
  const match = TYPE_PATTERNS.find(([, pattern]) => text.search(pattern) !== -1);
  if (match) text = text.replace(match[1], ' ');
  const keywords = match || noRequirements ? extractKeywords(text) : searchKeywords(text);
  return { type: match?.[0], noRequirements, lexical: keywords.join(' ') || null };
}
