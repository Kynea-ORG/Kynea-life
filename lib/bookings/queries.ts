import { createClient } from '@/lib/supabase/server';
import { hasClassEndedLima, isoWeekday, pickInitialSchedule, toLimaDateString } from './dates';
import { mapMyBookingRow, mapSessionRow, mapTeacherBookingRow } from './mappers';
import type { ClassSession, MyBooking, TeacherBooking } from './types';

export interface UpcomingBookingsSummary {
  total: number;
  byClassId: Record<string, number>;
}

export interface UpcomingBookingCountRow {
  class_id: string;
  session_id?: string | null;
  status: string;
  seats?: number | null;
  class?: {
    start_date?: string | null;
    end_date?: string | null;
    class_schedules?: { day_of_week: number; start_time: string; end_time: string }[] | null;
  } | null;
  session?: {
    session_date?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    status?: string | null;
  } | null;
}

const UPCOMING_COUNTED_STATUSES = new Set(['pending_confirmation', 'confirmed']);
const SUPERUSER_BOOKINGS_CHUNK_SIZE = 100;
const SUPERUSER_BOOKINGS_PAGE_SIZE = 1000;

/**
 * Filtra las clases elegibles para tener reservas activas (excluye `bookingMode === 'none'`
 * y clases de organizador externo).
 */
export function filterBookableClassIds(
  classes: readonly { id: string; bookingMode?: string | null; externalOrganizer?: unknown }[],
): string[] {
  return classes
    .filter(c => Boolean(c.bookingMode) && c.bookingMode !== 'none' && !c.externalOrganizer)
    .map(c => c.id);
}

/**
 * Cuenta reservas activas próximas (`pending_confirmation` y `confirmed`) cuyas sesiones/clases
 * aún no hayan finalizado en hora Lima. Cuenta cantidad de reservas (filas), NO suma `seats`.
 */
export function summarizeUpcomingBookings(
  rows: readonly UpcomingBookingCountRow[],
  now: Date | string = new Date(),
): UpcomingBookingsSummary {
  const today = toLimaDateString(now);
  const byClassId: Record<string, number> = {};
  let total = 0;

  for (const row of rows) {
    if (!UPCOMING_COUNTED_STATUSES.has(row.status)) continue;

    if (row.session_id) {
      if (row.session?.status === 'cancelled') continue;
      const effectiveEnd = row.session?.session_date ?? undefined;
      const startTime = row.session?.start_time ? row.session.start_time.slice(0, 5) : undefined;
      const endTime = row.session?.end_time ? row.session.end_time.slice(0, 5) : undefined;
      if (effectiveEnd && hasClassEndedLima(effectiveEnd, endTime, startTime, today, now)) {
        continue;
      }
    } else {
      const effectiveEnd = row.class?.end_date ?? row.class?.start_date ?? undefined;
      if (effectiveEnd) {
        const schedules = row.class?.class_schedules ?? [];
        const targetDay = isoWeekday(effectiveEnd);
        const daySchedules = schedules.filter(s => s.day_of_week === targetDay);

        if (daySchedules.length > 0) {
          const allEnded = daySchedules.every(s =>
            hasClassEndedLima(
              effectiveEnd,
              s.end_time ? s.end_time.slice(0, 5) : undefined,
              s.start_time ? s.start_time.slice(0, 5) : undefined,
              today,
              now,
            ),
          );
          if (allEnded) continue;
        } else {
          const schedule = pickInitialSchedule(schedules, effectiveEnd ?? row.class?.start_date);
          const startTime = schedule?.start_time ? schedule.start_time.slice(0, 5) : undefined;
          const endTime = schedule?.end_time ? schedule.end_time.slice(0, 5) : undefined;
          if (hasClassEndedLima(effectiveEnd, endTime, startTime, today, now)) {
            continue;
          }
        }
      }
    }

    total += 1;
    byClassId[row.class_id] = (byClassId[row.class_id] ?? 0) + 1;
  }

  return { total, byClassId };
}

