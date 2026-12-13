import type { Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { AlertCircle } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadBookingActionByToken } from '@/lib/bookings/tokens';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { pickNamespaces } from '@/i18n/request';
import AccionReservaClient from './AccionReservaClient';

export const dynamic = 'force-dynamic';

const ACCION_CLIENT_NAMESPACES = ['common', 'booking'] as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const t = await getTranslations({ locale, namespace: 'booking.accion' });
  return {
    title: t('metaTitle'),
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
  };
}

export default async function AccionReservaPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const { t } = await searchParams;
  const token = typeof t === 'string' ? t.trim() : '';

  const result = token
    ? await loadBookingActionByToken(createAdminClient(), token)
    : ({ ok: false, reason: 'missing' } as const);

  const [allMessages, tr] = await Promise.all([
    getMessages(),
    getTranslations({ locale, namespace: 'booking.accion' }),
  ]);
  const clientMessages = pickNamespaces(allMessages, ACCION_CLIENT_NAMESPACES);

  return (
    <main className="min-h-[70vh] bg-neutral-50 py-10 px-4 flex items-start justify-center">
      <div className="w-full max-w-lg">
        {result.ok ? (
          <NextIntlClientProvider locale={locale} messages={clientMessages}>
            <AccionReservaClient
              token={token}
              booking={result.booking}
              initialUsed={result.used}
            />
          </NextIntlClientProvider>
        ) : (
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-sm p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-yellow-bg text-yellow-dark flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" aria-hidden="true" />
            </div>
            <h1 className="text-xl font-black text-neutral-900">
              {result.reason === 'expired' ? tr('expiredTitle') : tr('invalidTitle')}
            </h1>
            <p className="text-sm text-neutral-600">
              {result.reason === 'expired' ? tr('expiredBody') : tr('invalidBody')}
            </p>
            <div className="pt-2">
              <Link href="/dashboard/reservas" className="btn-primary btn-sm inline-flex">
                {tr('goToReceived')}
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
