// lib/ai/refinedTitle.ts
import type { AppLocale } from '@/i18n/routing';
import { translateStyleName } from '@/lib/i18n/catalog';
import type { StyleTranslations } from '@/lib/types';
import { normalizeAiLocale } from './locale';
import { typeLabel, requirementsLabel } from './classLabels';
import type { AiSearchFilters } from './types';

const REFINED_COPY: Record<
  AppLocale,
  {
    allClasses: string;
    danceClasses: string;
    styleClasses: (style: string) => string;
    beginner: string;
    intermediate: string;
    advanced: string;
    otherLevel: (level: string) => string;
    kids: string;
    adults: string;
    online: string;
    afternoon: string;
    evening: string;
    morning: string;
    weekends: string;
    days: readonly string[];
    inLocation: (loc: string) => string;
  }
> = {
  es: {
    allClasses: 'Todas las clases',
    danceClasses: 'Clases de baile',
    styleClasses: s => `Clases de ${s}`,
    beginner: 'para principiantes',
    intermediate: 'nivel intermedio',
    advanced: 'nivel avanzado',
    otherLevel: l => `nivel ${l}`,
    kids: 'para niños',
    adults: 'para adultos',
    online: 'online',
    afternoon: 'en la tarde',
    evening: 'en horario nocturno',
    morning: 'en las mañanas',
    weekends: 'los fines de semana',
    days: ['los lunes', 'los martes', 'los miércoles', 'los jueves', 'los viernes', 'los sábados', 'los domingos'],
    inLocation: loc => `en ${loc}`,
  },
  en: {
    allClasses: 'All classes',
    danceClasses: 'Dance classes',
    styleClasses: s => `${s} classes`,
    beginner: 'for beginners',
    intermediate: 'intermediate level',
    advanced: 'advanced level',
    otherLevel: l => `${l} level`,
    kids: 'for kids',
    adults: 'for adults',
    online: 'online',
    afternoon: 'in the afternoon',
    evening: 'in the evening',
    morning: 'in the morning',
    weekends: 'on weekends',
    days: ['on Mondays', 'on Tuesdays', 'on Wednesdays', 'on Thursdays', 'on Fridays', 'on Saturdays', 'on Sundays'],
    inLocation: loc => `in ${loc}`,
  },
  pt: {
    allClasses: 'Todas as aulas',
    danceClasses: 'Aulas de dança',
    styleClasses: s => `Aulas de ${s}`,
    beginner: 'para iniciantes',
    intermediate: 'nível intermediário',
    advanced: 'nível avançado',
    otherLevel: l => `nível ${l}`,
    kids: 'para crianças',
    adults: 'para adultos',
    online: 'online',
    afternoon: 'à tarde',
    evening: 'à noite',
    morning: 'de manhã',
    weekends: 'nos fins de semana',
    days: ['às segundas', 'às terças', 'às quartas', 'às quintas', 'às sextas', 'aos sábados', 'aos domingos'],
    inLocation: loc => `em ${loc}`,
  },
};

