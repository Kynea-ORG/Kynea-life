'use client';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CalendarCheck } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { DanceClass } from '@/lib/types';
import { getBookability } from '@/lib/bookings/rules';
import { createClient } from '@/lib/supabase/client';
import BookingDialog from './BookingDialog';
import { classUrl } from '@/lib/classes/helpers';

interface Props {
  cls: DanceClass;
  isLoggedIn: boolean;
  /** true cuando el usuario autenticado es el profesor/academia dueño de la clase. */
  isOwnClass?: boolean;
  /** 'sidebar' = botón grande de la tarjeta de acciones; 'bar' = barra fija inferior en móvil. */
  variant: 'sidebar' | 'bar';
  /** true cuando el flag 'bookings' tiene roleModes.alumno === 'all' (evita consultas extra). */
  bookingsOpenForStudents?: boolean;
  /** true cuando el flag 'bookings' está completamente apagado (status === 'off'). */
  bookingsDisabled?: boolean;
  /** Acceso ya resuelto por el padre para evitar RPCs duplicadas entre sidebar y bar. */
  resolvedBookingsAccess?: boolean;
}

/**
 * Botón "Reservar" de la ficha de clase y su ventana de reserva. Se muestra solo si la clase
 * acepta reservas (booking_mode ≠ none), no es de un organizador externo y el usuario tiene
 * acceso según el flag 'bookings'. Los botones de WhatsApp/Instagram se mantienen al lado.
 */
export default function BookingCta({
  cls,
  isLoggedIn,
  isOwnClass = false,
  variant,
  bookingsOpenForStudents = true,
  bookingsDisabled = false,
  resolvedBookingsAccess,
}: Props) {
  const t = useTranslations('booking.cta');
  const bookability = getBookability(cls);
  const [open, setOpen] = useState(false);
  const [selfCheckedAccess, setSelfCheckedAccess] = useState(false);

  const canRenderByClass = bookability.bookable || bookability.reason === 'sold_out';
  const needsClientCheck =
    !bookingsDisabled &&
    !bookingsOpenForStudents &&
    isLoggedIn &&
    canRenderByClass &&
    resolvedBookingsAccess === undefined;

  useEffect(() => {
    if (!needsClientCheck) return;
    let cancelled = false;
    createClient()
      .rpc('has_feature_flag', { p_flag_key: 'bookings' })
      .then(
        ({ data, error }) => {
          if (!cancelled) setSelfCheckedAccess(!error && data === true);
        },
        () => {
          if (!cancelled) setSelfCheckedAccess(false);
        },
      );
    return () => {
      cancelled = true;
    };
  }, [needsClientCheck]);

  const hasBookingFlagAccess = bookingsDisabled
    ? false
    : bookingsOpenForStudents
      ? true
      : !isLoggedIn
        ? false
        : resolvedBookingsAccess !== undefined
          ? resolvedBookingsAccess
          : selfCheckedAccess;

  const base = variant === 'sidebar'
    ? 'w-full flex items-center justify-center gap-2 font-bold py-3.5 rounded-btn transition-[background-color,border-color] active:scale-[0.97] text-[15px] border-2'
    : 'flex-[1.4] flex items-center justify-center gap-2 font-bold py-3 px-3 rounded-btn text-[14px] transition-colors active:scale-[0.97] border-2';

  if (!canRenderByClass || !hasBookingFlagAccess) return null;

  if (isOwnClass) {
    return (
      <Link
        href="/dashboard/reservas"
        className={`${base} bg-neutral-900 border-neutral-900 hover:bg-neutral-800 hover:border-neutral-800 text-white`}
      >
        <CalendarCheck className="w-4 h-4 shrink-0" />
        <span className="truncate">{t('manageBookings')}</span>
      </Link>
    );
  }

  if (!bookability.bookable) {
    return (
      <button type="button" disabled className={`${base} bg-neutral-100 border-neutral-100 text-neutral-400 cursor-not-allowed`}>
        <CalendarCheck className="w-4 h-4 shrink-0" />
        <span className="truncate">{t('soldOut')}</span>
      </button>
    );
  }

  const buttonClass = `${base} bg-primary border-primary hover:bg-primary-dark hover:border-primary-dark text-white`;

  return (
    <>
      {isLoggedIn ? (
        <button type="button" onClick={() => setOpen(true)} className={buttonClass}>
          <CalendarCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('book')}</span>
        </button>
      ) : (
        <Link href={`/login?redirect=${encodeURIComponent(classUrl(cls))}`} className={buttonClass}>
          <CalendarCheck className="w-4 h-4 shrink-0" />
          <span className="truncate">{t('book')}</span>
        </Link>
      )}
      {open && <BookingDialog cls={cls} onClose={() => setOpen(false)} />}
    </>
  );
}
