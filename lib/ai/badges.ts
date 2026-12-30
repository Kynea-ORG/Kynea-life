// lib/ai/badges.ts
import { classSearchIntent, hasNoRequirements } from '@/lib/search/normalize';
import { matchesTypeTag } from './classLabels';
import type { DanceClass } from '@/lib/types';

function stripAccentsLower(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

/**
 * Detecta intención de franja horaria matutina (06:00-11:59) en una consulta libre.
 * Evita falsos positivos con "amanhã" (PT = mañana/tomorrow) y "mañana" suelto (ES = tomorrow).
 */
export function hasMorningQueryIntent(rawText: string): boolean {
  const norm = stripAccentsLower(rawText);
  if (!norm) return false;
  return (
    /\b(?:por|en|de)\s+la\s+manana\b/.test(norm) ||
    /\b(?:por\s+las|en\s+las|las)\s+mananas\b/.test(norm) ||
    /\bmananas\b/.test(norm) ||
    /\bmananer[oa]s?\b/.test(norm) ||
    /\bmatutin[oa]s?\b/.test(norm) ||
    /\bmatina(?:l|is)\b/.test(norm) ||
    /\b(?:de|pela|na|da)\s+manha\b/.test(norm) ||
    /\bmanhas\b/.test(norm) ||
    /\b(?:in\s+the\s+)?mornings?\b/.test(norm) ||
    /\bbefore\s+work\b/.test(norm) ||
    /\bantes\s+do\s+trabalho\b/.test(norm) ||
    /\bpre[- ]trabalho\b/.test(norm) ||
    /\btemprano\b/.test(norm) ||
    /\bantes\s+del\s+trabajo\b/.test(norm) ||
    /\bantes\s+de\s+la\s+(?:chamba|oficina)\b/.test(norm) ||
    /\bpre[- ]trabajo\b/.test(norm) ||
    /\bmadrugador\w*\b/.test(norm)
  );
}

/**
 * Detecta si un badge corresponde a horario matutino (06:00-11:59).
 * Usa fronteras de palabra / frases de franja para no confundir "amanhã" o "mañana" (tomorrow).
 */
export function hasMorningBadgeIntent(rawBadge: string): boolean {
  const b = stripAccentsLower(rawBadge);
  if (!b) return false;
  return (
    hasMorningQueryIntent(b) ||
    /^manhas?$/.test(b) ||
    /\bhorario\s+manana\b/.test(b) ||
    /\bearly\b/.test(b) ||
    /\btempran\w*\b/.test(b)
  );
}

/**
 * Valida los badges generados por la IA contra las propiedades reales de una clase individual.
 * Solo conserva los badges que son 100% verídicos para ESA clase específica (ej. no mostrar
 * "Sábados" en una clase de martes/viernes, ni "< S/ 50" en una clase de S/ 100).
 */
export function getValidClassBadges(
  cls: DanceClass,
  badges: string[],
  onRecognized?: () => void,
): string[] {
  if (!badges || !badges.length) return [];

  return badges.filter(badge => {
    const b = badge.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    let recognized = false;
    function recognize() {
      recognized = true;
      onRecognized?.();
    }
    const intent = classSearchIntent(b);
    if (intent.type || intent.noRequirements) {
      recognize();
      if (intent.type && !matchesTypeTag(b, cls.type, intent.type)) return false;
      if (intent.noRequirements && !hasNoRequirements(cls.requirements)) return false;
    }

    // 1. Días de la semana / Fines de semana (es / en / pt)
    const isSaturday = b.includes('sabado') || b.includes('sab') || b.includes('saturday');
    const isSunday = b.includes('domingo') || b.includes('dom') || b.includes('sunday');
    const isWeekend =
      b.includes('fin de semana') ||
      b.includes('finde') ||
      b.includes('weekend') ||
      b.includes('fim de semana');

    if (isSaturday || isSunday || isWeekend) {
      recognize();
      const classDays = (cls.timeSlots ?? [])
        .flatMap(t => t.days)
        .map(d => d.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

      if (isSaturday && !classDays.some(d => d.includes('sab'))) return false;
      if (isSunday && !classDays.some(d => d.includes('dom'))) return false;
      if (isWeekend && !classDays.some(d => d.includes('sab') || d.includes('dom'))) return false;
    }

    // 2. Horario nocturno / Post-trabajo (es / en / pt)
    const isAfterWorkOrNight =
      b.includes('post-trabajo') ||
      b.includes('post trabajo') ||
      b.includes('despues del trabajo') ||
      b.includes('despues de la chamba') ||
      b.includes('despues de la oficina') ||
      b.includes('after office') ||
      b.includes('after work') ||
      b.includes('after-work') ||
      b.includes('evening') ||
      b.includes('night') ||
      b.includes('pos-trabalho') ||
      b.includes('pos trabalho') ||
      b.includes('depois do trabalho') ||
      b.includes('noturno') ||
      b.includes('noite') ||
      b.includes('nocturno') ||
      b.includes('noche');

    if (isAfterWorkOrNight) {
      recognize();

      // Debe tener al menos un horario nocturno a partir de las 18:00 hrs (6:00 PM)
      const hasEvening = (cls.timeSlots ?? []).some(t => {
        const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
        return !isNaN(hour) && hour >= 18;
      });
      if (!hasEvening) return false;
    }

    // 2b. Horario mañanero / Pre-trabajo / Mañanas (es / en / pt)
    const isMorningOrPreWork = hasMorningBadgeIntent(b);

    if (isMorningOrPreWork) {
      recognize();
      // Debe tener al menos un horario matutino entre 06:00 AM y 11:59 AM
      const hasMorning = (cls.timeSlots ?? []).some(t => {
        const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
        return !isNaN(hour) && hour >= 6 && hour < 12;
      });
      if (!hasMorning) return false;
    }

    // 2c. Horario de tarde / Vespertino (12:00 PM a 05:59 PM)
    const isAfternoon =
      b.includes('tarde') ||
      b.includes('afternoon') ||
      b.includes('vespertin') ||
      b.includes('mediodia') ||
      b.includes('midday') ||
      b.includes('meio-dia');

    if (isAfternoon) {
      recognize();
      const hasAfternoon = (cls.timeSlots ?? []).some(t => {
        const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
        return !isNaN(hour) && hour >= 12 && hour < 18;
      });
      if (!hasAfternoon) return false;
    }

    // 3. Precio (< S/ 50, Económico, Budget-friendly, Econômico)
    const isPrice =
      b.includes('s/') ||
      b.includes('economico') ||
      b.includes('barat') ||
      b.includes('precio') ||
      b.includes('preco') ||
      b.includes('budget') ||
      b.includes('affordable') ||
      b.includes('cheap') ||
      b.includes('under ');
    if (isPrice) {
      recognize();
      const effectivePrice = cls.offerPrice ?? cls.price;
      const matchPrice =
        b.match(/<\s*s\/?\s*(\d+)/) ||
        b.match(/menos\s+de\s+(?:s\/?\s*)?(\d+)/) ||
        b.match(/under\s+(?:s\/?\s*)?(\d+)/);
      if (matchPrice) {
        const limit = parseInt(matchPrice[1], 10);
        if (!isNaN(limit) && effectivePrice > limit) return false;
      } else if (
        b.includes('economico') ||
        b.includes('barat') ||
        b.includes('budget') ||
        b.includes('affordable') ||
        b.includes('cheap')
      ) {
        if (effectivePrice > 45) return false;
      }
    }

    // 4. Nivel (es / en / pt)
    const isLevel =
      b.includes('principiante') ||
      b.includes('desde cero') ||
      b.includes('iniciacion') ||
      b.includes('sin experiencia') ||
      b.includes('intermedio') ||
      b.includes('avanzado') ||
      b.includes('basico') ||
      b.includes('beginner') ||
      b.includes('from scratch') ||
      b.includes('no experience') ||
      b.includes('basic') ||
      b.includes('intermediate') ||
      b.includes('advanced') ||
      b.includes('iniciante') ||
      b.includes('do zero') ||
      b.includes('sem experiencia') ||
      b.includes('intermediario') ||
      b.includes('avancado');

    if (isLevel) {
      recognize();
      const levelNorm = (cls.level ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const forWhomNorm = (cls.forWhom ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

      if ((b.includes('intermedio') || b.includes('intermediate') || b.includes('intermediario')) && !levelNorm.includes('intermedio')) return false;
      if ((b.includes('avanzado') || b.includes('advanced') || b.includes('avancado')) && !levelNorm.includes('avanzado')) return false;
      if (
        b.includes('principiante') ||
        b.includes('desde cero') ||
        b.includes('iniciacion') ||
        b.includes('sin experiencia') ||
        b.includes('basico') ||
        b.includes('beginner') ||
        b.includes('from scratch') ||
        b.includes('no experience') ||
        b.includes('basic') ||
        b.includes('iniciante') ||
        b.includes('do zero') ||
        b.includes('sem experiencia')
      ) {
        const isBeginner =
          levelNorm.includes('principiante') ||
          levelNorm.includes('basico') ||
          levelNorm.includes('todos') ||
          forWhomNorm.includes('sin experiencia') ||
          forWhomNorm.includes('desde cero');
        if (!isBeginner) return false;
      }
    }

    // 5. Grupo etario (es / en / pt)
    const isAge =
      b.includes('nino') ||
      b.includes('kid') ||
      b.includes('child') ||
      b.includes('crianca') ||
      b.includes('chibolo') ||
      b.includes('peque') ||
      b.includes('infantil') ||
      b.includes('adult') ||
      b.includes('+18');

    if (isAge) {
      recognize();
      const ageNorm = (cls.ageGroup ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

      if (b.includes('adult') || b.includes('+18')) {
        if (ageNorm.includes('nino')) return false;
      }

      if (
        b.includes('nino') ||
        b.includes('kid') ||
        b.includes('child') ||
        b.includes('crianca') ||
        b.includes('chibolo') ||
        b.includes('peque') ||
        b.includes('infantil')
      ) {
        // Regla A: Si es para mayores de edad, descartar de inmediato
        if (ageNorm.includes('+18') || ageNorm.includes('mayor')) return false;

        // Regla B: Si el horario es nocturno (a partir de las 20:00 hrs), no es clase infantil
        const startsAtNight = (cls.timeSlots ?? []).some(t => {
          const hour = parseInt(t.startTime?.split(':')[0] ?? '', 10);
          return !isNaN(hour) && hour >= 20;
        });
        if (startsAtNight) return false;

        // Regla C: Debe estar explícitamente marcada como Niños o mencionarlo en título/para quién
        const textToSearch = [
          cls.title,
          cls.forWhom ?? '',
          cls.shortDescription ?? '',
        ].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

        const isExplicitlyForKids =
          ageNorm === 'ninos' ||
          textToSearch.includes('kid') ||
          textToSearch.includes('nino') ||
          textToSearch.includes('infantil') ||
          textToSearch.includes('junior') ||
          textToSearch.includes('peque');

        if (!isExplicitlyForKids) return false;
      }
    }

    // 6. Modalidad (Online / Presencial / In-person)
    if (
      b.includes('online') ||
      b.includes('virtual') ||
      b.includes('presencial') ||
      b.includes('in-person') ||
      b.includes('in person')
    ) {
      recognize();
      if ((b.includes('online') || b.includes('virtual')) && cls.modality !== 'Online') return false;
      if ((b.includes('presencial') || b.includes('in-person') || b.includes('in person')) && cls.modality !== 'Presencial') return false;
    }

    // 7. Beneficio emocional / Bienestar (es / en / pt)
    if (
      b.includes('desestres') ||
      b.includes('soltar') ||
      b.includes('relaj') ||
      b.includes('bienestar') ||
      b.includes('stress') ||
      b.includes('unwind') ||
      b.includes('relax') ||
      b.includes('wellness') ||
      b.includes('antiestresse') ||
      b.includes('bem-estar')
    ) {
      recognize();
      const textToSearch = [
        cls.title,
        cls.shortDescription ?? '',
        cls.fullDescription ?? '',
        cls.forWhom ?? '',
      ].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

      const matchesWellness =
        textToSearch.includes('desestres') ||
        textToSearch.includes('estres') ||
        textToSearch.includes('relaj') ||
        textToSearch.includes('soltar') ||
        textToSearch.includes('conectar') ||
        textToSearch.includes('desconectar') ||
        textToSearch.includes('disfrut') ||
        textToSearch.includes('diverti') ||
        textToSearch.includes('sentirte bien') ||
        textToSearch.includes('cero exigencia') ||
        textToSearch.includes('terapia') ||
        textToSearch.includes('libera');

      if (!matchesWellness) return false;
    }

    // 8. Beneficio físico / Dinamismo (es / en / pt)
    if (
      b.includes('energiz') ||
      b.includes('energ') ||
      b.includes('cardio') ||
      b.includes('fit') ||
      b.includes('resistencia') ||
      b.includes('stamina') ||
      b.includes('workout')
    ) {
      recognize();
      const textToSearch = [
        cls.title,
        cls.style,
        cls.shortDescription ?? '',
        cls.fullDescription ?? '',
      ].join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

      const matchesEnergy =
        textToSearch.includes('energi') ||
        textToSearch.includes('cardio') ||
        textToSearch.includes('fit') ||
        textToSearch.includes('fuerza') ||
        textToSearch.includes('resistencia') ||
        textToSearch.includes('dinamic') ||
        textToSearch.includes('quemar') ||
        textToSearch.includes('intenso') ||
        textToSearch.includes('potencia');

      if (!matchesEnergy) return false;
    }

    // Política Zero-Trust: Solo se aprueban badges verificados contra los datos duros de la clase.
    // Si la IA inventa una etiqueta no comprobable, se descarta para evitar información falsa.
    return recognized;
  });
}

// Un badge no verificable no se muestra y tampoco descarta resultados válidos.
export function matchesClassBadges(cls: DanceClass, badges: string[]) {
  let recognized = false;
  const valid = getValidClassBadges(cls, badges, () => { recognized = true; });
  return !recognized || valid.length > 0;
}
