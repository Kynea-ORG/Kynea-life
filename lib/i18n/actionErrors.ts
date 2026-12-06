import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { isAppLocale } from './paths';
import esDashboard from '@/messages/es/dashboard.json';
import enDashboard from '@/messages/en/dashboard.json';
import ptDashboard from '@/messages/pt/dashboard.json';

const SERVER_ERRORS_BY_LOCALE: Record<AppLocale, Record<string, unknown>> = {
  es: esDashboard.serverErrors,
  en: enDashboard.serverErrors,
  pt: ptDashboard.serverErrors,
};

const SHORT_MONTHS_BY_LOCALE: Record<AppLocale, Record<string, string>> = {
  es: esDashboard.yearMonthPicker.shortMonths,
  en: enDashboard.yearMonthPicker.shortMonths,
  pt: ptDashboard.yearMonthPicker.shortMonths,
};

function readPath(obj: Record<string, unknown>, path: string): string | undefined {
  let curr: unknown = obj;
  for (const part of path.split('.')) {
    if (!curr || typeof curr !== 'object' || !(part in curr)) return undefined;
    curr = (curr as Record<string, unknown>)[part];
  }
  return typeof curr === 'string' ? curr : undefined;
}

export function resolveErrorLocale(locale?: string | null): AppLocale {
  return isAppLocale(locale) ? locale : DEFAULT_LOCALE;
}

/**
 * Pure, sync lookup into `messages/{locale}/dashboard.json#serverErrors`.
 * Defaults to `es` so existing unit tests without an explicit locale stay green.
 */
export function tServerError(
  key: string,
  params?: Record<string, string | number>,
  locale?: string | null,
): string {
  const loc = resolveErrorLocale(locale);
  const template =
    readPath(SERVER_ERRORS_BY_LOCALE[loc], key) ??
    readPath(SERVER_ERRORS_BY_LOCALE[DEFAULT_LOCALE], key) ??
    key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in params ? String(params[name]) : `{${name}}`,
  );
}

export function getLocalizedShortMonth(monthIndexZeroBased: number, locale?: string | null): string {
  const loc = resolveErrorLocale(locale);
  return SHORT_MONTHS_BY_LOCALE[loc][String(monthIndexZeroBased)] ?? '';
}
