import { redirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { localizePath } from '@/lib/i18n/paths';
import { getUser } from '@/lib/auth/getUser';
import { fetchIsAdmin, fetchPendingAcademiaRequests } from '@/lib/admin/queries';
import AdminNav from './AdminNav';

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;

  const user = await getUser();
  if (!user) redirect(localizePath('/login', locale));

  // Silent redirect on purpose — no 404, no "forbidden" page, no hint that
  // /dashboard/admin exists as a distinct gated route for non-admins.
  if (!(await fetchIsAdmin())) redirect(localizePath('/dashboard', locale));

  const pendingCount = (await fetchPendingAcademiaRequests()).length;

  return (
    <div>
      <AdminNav pendingCount={pendingCount} />
      {children}
    </div>
  );
}
