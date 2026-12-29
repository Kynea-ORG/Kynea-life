import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { localizePath } from '@/lib/i18n/paths';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { fetchTeacherClasses, fetchSuperuserClasses } from '@/lib/classes/queries';
import { fetchSuperuserUpcomingBookingsSummary, filterBookableClassIds } from '@/lib/bookings/queries';
import DashboardTableSkeleton from '@/components/skeletons/DashboardTableSkeleton';
import MisClasesClient from './MisClasesClient';

export default async function MisClasesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) redirect(localizePath('/login', locale));

  const [profile, isSuperuser] = await Promise.all([
    getCurrentProfile(),
    isSuperuserModeActive(),
  ]);

  if (!isSuperuser && (!profile?.role || !['profesor', 'academia'].includes(profile.role))) {
    redirect(localizePath('/dashboard/alumno', locale));
  }

  const isAcademiaPending = !isSuperuser && profile?.role === 'academia' && !profile?.academia_approved_at;
  const classes = isSuperuser ? await fetchSuperuserClasses() : await fetchTeacherClasses(user.id);
  const upcomingBookingsByClassId = isSuperuser
    ? (await fetchSuperuserUpcomingBookingsSummary(filterBookableClassIds(classes))).byClassId
    : undefined;

  // MisClasesClient reads ?published=1 via useSearchParams (publish success
  // toast), which requires a Suspense boundary.
  return (
    <Suspense fallback={<DashboardTableSkeleton />}>
      <MisClasesClient
        initialClasses={classes}
        academiaPending={isAcademiaPending}
        isSuperuser={isSuperuser}
        upcomingBookingsByClassId={upcomingBookingsByClassId}
      />
    </Suspense>
  );
}
