import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { routing, type AppLocale } from './routing';

export type MessageNamespace = 'common' | 'header';

/**
 * Carga particionada por namespace para que cada ruta/layout serialice solo
 * las claves que necesita al cliente y mantenga el payload SSR acotado (<35KB gzipped).
 */
export async function loadMessages(locale: AppLocale) {
  const [common, header] = await Promise.all([
    import(`../messages/${locale}/common.json`),
    import(`../messages/${locale}/header.json`),
  ]);

  return {
    common: common.default,
    header: header.default,
  };
}

export function pickNamespaces<T extends Record<string, unknown>, K extends keyof T>(
  messages: T,
  namespaces: readonly K[],
): Pick<T, K> {
  const picked = {} as Pick<T, K>;
  for (const ns of namespaces) {
    if (ns in messages) {
      picked[ns] = messages[ns];
    }
  }
  return picked;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;

  return {
    locale,
    messages: await loadMessages(locale),
  };
});
