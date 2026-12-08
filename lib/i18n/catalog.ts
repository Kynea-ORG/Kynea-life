import { getCurrencySymbol } from '@/lib/currencies';
import { getIntlLocale } from '@/lib/i18n/format';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import type { StyleTranslations } from '@/lib/types';

type MessagesMap = Record<string, unknown>;

export interface TranslatableStyle {
  name: string;
  translations?: StyleTranslations | null;
}

function readNested(obj: unknown, path: readonly string[]): string | undefined {
  let curr: unknown = obj;
  for (const key of path) {
    if (!curr || typeof curr !== 'object' || !(key in curr)) return undefined;
    curr = (curr as Record<string, unknown>)[key];
  }
  return typeof curr === 'string' ? curr : undefined;
}

/**
 * Normalizes a dance style name or slug into its canonical slug form
 * (e.g. "Contemporáneo" -> "contemporaneo", "Danzas Árabes" -> "danzas-arabes").
 */
export function normalizeStyleSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function translateClassType(messages: MessagesMap | undefined, type: string): string {
  return (
    readNested(messages, ['catalog', 'types', type]) ??
    readNested(messages, ['common', 'classCard', 'types', type]) ??
    type
  );
}

export function translateModality(messages: MessagesMap | undefined, modality: string): string {
  return (
    readNested(messages, ['catalog', 'modalities', modality]) ??
    readNested(messages, ['common', 'classCard', 'modalities', modality]) ??
    modality
  );
}

export function translatePriceType(messages: MessagesMap | undefined, priceType: string): string {
  return readNested(messages, ['catalog', 'priceTypes', priceType]) ?? priceType;
}

export function translateLevel(messages: MessagesMap | undefined, level: string): string {
  return (
    readNested(messages, ['catalog', 'levels', level]) ??
    readNested(messages, ['common', 'classCard', 'levels', level]) ??
    level
  );
}

export function translateDay(
  messages: MessagesMap | undefined,
  day: string,
  short = false,
): string {
  if (day === 'Hoy') {
    return readNested(messages, ['catalog', 'days', 'today']) ?? day;
  }
  if (short) {
    return (
      readNested(messages, ['catalog', 'days', 'short', day]) ??
      readNested(messages, ['common', 'classCard', 'days', day])?.slice(0, 3) ??
      day.slice(0, 3)
    );
  }
  return (
    readNested(messages, ['catalog', 'days', 'full', day]) ??
    readNested(messages, ['common', 'classCard', 'days', day]) ??
    day
  );
}

export function translateTimeOfDay(messages: MessagesMap | undefined, slot: string): string {
  return readNested(messages, ['catalog', 'timesOfDay', slot]) ?? slot;
}

export function translateStyleName(
  style: TranslatableStyle,
  locale: AppLocale | string = DEFAULT_LOCALE,
): string {
  if (!style?.name) return '';
  return style.translations?.[locale]?.trim() || style.name;
}

export function buildStyleTranslationsMap(
  styles: readonly TranslatableStyle[],
): Record<string, StyleTranslations> {
  const map: Record<string, StyleTranslations> = {};
  for (const s of styles) {
    if (s.name && s.translations && Object.keys(s.translations).length > 0) {
      map[s.name] = s.translations;
    }
  }
  return map;
}

export function formatLocalizedPrice(
  priceType: string,
  price: number,
  currency: string,
  messages?: MessagesMap,
): string {
  if (priceType === 'Gratis') {
    return readNested(messages, ['common', 'classCard', 'free']) ?? 'Gratis';
  }
  const symbol = getCurrencySymbol(currency);
  const perMonth = readNested(messages, ['common', 'classCard', 'perMonth']) ?? '/mes';
  const perClass = readNested(messages, ['common', 'classCard', 'perClass']) ?? '/clase';
  const suffix = priceType === 'Mensual' ? perMonth : priceType === 'Por clase' ? perClass : '';
  const needsSpace = /[a-zA-Z]$/.test(symbol);
  return `${symbol}${needsSpace ? ' ' : ''}${price}${suffix}`;
}

export function formatLocalizedFriendlyDate(
  dateStr: string,
  locale: AppLocale | string = DEFAULT_LOCALE,
): string {
  const date = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  const raw = date.toLocaleDateString(getIntlLocale(locale), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return raw
    .replace(/[.,]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function formatLocalizedTimeSlots(
  slots: { days: string[]; startTime: string; endTime: string }[],
  messages?: MessagesMap,
): string {
  return slots
    .map(
      s =>
        `${s.days.map(d => translateDay(messages, d)).join(', ')} · ${s.startTime.slice(0, 5)} – ${s.endTime.slice(0, 5)}`,
    )
    .join(' | ');
}
