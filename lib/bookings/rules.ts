import { DAY_MAP, getTodayLima, isClassExpired } from '@/lib/classes/helpers';
import { hasStartPassedLima, pickInitialSchedule } from './dates';
import type { BookingMode, BookingStatus, CancellationPolicy } from './types';

export type Bookability =
  | { bookable: true }
  | { bookable: false; reason: 'disabled' | 'external' | 'unpublished' | 'expired' | 'sold_out' };

interface BookableSlot {
  days?: string[];
  startTime?: string;
  endTime?: string;
}

interface BookableClass {
  bookingMode?: BookingMode;
  status: string;
  externalOrganizer?: unknown;
  availableSpots?: number;
  startDate?: string | null;
  endDate?: string | null;
  timeSlots?: BookableSlot[];
}

/** Extrae el horario inicial desde los `timeSlots` del modelo `DanceClass` para una `startDate`. */
export function initialClassStartTime(
  timeSlots: BookableSlot[] | undefined,
  startDate?: string | null,
): string | undefined {
  if (!timeSlots?.length) return undefined;
  const expanded: { dayOfWeek: number; startTime: string }[] = [];
  for (const slot of timeSlots) {
    if (!slot.startTime) continue;
    const days = slot.days?.length ? slot.days : [''];
    for (const d of days) {
      expanded.push({ dayOfWeek: DAY_MAP[d] ?? 99, startTime: slot.startTime });
    }
  }
  return pickInitialSchedule(expanded, startDate)?.startTime ?? timeSlots[0]?.startTime;
}

/**
 * ¿Se muestra el botón "Reservar" para esta clase? La decisión final la toma siempre la base de
 * datos (reserve_booking); esto solo decide qué mostrar. Una clase de organizador externo nunca
 * es reservable (no tiene profesor ni cuenta que reciba la reserva).
 */
export function getBookability(cls: BookableClass, now = new Date()): Bookability {
  if (!cls.bookingMode || cls.bookingMode === 'none') return { bookable: false, reason: 'disabled' };
  if (cls.externalOrganizer) return { bookable: false, reason: 'external' };
  if (cls.status !== 'published') return { bookable: false, reason: 'unpublished' };
  const todayLima = getTodayLima(now);
  if (isClassExpired(cls, todayLima, now)) return { bookable: false, reason: 'expired' };
  if (cls.bookingMode === 'class' && cls.startDate) {
    const startTime = initialClassStartTime(cls.timeSlots, cls.startDate);
    if (hasStartPassedLima(cls.startDate, startTime, now)) {
      return { bookable: false, reason: 'expired' };
    }
  }
  // En modo "por fecha" los cupos son de cada fecha, no de la clase.
  if (cls.bookingMode === 'class' && cls.availableSpots === 0) return { bookable: false, reason: 'sold_out' };
  return { bookable: true };
}

const STATUS_LABELS: Record<BookingStatus, string> = {
  hold: 'Cupo guardado',
  pending_payment: 'Pendiente de pago',
  pending_confirmation: 'Pendiente de confirmación',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
  expired: 'Sin confirmar',
  attended: 'Asistió',
  no_show: 'No asistió',
};

export function bookingStatusLabel(status: BookingStatus): string {
  return STATUS_LABELS[status] ?? status;
}

const STUDENT_STATUS_LABELS: Partial<Record<BookingStatus, string>> = {
  attended: 'Asististe',
  no_show: 'No asististe',
};

/** Etiqueta de estado en 1ª persona para la vista del alumno ("Mis reservas"). */
export function studentBookingStatusLabel(
  status: BookingStatus,
  options?: { isPast?: boolean },
): string {
  if (options?.isPast && status === 'confirmed') return 'Asistencia por registrar';
  return STUDENT_STATUS_LABELS[status] ?? bookingStatusLabel(status);
}

/** Estados que ocupan cupo y se pueden cancelar. */
export function isActiveBookingStatus(status: BookingStatus): boolean {
  return status === 'hold' || status === 'pending_payment' || status === 'pending_confirmation' || status === 'confirmed';
}

const POLICY_TEXT: Record<CancellationPolicy, string> = {
  flexible: 'Flexible: cancela hasta 24 horas antes de la clase.',
  moderada: 'Moderada: cancela hasta 48 horas antes de la clase.',
  estricta: 'Estricta: cancela hasta 7 días antes de la clase.',
};

export function cancellationPolicyText(policy?: CancellationPolicy): string {
  return POLICY_TEXT[policy ?? 'moderada'];
}
