// lib/classes/detailInfo.ts
//
// Textos y reglas de la parte alta del detalle de clase en mobile (recuadro "Cuándo", recuadro del mapa,
// chips, lista "Antes de ir" y "Leer más"). Módulo puro, sin dependencias de React.
import {
  formatLocalizedFriendlyDate,
  formatLocalizedTimeSlots,
  translateDay,
  translateLevel,
  translateModality,
} from '@/lib/i18n/catalog';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import type { DanceClass } from '@/lib/types';

type Slot = { days: string[]; startTime: string; endTime: string };
type MessagesMap = Record<string, unknown>;
const hhmm = (t: string) => t.slice(0, 5);

const DAY_ABBR: Record<string, string> = {
  lunes: 'Lun', martes: 'Mar', miercoles: 'Mié', jueves: 'Jue', viernes: 'Vie', sabado: 'Sáb', domingo: 'Dom',
};
const normalizeDay = (d: string) => d.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

function readMsg(messages: MessagesMap | undefined, path: readonly string[]): string | undefined {
  let curr: unknown = messages;
  for (const key of path) {
    if (!curr || typeof curr !== 'object' || !(key in curr)) return undefined;
    curr = (curr as Record<string, unknown>)[key];
  }
  return typeof curr === 'string' ? curr : undefined;
}

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

/** "Domingo" · "Lun, Mié, Vie": un solo día va completo, varios se abrevian para que quepan en el recuadro. */
export function abbrevDays(days: string[], messages?: MessagesMap): string {
  if (days.length <= 1) {
    return days.map(d => (messages ? translateDay(messages, d, false) : d)).join('');
  }
  return days
    .map(d => (messages ? translateDay(messages, d, true) : (DAY_ABBR[normalizeDay(d)] ?? d)))
    .join(', ');
}

export interface WhenTile {
  /** Fecha de inicio (o de fin / de inicio si ya finalizó). null cuando la clase no tiene fecha. */
  date: { label: string; big: string } | null;
  /** Primer turno de horario y cuántos turnos más hay. null cuando no hay horarios. */
  schedule: { days: string; time: string; more: number } | null;
  /** Todos los turnos, solo cuando hay más de uno (para desplegarlos al tocar el recuadro). */
  extraSlots: string[];
  muted: boolean;
}

/**
 * Recuadro "Cuándo": dos bloques con su etiqueta, INICIA (fecha) y HORARIO (días y horas), para que se
 * entienda de un vistazo que hay horarios. Reemplaza al puntaje de Vrbo: Kynea no tiene reseñas de clases.
 * Devuelve null si no hay ni fecha ni horario.
 */
export function detailWhenTile(
  cls: Pick<DanceClass, 'startDate' | 'timeSlots'> & { endDate?: string },
  isExpired: boolean,
  opts: { locale?: AppLocale | string; messages?: MessagesMap } = {},
): WhenTile | null {
  const { locale = DEFAULT_LOCALE, messages } = opts;
  const slots: Slot[] = cls.timeSlots ?? [];
  const first = slots[0];
  const schedule = first
    ? {
        days: abbrevDays(first.days, messages),
        time: `${hhmm(first.startTime)} – ${hhmm(first.endTime)}`,
        more: slots.length - 1,
      }
    : null;
  const extraSlots = slots.length > 1 ? slots.map(s => formatLocalizedTimeSlots([s], messages)) : [];

  const endedLabel = readMsg(messages, ['classDetail', 'schedule', 'endedLabel']) ?? 'FINALIZÓ';
  const startedLabel = readMsg(messages, ['classDetail', 'schedule', 'startedLabel']) ?? 'INICIÓ';
  const statusLabel = readMsg(messages, ['classDetail', 'schedule', 'statusLabel']) ?? 'ESTADO';
  const startsLabel = readMsg(messages, ['classDetail', 'schedule', 'startsLabel']) ?? 'INICIA';
  const finishedText = readMsg(messages, ['classDetail', 'status', 'finished']) ?? 'Finalizada';

  let date: WhenTile['date'] = null;
  if (isExpired) {
    if (cls.endDate) {
      date = { label: endedLabel, big: formatLocalizedFriendlyDate(cls.endDate, locale) };
    } else if (cls.startDate) {
      date = { label: startedLabel, big: formatLocalizedFriendlyDate(cls.startDate, locale) };
    } else {
      date = { label: statusLabel, big: finishedText };
    }
  } else if (cls.startDate) {
    date = { label: startsLabel, big: formatLocalizedFriendlyDate(cls.startDate, locale) };
  }

  if (!date && !schedule) return null;
  return { date, schedule, extraSlots, muted: isExpired };
}

export interface WeekdayChip {
  initial: string;
  name: string;
  active: boolean;
}

const WEEK: { initial: string; name: string }[] = [
  { initial: 'L', name: 'Lunes' }, { initial: 'M', name: 'Martes' }, { initial: 'M', name: 'Miércoles' },
  { initial: 'J', name: 'Jueves' }, { initial: 'V', name: 'Viernes' }, { initial: 'S', name: 'Sábado' }, { initial: 'D', name: 'Domingo' },
];

