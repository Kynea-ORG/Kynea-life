import { redirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { localizePath } from '@/lib/i18n/paths';
import { fetchAdminCreatedUsers } from '@/lib/admin/queries';
import UsuariosClient from '../UsuariosClient';

export const dynamic = 'force-dynamic';

function parsePage(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
}

export default async function AdminUsuariosPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const [{ locale: rawLocale }, { page: rawPage }] = await Promise.all([params, searchParams]);
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  const page = parsePage(rawPage);

  const data = await fetchAdminCreatedUsers(page);

  if (data.users.length === 0 && page > 1) {
    redirect(localizePath('/dashboard/admin/usuarios', locale));
  }

  return <UsuariosClient {...data} locale={locale} />;
}
