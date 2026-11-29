import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { fetchMyBookings } from '@/lib/bookings/queries';
import { getTodayLima } from '@/lib/classes/helpers';
import { requireFeatureFlag } from '@/lib/flags/server';
import MisReservasClient from './MisReservasClient';

export default async function MisReservasPage() {
  const user = await getUser();
  if (!user) redirect('/login');
  await requireFeatureFlag('bookings', '/dashboard');
  const [profile, bookings] = await Promise.all([
    getCurrentProfile(),
    fetchMyBookings(user.id),
  ]);
  const isTeacherOrAcademy = profile?.role === 'profesor' || profile?.role === 'academia';
  const now = new Date();
  return (
    <MisReservasClient
      bookings={bookings}
      today={getTodayLima(now)}
      nowIso={now.toISOString()}
      showReceivedLink={isTeacherOrAcademy}
    />
  );
}
