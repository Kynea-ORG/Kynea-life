// lib/ai/domainGuard.ts
//
// Validador de dominio para el motor de búsqueda de Kynea.
// Kynea es una plataforma integral para el ecosistema del baile y la danza en Latinoamérica.
// Esta guarda previene falsos positivos y falsos negativos al detectar consultas
// fuera de dominio (ej. programación, recetas, medicina, tareas escolares).

import type { DbDanceStyle } from '@/lib/types';

export type DomainGuardStyle =
  | string
  | Pick<DbDanceStyle, 'name' | 'slug' | 'translations'>;

// 1. Estilos y verbos de baile inequívocos (máxima prioridad)
const CORE_DANCE_TERMS = [
  'bailar',
  'baile',
  'danzar',
  'danza',
  'academia',
  'academias',
  'profesor',
  'profesora',
  'profesores',
  'profesoras',
  'profe',
  'instructor',
  'instructora',
  'coreografia',
  'coreografias',
  'bailes',
  'danzas',
  'salsa',
  'bachata',
  'heels',
  'reggaeton',
  'hip hop',
  'hiphop',
  'ballet',
  'flamenco',
  'afro',
  'afroperuano',
  'afroperuana',
  'danzas afroperuanas',
  'danza aerea',
  'danzas aereas',
  'danzas arabes',
  'contemporaneo',
  'urbano',
  'k-pop',
  'kpop',
  'twerk',
  'dancehall',
  'cumbia',
  'tango',
  'marinera',
  'festejo',
  'jazz',
  'tap',
  'pole dance',
  'poledance',
  'zumba',
  'danzas folkloricas',
  'danzas folcloricas',
  'folklore',
  'folclor',
  'capoeira',
  'merengue',
  'chachacha',
  'kizomba',
  'house dance',
  'locking',
  'popping',
  'waacking',
  'voguing',
  'vogue',
  // English dance terms
  'dance',
  'dancing',
  'dancer',
  'dancers',
  'choreography',
  'choreo',
  'contemporary',
  'ballroom',
  'belly dance',
  'aerial dance',
  'dance studio',
  'dance academy',
  'dance teacher',
  'dance instructor',
  // Portuguese dance terms
  'danca',
  'dancar',
  'dancarina',
  'dancarino',
  'aula de danca',
  'aulas de danca',
  'escola de danca',
  'academia de danca',
  'professor de danca',
  'professora de danca',
  'danca de salao',
  'danca do ventre',
  'samba',
  'forro',
  'zouk',
  'lambada',
  'gafieira',
];

// 2. Patrones inequívocos de dominios ajenos al baile
const OUT_OF_DOMAIN_PATTERNS: { regex: RegExp; category: string }[] = [
  // Tecnología, programación y software (es / en / pt)
  {
    regex: /\b(json|sql|mysql|postgresql|mongodb|python|javascript|typescript|react|html|css|php|java|c\+\+|rust|golang|docker|kubernetes|aws|azure|git|github|gitlab|npm|pip|api|apis|endpoint|endpoints|frontend|backend|fullstack|dataframe|machine learning|deep learning|algoritmo|algoritmos|algorithm|algorithms|compilador|compiler|debugging?|variable|variables|array|arrays|programar|programacion|programacao|programming|desarrollo web|desenvolvimento web|web development|codigo fuente|codigo-fonte|source code|software engineering)\b|select\s+[\s\S]+\s+from/i,
    category: 'tecnología y programación',
  },
  // Ciencias duras y materias escolares académicas (es / en / pt)
  {
    regex: /\b(matematica|matematicas|mathematics|fisica|physics|quimica|chemistry|algebra|geometria|geometry|calculo|calculus|derivada|derivadas|integral|integrales|trigonometria|trigonometry|ecuacion|ecuaciones|equacao|equacoes|equation|equations|fotosintesis|fotossintese|photosynthesis|celula|celulas|molecula|moleculas|atomo|atomos|termodinamica|thermodynamics|mecanica cuantica|quantum mechanics|revolucion francesa|independencia del peru|tabla periodica|tabela periodica|periodic table)\b/i,
    category: 'materias académicas',
  },
  // Gastronomía y recetas de cocina (es / en / pt)
  {
    regex: /\b(receta|recetas|receita|receitas|recipe|recipes|como cocinar|como preparar|como cozinhar|how to cook|ingredientes para|ingredients for|arroz con pollo|lomo saltado|aji de gallina|ceviche|causa limena|pie de limon)\b/i,
    category: 'gastronomía',
  },
  // Mecánica automotriz, legal y consultas médicas (es / en / pt)
  {
    regex: /\b(taller mecanico|mecanico automotriz|mecanica automotriz|car mechanic|mecanico de carro|cambio de aceite|oil change|troca de oleo|reparar celular|consertar celular|fix phone|abogado penalista|abogado laboral|advogado trabalhista|criminal lawyer|demanda de alimentos|consulta medica|medical advice|sintomas de|flu symptoms|tratamiento de la gripe|comprar auto|vender auto|prestamo bancario|emprestimo bancario|bank loan|tipo de cambio|taxa de cambio|exchange rate)\b/i,
    category: 'servicios no relacionados',
  },
];

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordBoundaryMatch(normalizedQuery: string, term: string): boolean {
  const escaped = escapeRegex(term);
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(normalizedQuery);
}

