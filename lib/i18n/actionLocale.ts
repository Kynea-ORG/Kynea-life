import { getLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { isAppLocale } from './paths';

/**
 * Resolves the active request locale inside Server Actions.
 * Falls back to `DEFAULT_LOCALE` when invoked outside a Next.js request context (e.g. Vitest).
 */
export async function getActionLocale(): Promise<AppLocale> {
  try {
    const raw = await getLocale();
    return isAppLocale(raw) ? raw : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}
