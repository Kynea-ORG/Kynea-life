import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { isAppLocale } from './paths';

export const INTL_LOCALE_MAP: Record<AppLocale, string> = {
  es: 'es-PE',
  en: 'en-US',
  pt: 'pt-BR',
};

export function getIntlLocale(locale: string | null | undefined): string {
  if (isAppLocale(locale)) {
    return INTL_LOCALE_MAP[locale];
  }
  return INTL_LOCALE_MAP[DEFAULT_LOCALE];
}

export function formatDate(
  date: Date | string | number,
  locale: AppLocale = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  },
): string {
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat(getIntlLocale(locale), options).format(parsed);
}

export function formatNumber(
  value: number,
  locale: AppLocale = DEFAULT_LOCALE,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), options).format(value);
}

export function formatCurrency(
  amount: number,
  currency = 'PEN',
  locale: AppLocale = DEFAULT_LOCALE,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), {
    style: 'currency',
    currency,
    ...options,
  }).format(amount);
}

export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  locale: AppLocale = DEFAULT_LOCALE,
  options: Intl.RelativeTimeFormatOptions = { numeric: 'auto' },
): string {
  return new Intl.RelativeTimeFormat(getIntlLocale(locale), options).format(value, unit);
}