/** Los 7 días de lunes a domingo, con los que tiene la clase marcados (sección "Horario" de desktop). */
export function weekdayInitials(slots: Slot[], messages?: MessagesMap): WeekdayChip[] {
  const used = new Set(slots.flatMap(s => s.days.map(normalizeDay)));
  return WEEK.map(d => ({
    initial: readMsg(messages, ['classDetail', 'weekdays', 'initials', d.name]) ?? d.initial,
    name: messages ? translateDay(messages, d.name, false) : d.name,
    active: used.has(normalizeDay(d.name)),
  }));
}

/** "1 hora por sesión" · "1 h 30 min por sesión" · "45 min por sesión". Vacío si las horas no cuadran. */
export function sessionDuration(slot: Pick<Slot, 'startTime' | 'endTime'>, messages?: MessagesMap): string {
  if (!slot.startTime || !slot.endTime) return '';
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let diff = mins(slot.endTime) - mins(slot.startTime);
  if (!Number.isFinite(diff) || diff === 0) return '';
  if (diff < 0) diff += 24 * 60;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h === 0) {
    const tpl = readMsg(messages, ['classDetail', 'schedule', 'durationMinutes']) ?? '{m} min por sesión';
    return interpolate(tpl, { m });
  }
  if (m === 0) {
    if (h === 1) {
      return readMsg(messages, ['classDetail', 'schedule', 'durationHour']) ?? '1 hora por sesión';
    }
    const tpl = readMsg(messages, ['classDetail', 'schedule', 'durationHours']) ?? '{h} horas por sesión';
    return interpolate(tpl, { h });
  }
  const tpl = readMsg(messages, ['classDetail', 'schedule', 'durationHoursMinutes']) ?? '{h} h {m} min por sesión';
  return interpolate(tpl, { h, m });
}

/**
 * Devuelve la duración compacta de un horario (ej. "1 h", "5 h", "1 h 30 min", "45 min"),
 * soportando rangos que cruzan la medianoche (`endTime < startTime`).
 * Devuelve `null` si las horas faltan, no son válidas o son iguales.
 */
