import { redirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { localizePath } from '@/lib/i18n/paths';

/** Compatibilidad: "Mis reservas" vive ahora en /dashboard/mis-reservas para cualquier rol. */
export default async function LegacyAlumnoReservasRedirectPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);
  redirect(localizePath('/dashboard/mis-reservas', locale));
}