/**
 * Resumen de reservas activas próximas para las clases gestionadas por el superusuario.
 * Usa el cliente autenticado (RLS `bookings_select` habilita lectura a `is_admin()`).
 * Trocea `classIds` en lotes seguros (evita 414 URI Too Long) y pagina con `.range()`
 * para superar el límite por defecto de 1000 filas de PostgREST.
 * Debe invocarse únicamente cuando `isSuperuser === true`.
 */
export async function fetchSuperuserUpcomingBookingsSummary(
  classIds: readonly string[],
  now: Date = new Date(),
): Promise<UpcomingBookingsSummary> {
  const uniqueIds = [...new Set(classIds.filter(Boolean))];
  if (uniqueIds.length === 0) return { total: 0, byClassId: {} };

  const supabase = await createClient();
  const allRows: UpcomingBookingCountRow[] = [];

  for (let i = 0; i < uniqueIds.length; i += SUPERUSER_BOOKINGS_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + SUPERUSER_BOOKINGS_CHUNK_SIZE);

    for (let from = 0; ; from += SUPERUSER_BOOKINGS_PAGE_SIZE) {
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          class_id, session_id, status,
          class:classes(start_date, end_date, class_schedules(day_of_week, start_time, end_time)),
          session:class_sessions(session_date, start_time, end_time, status)
        `)
        .in('class_id', chunk)
        .in('status', ['pending_confirmation', 'confirmed'])
        .order('id', { ascending: true })
        .range(from, from + SUPERUSER_BOOKINGS_PAGE_SIZE - 1);

      if (error) {
        console.error('[fetchSuperuserUpcomingBookingsSummary]', error.message);
        return { total: 0, byClassId: {} };
      }

      const page = (data ?? []) as unknown as UpcomingBookingCountRow[];
      allRows.push(...page);
      if (page.length < SUPERUSER_BOOKINGS_PAGE_SIZE) break;
    }
  }

  return summarizeUpcomingBookings(allRows, now);
}

/** Fechas reservables de una clase "por fecha", con los cupos ocupados de cada una. */
export async function fetchClassSessions(classId: string): Promise<ClassSession[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_class_sessions', { p_class_id: classId });
  if (error) {
    console.error('[fetchClassSessions]', error.message);
    return [];
  }
  return ((data ?? []) as Parameters<typeof mapSessionRow>[1][]).map(row => mapSessionRow(classId, row));
}

/** Reservas del usuario que inició sesión (cualquier rol; la RLS ya limita a las suyas). */
export async function fetchMyBookings(userId: string): Promise<MyBooking[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('bookings')
    .select(`
      id, status, seats, price_amount, currency, payment_method, created_at, confirmed_at, cancelled_at, cancel_reason,
      student_note,
      class:classes(id, title, slug, type, cover_image, modality, cancellation_policy, contact_mode, start_date, end_date,
        footwear, clothing, to_bring, requirements,
        venue:venues(name, address, reference, maps_url, place_id, lat, lng, city),
        teacher:public_profiles!teacher_id(name, photo_url, whatsapp, instagram, show_whatsapp),
        class_schedules(day_of_week, start_time, end_time),
        class_styles(is_main, dance_styles(slug))),
      session:class_sessions(id, session_date, start_time, end_time, status)
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) {
    console.error('[fetchMyBookings]', error.message);
    return [];
  }
  return ((data ?? []) as unknown as Parameters<typeof mapMyBookingRow>[0][]).map(mapMyBookingRow);
}

/**
 * Reservas recibidas por el profesor/academia (RPC: incluye el nombre del alumno, nunca su correo).
 * `includeAll` solo surte efecto si el usuario es admin (modo Superusuario/Admin).
 */
export async function fetchTeacherBookings(
  options?: string | { classId?: string; includeAll?: boolean },
): Promise<TeacherBooking[]> {
  const classId = typeof options === 'string' ? options : options?.classId;
  const includeAll = typeof options === 'object' ? Boolean(options?.includeAll) : false;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('list_teacher_bookings', {
    p_class_id: classId ?? null,
    p_include_all: includeAll,
  });
  if (error) {
    console.error('[fetchTeacherBookings]', error.message);
    return [];
  }
  return ((data ?? []) as Parameters<typeof mapTeacherBookingRow>[0][]).map(mapTeacherBookingRow);
}