/**
 * Extrae y normaliza todos los términos reconocibles de un estilo del catálogo:
 * nombre base (ES), slug (con guiones y con espacios) y traducciones (EN, PT, etc.).
 */
export function extractStyleTerms(styles: readonly DomainGuardStyle[]): string[] {
  const terms = new Set<string>();

  const add = (value?: string | null) => {
    if (!value) return;
    const normalized = normalizeText(value);
    if (normalized.length > 2) {
      terms.add(normalized);
    }
  };

  for (const style of styles) {
    if (typeof style === 'string') {
      add(style);
      continue;
    }

    add(style.name);
    if (style.slug) {
      add(style.slug);
      if (style.slug.includes('-')) {
        add(style.slug.replace(/-/g, ' '));
      }
    }
    if (style.translations && typeof style.translations === 'object') {
      for (const translated of Object.values(style.translations)) {
        if (typeof translated === 'string') {
          add(translated);
        }
      }
    }
  }

  return Array.from(terms);
}

/**
 * Evalúa si una consulta está definitivamente fuera del dominio del baile y la danza.
 * Política de Alta Precisión:
 * 1. Si la consulta contiene un estilo activo del catálogo (nombre, slug o traducción en/pt)
 *    o un término genérico de baile, NUNCA se considera fuera de dominio.
 * 2. Si la consulta coincide con patrones ajenos (programación, recetas, matemáticas, etc.)
 *    y no menciona ningún estilo ni acción de baile, se marca con certeza como fuera de dominio.
 */
export function checkQueryDomain(
  query: string,
  knownStyles: readonly DomainGuardStyle[] = []
): { isDefinitelyOutOfDomain: boolean; category?: string } {
  if (!query || !query.trim()) {
    return { isDefinitelyOutOfDomain: false };
  }

  const norm = normalizeText(query);

  // 1. Si contiene algún estilo de baile del catálogo activo (name, slug o translations en/pt) -> SIEMPRE dentro de dominio
  const styleTerms = extractStyleTerms(knownStyles);
  const hasCatalogStyle = styleTerms.some(term => hasWordBoundaryMatch(norm, term));
  if (hasCatalogStyle) {
    return { isDefinitelyOutOfDomain: false };
  }

  // 2. Si contiene términos inequívocos de baile -> SIEMPRE dentro de dominio
  const hasCoreDanceTerm = CORE_DANCE_TERMS.some(term => hasWordBoundaryMatch(norm, term));
  if (hasCoreDanceTerm) {
    return { isDefinitelyOutOfDomain: false };
  }

  // 3. Evaluar patrones fuertes fuera de dominio
  for (const { regex, category } of OUT_OF_DOMAIN_PATTERNS) {
    if (regex.test(norm)) {
      return { isDefinitelyOutOfDomain: true, category };
    }
  }

  return { isDefinitelyOutOfDomain: false };
}
