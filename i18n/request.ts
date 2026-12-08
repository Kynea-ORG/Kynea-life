import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { routing, type AppLocale } from './routing';

export type MessageNamespace =
  | 'common'
  | 'header'
  | 'home'
  | 'catalog'
  | 'classDetail'
  | 'booking'
  | 'auth'
  | 'dashboard'
  | 'blog'
  | 'legal';

/**
 * Carga particionada por namespace para que cada ruta/layout serialice solo
 * las claves que necesita al cliente y mantenga el payload SSR acotado (<35KB gzipped).
 */
export async function loadMessages(locale: AppLocale) {
  const [common, header, home, catalog, classDetail, booking, auth, dashboard, blog, legal] = await Promise.all([
    import(`../messages/${locale}/common.json`),
    import(`../messages/${locale}/header.json`),
    import(`../messages/${locale}/home.json`),
    import(`../messages/${locale}/catalog.json`),
    import(`../messages/${locale}/classDetail.json`),
    import(`../messages/${locale}/booking.json`),
    import(`../messages/${locale}/auth.json`),
    import(`../messages/${locale}/dashboard.json`),
    import(`../messages/${locale}/blog.json`),
    import(`../messages/${locale}/legal.json`),
  ]);

  return {
    common: common.default,
    header: header.default,
    home: home.default,
    catalog: catalog.default,
    classDetail: classDetail.default,
    booking: booking.default,
    auth: auth.default,
    dashboard: dashboard.default,
    blog: blog.default,
    legal: legal.default,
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
