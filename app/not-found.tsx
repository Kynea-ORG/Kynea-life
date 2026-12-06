import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { isAppLocale, localizePath } from '@/lib/i18n/paths';
import './globals.css';

function parseAcceptLanguage(header: string | null): AppLocale | null {
  if (!header) return null;
  const candidates = header
    .split(',')
    .map(part => {
      const [rawTag, ...params] = part.trim().split(';');
      const tag = rawTag?.trim().toLowerCase() ?? '';
      let q = 1;
      for (const param of params) {
        const match = /^q=([0-9.]+)$/i.exec(param.trim());
        if (match) {
          const parsed = Number.parseFloat(match[1]);
          if (Number.isFinite(parsed)) q = parsed;
        }
      }
      return { base: tag.split('-')[0], q };
    })
    .filter(c => c.base && c.q > 0)
    .sort((a, b) => b.q - a.q);

  for (const { base } of candidates) {
    if (isAppLocale(base)) return base;
  }
  return null;
}

async function resolveNotFoundLocale(): Promise<AppLocale> {
  const [headerStore, cookieStore] = await Promise.all([headers(), cookies()]);
  const intlHeader = headerStore.get('x-next-intl-locale');
  if (isAppLocale(intlHeader)) return intlHeader;

  const cookieLocale = cookieStore.get('NEXT_LOCALE')?.value;
  if (isAppLocale(cookieLocale)) return cookieLocale;

  return parseAcceptLanguage(headerStore.get('accept-language')) ?? DEFAULT_LOCALE;
}

export default async function GlobalNotFound() {
  const locale = await resolveNotFoundLocale();
  const t = await getTranslations({ locale, namespace: 'common.notFound' });
  const homeHref = localizePath('/', locale);

  return (
    <html lang={locale} className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans bg-neutral-50">
        <div className="min-h-screen bg-neutral-50 flex items-center justify-center px-4">
          <div className="text-center max-w-md">
            <div className="mb-6">
              <Image src="/logo.png" alt="Kynea" width={120} height={40} className="mx-auto" />
            </div>
            <h1 className="text-6xl font-black text-neutral-900 mb-4">404</h1>
            <h2 className="text-xl font-bold text-neutral-900 mb-2">{t('title')}</h2>
            <p className="text-neutral-600 mb-8">{t('description')}</p>
            <Link
              href={homeHref}
              prefetch={false}
              className="inline-flex items-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold px-8 py-3 rounded-btn transition-colors active:scale-[0.97]"
            >
              {t('cta')}
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
