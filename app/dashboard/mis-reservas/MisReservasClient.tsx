'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  CalendarDays,
  Clock,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import { InstagramIcon, WhatsAppIcon } from '@/components/icons/SocialIcons';
import ClassTips from '@/components/booking/ClassTips';
import AddToCalendar from '@/components/booking/AddToCalendar';
import BookingsCalendar from '@/components/booking/BookingsCalendar';
import type { ClassType } from '@/lib/types';
import type { MyBooking } from '@/lib/bookings/types';
import { buildStudentToTeacherMessage, resolveTeacherChannels } from '@/lib/bookings/contact';
import { studentBookingStatusLabel } from '@/lib/bookings/rules';
import {
  cancellationDeadline,
  canStillCancel,
  classTimingLabel,
  countdownLabel,
  daysUntil,
  formatDeadlineLima,
  formatLongDate,
  formatShortDate,
  limaToDate,
  toLimaDateString,
} from '@/lib/bookings/dates';
import { groupMyBookings } from '@/lib/bookings/grouping';
import { cancelBooking } from '@/lib/bookings/actions';
import { classUrl } from '@/lib/classes/helpers';
import { formatPriceShort } from '@/lib/utils';

type Tab = 'upcoming' | 'history' | 'calendar';
type UpcomingFilter = 'all' | 'pending';

function bookingDetails(b: MyBooking) {
  return {
    date: b.session?.date ?? b.class.startDate,
    start: b.session?.startTime ?? b.class.startTime,
    end: b.session?.endTime ?? b.class.endTime,
  };
}

function timingBadgeClass(daysAway: number | null): string {
  return daysAway === 0 || daysAway === 1
    ? 'bg-primary-bg/70 text-primary'
    : 'bg-neutral-100 text-neutral-600';
}

function StatusBadge({ status, isPast }: { status: MyBooking['status']; isPast: boolean }) {
  const label = studentBookingStatusLabel(status, { isPast });
  if (!isPast && status === 'pending_confirmation') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 rounded-full px-2.5 py-0.5 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
        {label}
      </span>
    );
  }
  if ((!isPast && status === 'confirmed') || status === 'attended') {
    return (
      <span className="inline-flex items-center text-[12px] font-semibold bg-green-bg text-green-text rounded-full px-2.5 py-0.5 whitespace-nowrap">
        {label}
      </span>
    );
  }
  if (status === 'no_show') {
    return (
      <span className="inline-flex items-center text-[12px] font-semibold bg-red-bg text-red-text rounded-full px-2.5 py-0.5 whitespace-nowrap">
        {label}
      </span>
    );
  }
  if (isPast && status === 'confirmed') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] font-semibold bg-neutral-100 text-neutral-700 border border-neutral-200 rounded-full px-2.5 py-0.5 whitespace-nowrap">
        <Clock className="w-3 h-3 shrink-0 text-neutral-500" aria-hidden="true" />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center text-[12px] font-semibold bg-neutral-100 text-neutral-600 rounded-full px-2.5 py-0.5 whitespace-nowrap">
      {label}
    </span>
  );
}

function cancellationDetailCopy(b: MyBooking): string | null {
  if (b.status !== 'cancelled') return null;
  if (b.session?.status === 'cancelled' || b.cancelReason === 'session_cancelled') {
    return b.cancelReason && b.cancelReason !== 'session_cancelled'
      ? `Cancelada por el profesor: ${b.cancelReason}.`
      : 'Esta fecha fue cancelada por el profesor.';
  }
  if (b.cancelReason) return b.cancelReason;
  return 'Cancelaste esta reserva.';
}

