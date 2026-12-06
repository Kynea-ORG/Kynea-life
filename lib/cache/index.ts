import { unstable_cache, revalidatePath, revalidateTag } from 'next/cache';
import { DEFAULT_LOCALE, LOCALES } from '@/i18n/routing';
import { extractLocaleFromPath, localizePath } from '@/lib/i18n/paths';

/**
 * Safe wrapper around Next.js `unstable_cache`.
 *
 * In non-Next runtime environments (such as Vitest unit tests where Next's
 * `incrementalCache` is not mounted), calling `unstable_cache` directly throws
 * "Invariant: incrementalCache missing". This wrapper detects test environments
 * and bypasses the cache, executing the callback directly.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function safeCache<T extends (...args: any[]) => Promise<any>>(
  cb: T,
  keyParts?: string[],
  options?: {
    revalidate?: number | false;
    tags?: string[];
  }
): T {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return cb;
  }
  return unstable_cache(cb, keyParts, options);
}

/**
 * Safe wrapper around Next.js `revalidateTag`.
 *
 * Next.js 16 requires a second argument ('max' or a CacheLifeConfig object)
 * to avoid deprecation warnings.
 * In environments outside Next.js request/static-generation context (e.g. tests),
 * it silently ignores missing static store errors.
 */
export function safeRevalidateTag(tag: string, profile: string = 'max'): void {
  try {
    revalidateTag(tag, profile);
  } catch {
    // Silently ignore outside Next.js server context (e.g. unit tests)
  }
}

/**
 * Revalidates a route across all supported locales (both unprefixed default `/`
 * and prefixed `/es`, `/en`, `/pt` paths under `app/[locale]/...`).
 */
export function revalidateLocalizedPath(path: string, type?: 'layout' | 'page'): void {
  const { pathWithoutLocale } = extractLocaleFromPath(path);
  const cleanPath =
    pathWithoutLocale.length > 1 && pathWithoutLocale.endsWith('/')
      ? pathWithoutLocale.slice(0, -1)
      : pathWithoutLocale;

  const targets = new Set<string>();
  for (const locale of LOCALES) {
    targets.add(localizePath(cleanPath, locale));
  }
  // next-intl with localePrefix: 'as-needed' internally rewrites '/' -> '/es'
  targets.add(cleanPath === '/' ? `/${DEFAULT_LOCALE}` : `/${DEFAULT_LOCALE}${cleanPath}`);
  // Next.js 16 dynamic segment invalidation for app/[locale]/... layouts & pages
  if (type) {
    targets.add(cleanPath === '/' ? '/[locale]' : `/[locale]${cleanPath}`);
  }

  for (const target of targets) {
    try {
      if (type) {
        revalidatePath(target, type);
      } else {
        revalidatePath(target);
      }
    } catch {
      // Silently ignore outside Next.js server context (e.g. unit tests)
    }
  }
}
