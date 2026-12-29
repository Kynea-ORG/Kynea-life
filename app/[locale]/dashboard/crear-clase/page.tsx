import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import { redirect } from '@/i18n/navigation';
import { fetchClassById, fetchAssignableProfiles } from '@/lib/classes/queries';
import { fetchDanceStyles, fetchClassLevels } from '@/lib/catalog/queries';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import CrearClaseForm from './CrearClaseForm';
import type { DanceClass } from '@/lib/types';

interface PageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ edit?: string }>;
}

export default async function CrearClasePage({ params: routeParams, searchParams }: PageProps) {
  const { locale: rawLocale } = await routeParams;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const user = await getUser();
  if (!user) redirect({ href: '/login', locale });

  const [profile, isSuperuser] = await Promise.all([
    getCurrentProfile(),
    isSuperuserModeActive(),
  ]);

  if (!isSuperuser && (!profile?.role || !['profesor', 'academia'].includes(profile.role))) {
    redirect({ href: '/dashboard/alumno', locale });
  }

  const isAcademiaPending = !isSuperuser && profile?.role === 'academia' && !profile?.academia_approved_at;

  const params = await searchParams;

  const [danceStyles, levels, editClass, assignableProfiles] = await Promise.all([
    fetchDanceStyles(),
    fetchClassLevels(),
    params.edit ? fetchClassById(params.edit) : Promise.resolve(null),
    isSuperuser ? fetchAssignableProfiles() : Promise.resolve([]),
  ]);

  return (
    <CrearClaseForm
      key={params.edit ?? 'new'}
      classId={params.edit ?? null}
      editClass={editClass as DanceClass | null}
      danceStyles={danceStyles}
      levels={levels.map(l => l.name)}
      academiaPending={isAcademiaPending}
      showWhatsapp={profile?.show_whatsapp ?? true}
      isSuperuser={isSuperuser}
      assignableProfiles={assignableProfiles}
    />
  );
}