export default function MisReservasClient({
  bookings,
  today,
  nowIso,
  showReceivedLink = false,
}: {
  bookings: MyBooking[];
  today: string;
  nowIso?: string;
  showReceivedLink?: boolean;
}) {
  const initialNowIso = nowIso ?? limaToDate(today, '20:00').toISOString();
  const [liveNowIso, setLiveNowIso] = useState<string>(initialNowIso);
  const [liveToday, setLiveToday] = useState<string>(today);
  const [prevServerClock, setPrevServerClock] = useState({ today, nowIso });
  if (prevServerClock.today !== today || prevServerClock.nowIso !== nowIso) {
    setPrevServerClock({ today, nowIso });
    setLiveNowIso(initialNowIso);
    setLiveToday(today);
  }

  useEffect(() => {
    const syncClock = () => {
      const now = new Date();
      setLiveNowIso(now.toISOString());
      setLiveToday(toLimaDateString(now));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    const interval = window.setInterval(syncClock, 60_000);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const effectiveNow = useMemo(() => new Date(liveNowIso), [liveNowIso]);

  const groups = useMemo(
    () => groupMyBookings(bookings, liveToday, effectiveNow),
    [bookings, liveToday, effectiveNow],
  );

  const [tab, setTab] = useState<Tab>(
    groups.upcoming.length === 0 && groups.history.length > 0 ? 'history' : 'upcoming',
  );
  const [upcomingFilter, setUpcomingFilter] = useState<UpcomingFilter>('all');
  const [selectedIdByTab, setSelectedIdByTab] = useState<Partial<Record<'upcoming' | 'history', string>>>({});
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const effectiveUpcomingFilter: UpcomingFilter =
    upcomingFilter === 'pending' && groups.pendingCount > 0 ? 'pending' : 'all';

  const visibleList = useMemo(() => {
    if (tab === 'calendar') return [];
    if (tab === 'upcoming' && effectiveUpcomingFilter === 'pending') {
      return groups.upcoming.filter(b => b.status === 'pending_confirmation');
    }
    return groups[tab];
  }, [effectiveUpcomingFilter, groups, tab]);

  const selected = useMemo(() => {
    if (tab === 'calendar') return null;
    return visibleList.find(b => b.id === selectedIdByTab[tab]) ?? visibleList[0] ?? null;
  }, [selectedIdByTab, tab, visibleList]);

  const handleCancel = (id: string) => {
    if (!window.confirm('¿Seguro que quieres cancelar? Tu cupo quedará libre para otra persona.')) return;
    setError(null);
    setPendingId(id);
    startTransition(async () => {
      try {
        const r = await cancelBooking(id);
        if (!r.ok) setError(r.error.message);
      } catch {
        setError('No pudimos cancelar tu reserva. Verifica tu sesión e inténtalo de nuevo.');
      } finally {
        setPendingId(null);
      }
    });
  };

  const handleSelectTab = (next: Tab) => {
    setTab(next);
    setMobileDetailOpen(false);
  };

  const handleSelectBooking = (id: string) => {
    if (tab === 'upcoming' || tab === 'history') {
      setSelectedIdByTab(prev => ({ ...prev, [tab]: id }));
    }
    setMobileDetailOpen(true);
  };

  const tabs: { id: Tab; label: string; count?: number; dot?: boolean; icon?: typeof CalendarDays }[] = [
    { id: 'upcoming', label: 'Próximas', count: groups.upcoming.length, dot: groups.pendingCount > 0 },
    { id: 'history', label: 'Historial', count: groups.history.length },
    { id: 'calendar', label: 'Calendario', icon: CalendarDays },
  ];

  const isHistoryTab = tab === 'history';

  return (
    <div className="p-6 lg:p-8 w-full max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-[28px] font-black text-neutral-900 tracking-tight">Mis reservas</h1>
          <p className="text-neutral-600 text-[15px] mt-1">
            Tus clases reservadas, su estado de confirmación y todo lo necesario para prepararte.
          </p>
        </div>
        {showReceivedLink && (
          <Link
            href="/dashboard/reservas"
            className="btn-outline btn-sm inline-flex items-center gap-1.5 shrink-0"
          >
            Reservas recibidas <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red mb-4">{error}</p>}

      {bookings.length === 0 ? (
        <div className="bg-white card-dash p-12 text-center">
          <CalendarCheck className="w-10 h-10 text-neutral-300 mx-auto mb-3" />
          <p className="font-bold text-[16px] text-neutral-900 mb-1">Aún no tienes reservas</p>
          <p className="text-sm text-neutral-600 mb-5">Busca una clase que te guste y presiona «Reservar».</p>
          <Link href="/clases" className="btn-primary btn-sm inline-flex">Explorar clases</Link>
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Secciones de mis reservas" className="inline-flex gap-1 mb-6 bg-neutral-100 rounded-xl p-1 overflow-x-auto max-w-full">
            {tabs.map(t => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  type="button"
                  onClick={() => handleSelectTab(t.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-[14px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    tab === t.id
                      ? 'bg-white text-neutral-900 shadow-sm'
                      : 'text-neutral-600 hover:text-neutral-900'
                  }`}
                >
                  {Icon && <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  <span>{t.label}</span>
                  {typeof t.count === 'number' && t.count > 0 && (
                    <span
                      className={`inline-flex items-center gap-1 text-xs font-semibold rounded-full px-2 py-0.5 ${
                        tab === t.id
                          ? 'bg-neutral-900 text-white'
                          : 'bg-neutral-200/80 text-neutral-600'
                      }`}
                    >
                      {t.dot && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            tab === t.id ? 'bg-amber-400' : 'bg-amber-500'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {tab === 'calendar' ? (
            <BookingsCalendar bookings={bookings} today={liveToday} />
          ) : visibleList.length === 0 ? (
            <div className="bg-white card-dash px-6 py-14 text-center">
              <p className="text-[15px] text-neutral-600">
                {tab === 'upcoming' ? (
                  <>
                    No tienes clases próximas.{' '}
                    <Link href="/clases" className="text-primary font-semibold hover:underline">
                      Busca tu siguiente clase
                    </Link>
                    .
                  </>
                ) : (
                  'Todavía no tienes reservas en tu historial.'
                )}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5 lg:gap-6 items-stretch">
              {/* Columna izquierda: lista maestra de reservas */}
              <div
                className={`${
                  mobileDetailOpen ? 'hidden lg:flex' : 'flex'
                } flex-col bg-white card-dash overflow-hidden min-w-0 lg:h-[calc(100dvh-230px)] lg:min-h-[540px] lg:max-h-[760px]`}
              >
                {tab === 'upcoming' && groups.pendingCount > 0 && (
                  <div className="px-4 py-3 border-b border-neutral-100 bg-neutral-50/70 shrink-0">
                    <UpcomingFilterBar
                      filter={effectiveUpcomingFilter}
                      pendingCount={groups.pendingCount}
                      onChange={setUpcomingFilter}
                    />
                  </div>
                )}

                <ul
                  aria-label="Lista de mis reservas"
                  className="p-2.5 space-y-1.5 flex-1 min-h-0 overflow-y-auto"
                >
                  {visibleList.map(b => {
                    const active = selected?.id === b.id;
                    const { date, start } = bookingDetails(b);
                    const away = date ? daysUntil(date, liveToday) : null;
                    const timing = !isHistoryTab && date
                      ? b.session
                        ? countdownLabel(away ?? 0)
                        : classTimingLabel(date, b.class.endDate, liveToday)
                      : null;
                    return (
                      <li key={b.id}>
                        <button
                          type="button"
                          aria-current={active ? 'true' : undefined}
                          onClick={() => handleSelectBooking(b.id)}
                          className={`w-full px-4 py-3.5 rounded-lg text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-primary-bg/50 ring-1 ring-inset ring-primary/25'
                              : 'hover:bg-neutral-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13.5px] font-bold text-neutral-900 first-letter:uppercase truncate">
                              {date ? formatShortDate(date) : 'Sin fecha'}{start ? ` · ${start}` : ''}
                            </span>
                            {timing && (
                              <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 whitespace-nowrap shrink-0 ${timingBadgeClass(away)}`}>
                                {timing}
                              </span>
                            )}
                          </div>
                          <p className="text-[13.5px] font-semibold text-neutral-800 truncate mt-1">
                            {b.class.title}
                          </p>
                          <div className="flex items-center justify-between gap-2 mt-1.5">
                            <span className="text-[12px] text-neutral-500 truncate">
                              {b.class.teacherName ? `con ${b.class.teacherName}` : b.class.modality}
                            </span>
                            <StatusBadge status={b.status} isPast={isHistoryTab} />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Columna derecha: detalle de la reserva seleccionada */}
              <div
                className={`${
                  mobileDetailOpen ? 'flex' : 'hidden lg:flex'
                } flex-col bg-white card-dash overflow-hidden min-w-0 lg:h-[calc(100dvh-230px)] lg:min-h-[540px] lg:max-h-[760px]`}
              >
                {selected && (
                  <BookingDetailPane
                    booking={selected}
                    isPast={isHistoryTab}
                    today={liveToday}
                    now={effectiveNow}
                    pendingId={pendingId}
                    onCancel={handleCancel}
                    onBackMobile={() => setMobileDetailOpen(false)}
                  />
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function UpcomingFilterBar({
  filter,
  pendingCount,
  onChange,
}: {
  filter: UpcomingFilter;
  pendingCount: number;
  onChange: (next: UpcomingFilter) => void;
}) {
  return (
    <div role="group" aria-label="Filtrar próximas reservas" className="flex items-center gap-2 flex-wrap">
      <button
        type="button"
        aria-pressed={filter === 'all'}
        onClick={() => onChange('all')}
        className={`h-8 px-3 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
          filter === 'all'
            ? 'bg-neutral-900 text-white'
            : 'bg-white border border-neutral-200 text-neutral-700 hover:bg-neutral-50'
        }`}
      >
        Todas
      </button>
      <button
        type="button"
        aria-pressed={filter === 'pending'}
        onClick={() => onChange('pending')}
        className={`h-8 px-3 rounded-lg text-[13px] font-semibold border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
          filter === 'pending'
            ? 'bg-amber-900 text-white border-amber-900'
            : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200/70'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            filter === 'pending' ? 'bg-amber-400' : 'bg-amber-500'
          }`}
          aria-hidden="true"
        />
        Por confirmar ({pendingCount})
      </button>
    </div>
  );
}

function BookingDetailPane({
  booking: b,
  isPast,
  today,
  now,
  pendingId,
  onCancel,
  onBackMobile,
}: {
  booking: MyBooking;
  isPast: boolean;
  today: string;
  now: Date;
  pendingId: string | null;
  onCancel: (id: string) => void;
  onBackMobile: () => void;
}) {
  const { date, start, end } = bookingDetails(b);
  const away = date ? daysUntil(date, today) : null;
  const timing = !isPast && date
    ? b.session
      ? countdownLabel(away ?? 0)
      : classTimingLabel(date, b.class.endDate, today)
    : null;
  const isPendingConfirmation = !isPast && b.status === 'pending_confirmation';
  const isOnline = b.class.modality === 'Online';
  const place = isOnline ? 'Clase online' : [b.class.venueName, b.class.address].filter(Boolean).join(', ');
  const policy = b.class.cancellationPolicy;
  const cancellable = !isPast && (isPendingConfirmation || (date ? canStillCancel(date, start, policy, now) : true));
  const deadline = date ? cancellationDeadline(date, start, policy) : null;
  const teacherMsg = buildStudentToTeacherMessage({
    teacherName: b.class.teacherName,
    classTitle: b.class.title,
    date,
    seats: b.seats,
  });
  const teacherChannels = resolveTeacherChannels({
    contactMode: b.class.contactMode,
    whatsapp: b.class.teacherWhatsapp,
    instagram: b.class.teacherInstagram,
    showWhatsapp: b.class.teacherShowWhatsapp,
    message: teacherMsg,
  });
  const hasTeacherContact = Boolean(teacherChannels.whatsappUrl || teacherChannels.instagramUrl);
  const event = date && start && end
    ? { title: b.class.title, date, startTime: start, endTime: end, location: place || undefined }
    : null;
  const detailHref = b.class.styleSlug && b.class.type && b.class.slug
    ? classUrl({ styleSlug: b.class.styleSlug, type: b.class.type as ClassType, slug: b.class.slug })
    : null;
  const formattedPrice = b.priceAmount > 0
    ? `${formatPriceShort('Pago único', b.priceAmount, b.currency)}${b.seats > 1 ? ' total' : ''}`
    : 'Gratis';
  const priceLabel = b.priceAmount > 0 && isPendingConfirmation
    ? `${formattedPrice} (coordinas el pago con el profesor)`
    : formattedPrice;
  const cancelNote = cancellationDetailCopy(b);

  return (
    <>
      <header className="px-6 py-5 bg-white border-b border-neutral-100 shrink-0">
        <button
          type="button"
          onClick={onBackMobile}
          className="lg:hidden inline-flex items-center gap-1.5 text-[13px] font-semibold text-neutral-600 hover:text-neutral-900 mb-3 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Volver a mis reservas
        </button>

        <div className="flex items-start gap-4">
          <div className="relative w-16 h-16 rounded-xl overflow-hidden bg-neutral-100 shrink-0">
            {b.class.coverImage && (
              <SmartImage src={b.class.coverImage} alt="" fill sizes="64px" className="object-cover" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {detailHref ? (
                <Link href={detailHref} className="font-extrabold text-[18px] text-neutral-900 leading-snug hover:text-primary transition-colors">
                  {b.class.title}
                </Link>
              ) : (
                <h2 className="font-extrabold text-[18px] text-neutral-900 leading-snug">{b.class.title}</h2>
              )}
              <StatusBadge status={b.status} isPast={isPast} />
              {timing && (
                <span className={`text-[12px] font-semibold rounded-full px-2.5 py-0.5 whitespace-nowrap ${timingBadgeClass(away)}`}>
                  {timing}
                </span>
              )}
            </div>
            {b.class.teacherName && (
              <p className="text-[13px] text-neutral-600 mt-0.5">con {b.class.teacherName}</p>
            )}
            <p className="text-[13px] text-neutral-500 mt-1">
              {b.seats} cupo{b.seats !== 1 ? 's' : ''} · {priceLabel}
            </p>
          </div>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-neutral-100">
        {isPendingConfirmation && (
          <div className="px-6 py-4 bg-amber-50/80 border-l-[3px] border-l-amber-400">
            <p className="text-[13px] font-semibold text-amber-950">
              Tu cupo está apartado. Escríbele al profesor para coordinar el pago y confirmar tu reserva.
            </p>
          </div>
        )}

        {isPast && b.status === 'confirmed' && (
          <div className="px-6 py-4 bg-neutral-50">
            <p className="text-[13px] text-neutral-600">
              Esta clase ya terminó. El profesor tiene 48 horas para registrar la asistencia; si no la marca, se cerrará automáticamente.
            </p>
          </div>
        )}

        {cancelNote && (
          <div className="px-6 py-4 bg-neutral-50">
            <p className="text-[13px] text-neutral-700">{cancelNote}</p>
          </div>
        )}

        {b.status === 'expired' && (
          <div className="px-6 py-4 bg-neutral-50">
            <p className="text-[13px] text-neutral-700">
              Esta solicitud no fue confirmada antes de la clase y se cerró automáticamente.
            </p>
          </div>
        )}

        {/* Cuándo y dónde */}
        <section className="px-6 py-4 space-y-2.5">
          <h3 className="text-[12px] font-bold uppercase tracking-wide text-neutral-500">Cuándo y dónde</h3>
          {date && (
            <p className="text-[14px] font-semibold text-neutral-900 first-letter:uppercase">
              {formatLongDate(date)}{start ? ` · ${start}${end ? `–${end}` : ''}` : ''}
            </p>
          )}
          {place && (
            <p className="text-[13px] text-neutral-600 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-neutral-400 shrink-0" aria-hidden="true" />
              <span>{place}</span>
            </p>
          )}
          {isOnline && !isPast && (
            <p className="text-[13px] text-neutral-600">
              Coordinas el enlace de acceso directamente con tu profesor antes de la clase.
            </p>
          )}
          {!isOnline && b.class.reference && (
            <p className="text-[13px] text-neutral-600">
              <b className="text-neutral-800">Referencia:</b> {b.class.reference}
            </p>
          )}
          {!isPast && ((!isOnline && b.class.mapsUrl) || event) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {!isOnline && b.class.mapsUrl && (
                <a href={b.class.mapsUrl} target="_blank" rel="noopener noreferrer" className="btn-outline btn-sm inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4" aria-hidden="true" /> Cómo llegar
                </a>
              )}
              {event && <AddToCalendar event={event} uid={b.id} />}
            </div>
          )}
        </section>

        {/* Contacto con el profesor (siempre visible en reservas activas) */}
        {!isPast && hasTeacherContact && (
          <section className="px-6 py-4 space-y-2.5">
            <h3 className="text-[12px] font-bold uppercase tracking-wide text-neutral-500">Contacto con el profesor</h3>
            <div className="flex flex-wrap items-center gap-2">
              {teacherChannels.whatsappUrl && (
                <a
                  href={teacherChannels.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-btn text-[13px] font-semibold bg-[#16a34a] text-white hover:opacity-90 transition-opacity"
                >
                  <WhatsAppIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  Escribir por WhatsApp
                </a>
              )}
              {teacherChannels.instagramUrl && (
                <a
                  href={teacherChannels.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-btn text-[13px] font-semibold bg-neutral-900 text-white hover:bg-neutral-800 transition-colors"
                >
                  <InstagramIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  {teacherChannels.instagramHandle ? `Instagram (${teacherChannels.instagramHandle})` : 'Escribir por Instagram'}
                </a>
              )}
            </div>
          </section>
        )}

        {/* Cómo prepararte y mensaje */}
        {!isPast && (b.note || b.class.footwear.length > 0 || b.class.clothing || b.class.toBring.length > 0 || b.class.requirements.length > 0) && (
          <section className="px-6 py-4 space-y-3">
            <h3 className="text-[12px] font-bold uppercase tracking-wide text-neutral-500">Cómo prepararte</h3>
            <ClassTips
              footwear={b.class.footwear}
              clothing={b.class.clothing}
              toBring={b.class.toBring}
              requirements={b.class.requirements}
              teacherName={b.class.teacherName}
            />
            {b.note && (
              <p className="text-[13px] text-neutral-600">
                <b className="text-neutral-800">Tu mensaje:</b> {b.note}
              </p>
            )}
          </section>
        )}

        {/* Pie de acciones */}
        <footer className="px-6 py-4">
          {!isPast ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-neutral-600 max-w-md">
                {isPendingConfirmation
                  ? 'Puedes cancelar esta solicitud gratis en cualquier momento mientras esté pendiente de confirmación.'
                  : cancellable
                    ? deadline
                      ? `Puedes cancelar sin problema hasta el ${formatDeadlineLima(deadline)} (hora Lima).`
                      : 'Puedes cancelar esta reserva desde aquí si cambias de planes.'
                    : 'El plazo para cancelar ya pasó. Si no puedes ir, avísale a tu profesor para que pueda ofrecer tu cupo.'}
              </p>
              {cancellable && (
                <button
                  type="button"
                  onClick={() => onCancel(b.id)}
                  disabled={pendingId === b.id}
                  className="h-8 px-3 rounded-btn text-[13px] font-semibold bg-white border border-neutral-200 text-neutral-700 hover:border-red-300 hover:bg-red-50/60 hover:text-red-700 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {pendingId === b.id
                    ? 'Cancelando…'
                    : isPendingConfirmation ? 'Cancelar solicitud' : 'Cancelar reserva'}
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[12.5px] text-neutral-500">
                ¿Quieres tomar esta clase en una próxima fecha?
              </p>
              {detailHref && (
                <Link
                  href={detailHref}
                  className="btn-outline btn-sm inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Volver a reservar
                </Link>
              )}
            </div>
          )}
        </footer>
      </div>
    </>
  );
}