export function formatSlotDuration(slot: Pick<Slot, 'startTime' | 'endTime'>): string | null {
  if (!slot.startTime || !slot.endTime) return null;
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let diff = mins(slot.endTime) - mins(slot.startTime);
  if (!Number.isFinite(diff) || diff === 0) return null;
  if (diff < 0) diff += 24 * 60;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/**
 * Devuelve la duración compacta si todos los horarios comparten la misma duración
 * (o si hay un solo horario). Si hay múltiples horarios con duraciones distintas,
 * devuelve `null` para no mostrar una duración engañosa en resúmenes de una línea.
 */
export function uniformSlotDuration(slots: Pick<Slot, 'startTime' | 'endTime'>[] | undefined): string | null {
  if (!slots || slots.length === 0) return null;
  const first = formatSlotDuration(slots[0]);
  if (!first) return null;
  for (let i = 1; i < slots.length; i++) {
    if (formatSlotDuration(slots[i]) !== first) return null;
  }
  return first;
}

/**
 * Si el horario cruza la medianoche (`endTime < startTime`), devuelve la duración compacta
 * (ej. "5 h", "4 h 30 min", "45 min"); en caso contrario devuelve `null`.
 */
export function overnightDurationLabel(slot: Pick<Slot, 'startTime' | 'endTime'>): string | null {
  if (!slot.startTime || !slot.endTime) return null;
  if (slot.endTime.slice(0, 5) >= slot.startTime.slice(0, 5)) return null;
  return formatSlotDuration(slot);
}

/** "Del Dom 6 Set al Dom 29 Nov" · "Inicia el Dom 6 Set" · "". */
export function scheduleRangeText(
  cls: Pick<DanceClass, 'startDate'> & { endDate?: string },
  opts: { locale?: AppLocale | string; messages?: MessagesMap } = {},
): string {
  const { locale = DEFAULT_LOCALE, messages } = opts;
  if (!cls.startDate) return '';
  const start = formatLocalizedFriendlyDate(cls.startDate, locale);
  if (cls.endDate) {
    const end = formatLocalizedFriendlyDate(cls.endDate, locale);
    const tpl = readMsg(messages, ['classDetail', 'schedule', 'dateRange']) ?? 'Del {start} al {end}';
    return interpolate(tpl, { start, end });
  }
  const tpl = readMsg(messages, ['classDetail', 'schedule', 'startsOn']) ?? 'Inicia el {date}';
  return interpolate(tpl, { date: start });
}

/** Cómo se contacta al profesor, según los canales que activó. */
export function contactNote(mode: DanceClass['contactMode'], messages?: MessagesMap): string {
  if (mode === 'both') {
    return readMsg(messages, ['classDetail', 'schedule', 'contactBoth']) ?? 'Por WhatsApp o Instagram';
  }
  if (mode === 'instagram') {
    return readMsg(messages, ['classDetail', 'schedule', 'contactInstagram']) ?? 'Por Instagram';
  }
  return readMsg(messages, ['classDetail', 'schedule', 'contactWhatsapp']) ?? 'Por WhatsApp';
}

/** Recuadro del mapa: nombre del local arriba y la zona debajo, sin repetir. */
export function detailVenueTile(
  cls: Pick<DanceClass, 'district' | 'city'> & { venueName?: string },
): { title: string; sub: string } {
  const { venueName, district, city } = cls;
  if (venueName && venueName !== district) {
    return { title: venueName, sub: [district, city].filter(Boolean).join(', ') };
  }
  return { title: district || city || '', sub: district ? city || '' : '' };
}

export interface DetailChip {
  label: string;
  tone: 'neutral' | 'green';
  /** Solo se muestra en mobile: en desktop esa información ya está en la tarjeta de reserva. */
  mobileOnly?: boolean;
}

/**
 * Chips bajo el título: nivel y modalidad, los cupos (solo informativos: sin barra de progreso ni urgencia,
 * y solo si el profesor eligió mostrarlos) y "1.ª clase gratis" si aplica.
 */
export function detailChips(
  cls: Pick<DanceClass, 'level' | 'modality' | 'isTrialFree' | 'availableSpots'>,
  opts: { showSpots?: boolean; isExpired?: boolean; messages?: MessagesMap } = {},
): DetailChip[] {
  const { messages } = opts;
  const chips: DetailChip[] = [];
  if (cls.level) {
    const translatedLevel = messages ? translateLevel(messages, cls.level) : cls.level;
    const tpl = readMsg(messages, ['classDetail', 'header', 'levelPrefix']) ?? 'Nivel {level}';
    chips.push({ label: interpolate(tpl, { level: translatedLevel }), tone: 'neutral' });
  }
  if (cls.modality) {
    chips.push({
      label: messages ? translateModality(messages, cls.modality) : cls.modality,
      tone: 'neutral',
    });
  }
  const spots = cls.availableSpots;
  if (opts.showSpots && !opts.isExpired && spots !== undefined && spots > 0) {
    const tpl =
      spots === 1
        ? (readMsg(messages, ['classDetail', 'schedule', 'spotsAvailableOne']) ?? '{count} cupo disponible')
        : (readMsg(messages, ['classDetail', 'schedule', 'spotsAvailableMany']) ?? '{count} cupos disponibles');
    chips.push({ label: interpolate(tpl, { count: spots }), tone: 'neutral', mobileOnly: true });
  }
  if (cls.isTrialFree) {
    chips.push({
      label: readMsg(messages, ['classDetail', 'status', 'trialFree']) ?? '1.ª clase gratis',
      tone: 'green',
    });
  }
  return chips;
}

export interface PrepLine {
  key: 'learn' | 'forWhom' | 'requirements' | 'bring';
  label: string;
  text: string;
}

/** Bloque "Antes de ir": una línea por categoría, solo si el profesor llenó ese campo. */
export function buildPrepLines(
  cls: Partial<Pick<DanceClass, 'whatYouLearn' | 'forWhom' | 'requirements' | 'footwear' | 'clothing' | 'toBring'>>,
  messages?: MessagesMap,
): PrepLine[] {
  const lines: PrepLine[] = [];
  if (cls.whatYouLearn?.length) {
    lines.push({
      key: 'learn',
      label: readMsg(messages, ['classDetail', 'sections', 'whatYouLearn'])?.replace(/[¿?]/g, '') ?? 'Qué aprenderás',
      text: cls.whatYouLearn.join(', '),
    });
  }
  if (cls.forWhom) {
    lines.push({
      key: 'forWhom',
      label: readMsg(messages, ['classDetail', 'prep', 'forWhomUpper']) ? 'Para quién' : 'Para quién',
      text: cls.forWhom,
    });
  }
  if (cls.requirements?.length) {
    lines.push({
      key: 'requirements',
      label: readMsg(messages, ['classDetail', 'sections', 'requirements']) ?? 'Requisitos',
      text: cls.requirements.join(', '),
    });
  }
  const footwearLabel = readMsg(messages, ['classDetail', 'prep', 'footwear']) ?? 'Calzado';
  const clothingLabel = readMsg(messages, ['classDetail', 'prep', 'clothing']) ?? 'Ropa';
  const bring = [
    cls.footwear?.length ? `${footwearLabel}: ${cls.footwear.join(', ')}` : '',
    cls.clothing ? `${clothingLabel}: ${cls.clothing}` : '',
    cls.toBring?.length ? cls.toBring.join(', ') : '',
  ].filter(Boolean);
  if (bring.length) {
    lines.push({
      key: 'bring',
      label: readMsg(messages, ['classDetail', 'sections', 'whatToBring'])?.replace(/[¿?]/g, '') ?? 'Qué traer',
      text: bring.join(' · '),
    });
  }
  return lines;
}

/**
 * ¿El texto tiene más de `maxLines` líneas en una columna de mobile? Estimación conservadora (pocos
 * caracteres por línea): en el peor caso muestra un "Leer más" que no esconde nada, nunca al revés.
 */
export function needsReadMore(text: string | undefined, maxLines = 4, charsPerLine = 34): boolean {
  if (!text) return false;
  const lines = text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / charsPerLine)), 0);
  return lines > maxLines;
}