function normStr(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function isKidsTerm(s: string): boolean {
  return (
    /\bnin[oa]s?\b/.test(s) ||
    /\bkids?\b/.test(s) ||
    /\bchild(?:ren)?\b/.test(s) ||
    /\bcriancas?\b/.test(s) ||
    /\bchibolos?\b/.test(s) ||
    /\binfantil(?:es)?\b/.test(s)
  );
}

/**
 * Genera un título limpio, natural y determinista para la página de resultados
 * cuando el usuario ha refinado o relajado filtros (ej. buscar fuera de una ciudad
 * o retirar chips de nivel/edad).
 */
export function formatRefinedTitle(
  filters?: AiSearchFilters | null,
  tags: string[] = [],
  locale?: AppLocale,
  styleTranslations?: Record<string, StyleTranslations>,
): string {
  const activeLocale = normalizeAiLocale(locale);
  const copy = REFINED_COPY[activeLocale];

  if (!filters && (!tags || !tags.length)) return copy.allClasses;

  const parts: string[] = [];

  // 1. Núcleo: Estilo de baile o genérico
  const type = filters?.type && typeLabel(filters.type, activeLocale);
  if (filters?.style) {
    const localizedStyle = translateStyleName(
      { name: filters.style, translations: styleTranslations?.[filters.style] },
      activeLocale,
    );
    if (!type) parts.push(copy.styleClasses(localizedStyle));
    else parts.push(activeLocale === 'en' ? `${localizedStyle} ${type}` : `${type} de ${localizedStyle}`);
  } else {
    parts.push(type || copy.danceClasses);
  }

  // 2. Nivel
  if (filters?.level) {
    const l = normStr(filters.level);
    if (l.includes('adult') || isKidsTerm(l)) {
      // Ignorar si por error quedó un valor de edad en level
    } else if (l.includes('principiante') || l.includes('iniciacion') || /\b(?:cero|zero)\b/.test(l) || l.includes('beginner') || l.includes('iniciante') || l.includes('basico') || l.includes('basic')) {
      parts.push(copy.beginner);
    } else if (l.includes('intermedio') || l.includes('intermediate') || l.includes('intermediario')) {
      parts.push(copy.intermediate);
    } else if (l.includes('avanzado') || l.includes('advanced') || l.includes('avancado')) {
      parts.push(copy.advanced);
    } else {
      parts.push(copy.otherLevel(filters.level));
    }
  }

  const normTags = (tags ?? []).map(normStr);

  // 3. Público / Edad
  if (filters?.ageGroup) {
    const a = normStr(filters.ageGroup);
    if (isKidsTerm(a)) {
      parts.push(copy.kids);
    } else if (a.includes('adult')) {
      parts.push(copy.adults);
    }
  } else if (normTags.some(t => t.includes('adult'))) {
    parts.push(copy.adults);
  } else if (normTags.some(t => isKidsTerm(t))) {
    parts.push(copy.kids);
  }

  // 4. Modalidad
  if (filters?.modality === 'Online') {
    parts.push(copy.online);
  }

  // 5. Horario
  if (filters?.timeOfDay === 'afternoon') {
    parts.push(copy.afternoon);
  } else if (filters?.timeOfDay === 'evening' || filters?.timeOfDay === 'night') {
    parts.push(copy.evening);
  } else if (filters?.timeOfDay === 'morning') {
    parts.push(copy.morning);
  } else if (normTags.some(t => t === 'tarde' || t === 'tardes' || t.includes('horario tarde') || t.includes('afternoon'))) {
    parts.push(copy.afternoon);
  } else if (
    normTags.some(
      t =>
        t === 'manana' ||
        t === 'mananas' ||
        t.includes('horario manana') ||
        /\bmornings?\b/.test(t) ||
        /^manhas?$/.test(t) ||
        /\b(?:de|pela)\s+manha\b/.test(t)
    )
  ) {
    parts.push(copy.morning);
  } else if (
    normTags.some(
      t =>
        t === 'noche' ||
        t === 'noches' ||
        t.includes('horario nocturno') ||
        t.includes('post-trabajo') ||
        t.includes('evening') ||
        t.includes('night') ||
        t.includes('noite') ||
        t.includes('pos-trabalho')
    )
  ) {
    parts.push(copy.evening);
  }

  // 6. Días de la semana
  if (filters?.daysOfWeek && filters.daysOfWeek.length > 0) {
    const sorted = [...filters.daysOfWeek].sort((a, b) => a - b).join(',');
    if (sorted === '5,6') {
      parts.push(copy.weekends);
    } else if (sorted === '5') {
      parts.push(copy.days[5]);
    } else if (sorted === '6') {
      parts.push(copy.days[6]);
    } else if (filters.daysOfWeek.length === 1) {
      const d = filters.daysOfWeek[0];
      if (copy.days[d]) parts.push(copy.days[d]);
    }
  } else if (
    normTags.some(
      t => t.includes('fin de semana') || t.includes('finde') || t.includes('weekend') || t.includes('fim de semana')
    )
  ) {
    parts.push(copy.weekends);
  }

  if (filters?.noRequirements) parts.push(requirementsLabel[activeLocale].toLowerCase());

  // 7. Ubicación (Distrito o Ciudad)
  if (filters?.district) {
    parts.push(copy.inLocation(filters.district));
  } else if (filters?.city) {
    parts.push(copy.inLocation(filters.city));
  }

  return parts.join(' ');
}
