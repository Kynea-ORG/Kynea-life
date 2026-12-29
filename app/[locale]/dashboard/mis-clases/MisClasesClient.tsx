'use client';
import { useState, useEffect, useTransition } from 'react';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import SmartImage from '@/components/SmartImage';
import { Link, useRouter } from '@/i18n/navigation';
import { PlusCircle, Edit2, Copy, Eye, EyeOff, ExternalLink, Trash2, MoreHorizontal, Clock, BookOpen, Loader2, CalendarCheck } from 'lucide-react';
import { getStatusColor } from '@/lib/utils';
import {
  formatLocalizedPrice,
  formatLocalizedTimeSlots,
  translateClassType,
  translateLevel,
  translateStyleName,
} from '@/lib/i18n/catalog';
import { updateClass, deleteClass as deleteClassAction, duplicateClass as duplicateClassAction, cancelAutoPublish } from '@/lib/classes/actions';
import { creationToast } from '@/lib/classes/seriesLabels';
import { limaToday } from '@/lib/classes/series';
import SeriesBadges from './SeriesBadges';
import { useDelayedUnmount } from '@/lib/hooks/useDelayedUnmount';
import { parsePublishError, profileFixHref } from '@/lib/classes/validation';
import { classUrl } from '@/lib/classes/helpers';
import type { ClassStatus, DanceClass } from '@/lib/types';

const STATUS_TAB_KEYS: (ClassStatus | 'all')[] = ['all', 'published', 'draft', 'finished', 'archived'];

const DESKTOP_GRID_COLUMNS = '2.2fr 0.9fr 1fr 1.3fr 0.8fr 0.9fr 1.6fr';
const SUPERUSER_DESKTOP_GRID_COLUMNS = '2.1fr 0.85fr 0.95fr 1.2fr 0.75fr 0.75fr 0.75fr 0.85fr 1.55fr';

interface MisClasesClientProps {
  initialClasses: DanceClass[];
  academiaPending?: boolean;
  isSuperuser?: boolean;
  upcomingBookingsByClassId?: Record<string, number>;
}

export default function MisClasesClient({ initialClasses, academiaPending = false, isSuperuser = false, upcomingBookingsByClassId = {} }: MisClasesClientProps) {
  const t = useTranslations('dashboard.misClases');
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const router = useRouter();
  const searchParams = useSearchParams();
  const formatViewsText = (views: number) => t('viewsCount', { count: views });
  const formatBookingsText = (bookings: number) => t('bookingsCount', { count: bookings });
  const [isPending, startTransition] = useTransition();
  const [mutatingId, setMutatingId] = useState<string | null>(null);
  const [mutatingAction, setMutatingAction] = useState<'publish' | 'hide' | 'duplicate' | null>(null);
  const [classes, setClasses] = useState<DanceClass[]>(initialClasses);
  const [prevInitialClasses, setPrevInitialClasses] = useState(initialClasses);
  if (initialClasses !== prevInitialClasses) {
    setPrevInitialClasses(initialClasses);
    setClasses(initialClasses);
  }
  const [activeTab, setActiveTab] = useState<ClassStatus | 'all'>('all');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  // Error por fila para que un fallo de Eliminar/Ocultar quede visible junto a
  // la clase (el toast desaparece a los 3s y el usuario lo reportó como silencio).
  const [rowErrors, setRowErrors] = useState<Record<string, { message: string; canArchive?: boolean }>>({});
  const setRowError = (id: string, message: string, canArchive = false) => {
    setRowErrors(prev => ({ ...prev, [id]: { message, canArchive } }));
  };
  const clearRowError = (id: string) => {
    setRowErrors(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };
  // Publish/series signals survive the server redirect via ?published=1 / ?series=N
  // (set by createClass/updateClassFromForm) — read once via a lazy initializer so
  // the initial toast doesn't require a setState-in-effect.
  const [initialToast] = useState(() =>
    creationToast(searchParams.get('published') === '1', Number(searchParams.get('series')) || 0, locale)
  );
  const [toastDuration, setToastDuration] = useState(initialToast?.durationMs ?? 3000);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'info' | 'error'; href?: string; actionLabel?: string } | null>(() =>
    initialToast ? { msg: initialToast.msg, type: 'success' } : null
  );
  const [toastOpen, setToastOpen] = useState(() => initialToast !== null);
  const shouldRenderToast = useDelayedUnmount(toastOpen, 200);
  const today = limaToday();

  useEffect(() => {
    if (!toastOpen) return;
    const timer = setTimeout(() => setToastOpen(false), toastDuration);
    return () => clearTimeout(timer);
  }, [toastOpen, toastDuration]);

  // Clear the ?published / ?series params so a refresh doesn't re-show the toast.
  useEffect(() => {
    if (searchParams.get('published') === '1' || searchParams.get('series')) {
      router.replace('/dashboard/mis-clases');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showToast = (msg: string, type: 'success' | 'info' | 'error' = 'success', href?: string, actionLabel?: string) => {
    setToast({ msg, type, href, actionLabel });
    setToastDuration(3000);
    setToastOpen(true);
  };

  const publishClass = (id: string) => {
    if (academiaPending) {
      showToast(t('toasts.academiaPending'), 'info');
      return;
    }
    const previousStatus = classes.find(c => c.id === id)?.status ?? 'draft';
    setMutatingId(id);
    setMutatingAction('publish');
    startTransition(async () => {
      try {
        const res = await updateClass(id, { status: 'published' });
        if (res && !res.ok) {
          setClasses(prev => prev.map(c => c.id === id ? { ...c, status: previousStatus } : c));
          const payload = res.error;
          if (payload?.code === 'MISSING_CONTACT_CHANNEL') {
            showToast(payload.message, 'error', profileFixHref(payload.missing ?? []), t('toasts.completeProfile'));
          } else if (payload?.code === 'WHATSAPP_HIDDEN') {
            showToast(payload.message, 'error', '/dashboard/configuracion', t('toasts.openSettings'));
          } else if (payload?.code === 'VALIDATION') {
            showToast(payload.message, 'error', `/dashboard/crear-clase?edit=${id}`, t('toasts.completeClass'));
          } else if (payload?.code === 'ACADEMIA_NOT_APPROVED') {
            showToast(payload.message, 'error');
          } else {
            showToast(payload?.message || t('toasts.publishError'), 'error');
          }
          return;
        }
        setClasses(prev => prev.map(c => c.id === id ? { ...c, status: 'published' as const } : c));
        showToast(t('toasts.published'), 'success');
      } catch (err) {
        setClasses(prev => prev.map(c => c.id === id ? { ...c, status: previousStatus } : c));
        const payload = parsePublishError(err);
        if (payload?.code === 'MISSING_CONTACT_CHANNEL') {
          showToast(payload.message, 'error', profileFixHref(payload.missing ?? []), t('toasts.completeProfile'));
        } else if (payload?.code === 'WHATSAPP_HIDDEN') {
          showToast(payload.message, 'error', '/dashboard/configuracion', t('toasts.openSettings'));
        } else if (payload?.code === 'VALIDATION') {
          showToast(payload.message, 'error', `/dashboard/crear-clase?edit=${id}`, t('toasts.completeClass'));
        } else if (payload?.code === 'ACADEMIA_NOT_APPROVED') {
          showToast(payload.message, 'error');
        } else {
          showToast(t('toasts.publishError'), 'error');
        }
      } finally {
        setMutatingId(null);
        setMutatingAction(null);
      }
    });
  };

  const hideClass = (id: string) => {
    clearRowError(id);
    setMutatingId(id);
    setMutatingAction('hide');
    startTransition(async () => {
      try {
        const res = await updateClass(id, { status: 'archived' });
        if (res && !res.ok) {
          const message = res.error?.message || t('toasts.hideError');
          setRowError(id, message);
          showToast(message, 'error');
          return;
        }
        setClasses(prev => prev.map(c => c.id === id ? { ...c, status: 'archived' as const } : c));
        showToast(t('toasts.hidden'), 'info');
      } catch {
        setRowError(id, t('toasts.hideError'));
        showToast(t('toasts.hideError'), 'error');
      } finally {
        setMutatingId(null);
        setMutatingAction(null);
      }
    });
  };

  const handleDelete = (id: string) => {
    setConfirmDelete(null);
    setOpenMenu(null);
    setRemovingId(id);
    clearRowError(id);
    startTransition(async () => {
      try {
        const result = await deleteClassAction(id);
        if (!result.ok) {
          setRemovingId(null);
          // La fila se queda donde está: nada de éxito falso ni de cerrar como si hubiera borrado.
          setRowError(id, result.message, result.code === 'HAS_BOOKINGS_HISTORY');
          showToast(result.message, 'error');
          return;
        }
        setClasses(prev => prev.filter(c => c.id !== id));
        setRemovingId(null);
        showToast(t('toasts.deleted'), 'info');
      } catch {
        setRemovingId(null);
        setRowError(id, t('toasts.deleteError'));
        showToast(t('toasts.deleteError'), 'error');
        router.refresh();
      }
    });
  };

  const handleCancelAutoPublish = (id: string) => {
    startTransition(async () => {
      try {
        await cancelAutoPublish(id);
        setClasses(prev => prev.map(c => (c.id === id ? { ...c, autoPublishAt: undefined } : c)));
        showToast(t('toasts.autoPublishCanceled'), 'success');
      } catch {
        showToast(t('toasts.autoPublishCancelError'), 'error');
      }
    });
  };

  const handleDuplicate = (id: string) => {
    showToast(t('toasts.duplicating'), 'info');
    setMutatingId(id);
    setMutatingAction('duplicate');
    startTransition(async () => {
      try {
        const res = await duplicateClassAction(id);
        if (!res.ok) {
          showToast(res.error.message || t('toasts.duplicateError'), 'error');
          return;
        }
        router.refresh();
        showToast(t('toasts.duplicated'), 'success');
      } catch {
        showToast(t('toasts.duplicateError'), 'error');
      } finally {
        setMutatingId(null);
        setMutatingAction(null);
      }
    });
  };

  const filtered = activeTab === 'all' ? classes : classes.filter(c => c.status === activeTab);

  return (
    <div className="p-6 lg:p-8">
      {shouldRenderToast && toast && (
        <div className={`fixed top-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold transition-[opacity,transform] duration-200 ease-out starting:opacity-0 starting:scale-95 ${
          toastOpen ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
        } ${
          toast.type === 'error' ? 'bg-red text-white' : 'bg-neutral-900 text-white'
        }`}>
          <span>{toast.msg}</span>
          {toast.href && (
            <Link href={toast.href} className="underline font-bold shrink-0">
              {toast.actionLabel ?? t('toasts.viewFallback')}
            </Link>
          )}
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
          <p className="text-neutral-600 text-sm mt-1">{t('totalClasses', { count: classes.length })}</p>
        </div>
        <Link href="/dashboard/crear-clase" className="btn-primary btn-sm flex items-center gap-2">
          <PlusCircle className="w-4 h-4" /> {t('newClass')}
        </Link>
      </div>

      {academiaPending && (
        <div className="bg-amber-bg border border-amber rounded-xl p-4 mb-6 flex items-start gap-3">
          <Clock className="w-5 h-5 text-amber-text shrink-0" />
          <div>
            <p className="text-xs font-bold text-amber-text mb-0.5">{t('academiaPendingTitle')}</p>
            <p className="text-xs text-amber-text leading-relaxed">
              {t('academiaPendingBody')}
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-neutral-100 rounded-xl p-1 overflow-x-auto">
        {STATUS_TAB_KEYS.map(tabKey => {
          const count = tabKey === 'all' ? classes.length : classes.filter(c => c.status === tabKey).length;
          return (
            <button key={tabKey} onClick={() => setActiveTab(tabKey)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
                activeTab === tabKey ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-600 hover:text-neutral-700'
              }`}>
              {t(`tabs.${tabKey}`)}
              {count > 0 && (
                <span className={`text-xs px-1.5 py-0.5 rounded-full ${activeTab === tabKey ? 'bg-neutral-900 text-white' : 'bg-neutral-200 text-neutral-600'}`}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-20">
          <BookOpen className="w-10 h-10 mx-auto mb-4 text-neutral-300" />
          <h3 className="text-lg font-bold text-neutral-900 mb-2">{t('empty.title')}</h3>
          <p className="text-neutral-600 text-sm mb-6">{t('empty.allSubtitle')}</p>
          <Link href="/dashboard/crear-clase" className="btn-outline text-sm">{t('createClass')}</Link>
        </div>
      )}

      {/* Desktop table (CSS Grid — not a literal <table>, so each row can carry its own border/hover treatment) */}
      {filtered.length > 0 && (
        <div role="table" aria-label={t('tableAria')} className="hidden md:block bg-white card-dash overflow-hidden">
          <div
            role="row"
            className="grid gap-4 px-6 py-4 border-b border-neutral-100 text-xs font-semibold text-neutral-600 uppercase tracking-wide"
            style={{ gridTemplateColumns: isSuperuser ? SUPERUSER_DESKTOP_GRID_COLUMNS : DESKTOP_GRID_COLUMNS }}
          >
            <span role="columnheader">{t('columns.class')}</span>
            <span role="columnheader">{t('columns.type')}</span>
            <span role="columnheader">{t('columns.status')}</span>
            <span role="columnheader">{t('columns.schedule')}</span>
            <span role="columnheader">{t('columns.spots')}</span>
            {isSuperuser && <span role="columnheader">{t('columns.views')}</span>}
            {isSuperuser && <span role="columnheader">{t('columns.bookings')}</span>}
            <span role="columnheader">{t('columns.price')}</span>
            <span role="columnheader">{t('columns.actions')}</span>
          </div>
          <div role="rowgroup" className="divide-y divide-neutral-50">
            {filtered.map(cls => (
              <div
                key={cls.id}
                role="row"
                className={`grid gap-4 items-center px-6 py-4 hover:bg-neutral-50 ${removingId === cls.id ? 'opacity-0 scale-[0.98] transition-[opacity,transform] duration-150' : 'transition-[opacity,transform] duration-150'}`}
                style={{ gridTemplateColumns: isSuperuser ? SUPERUSER_DESKTOP_GRID_COLUMNS : DESKTOP_GRID_COLUMNS }}
              >
                <div role="cell" className="flex items-center gap-3 min-w-0">
                  {cls.coverImage ? (
                    <div className="relative w-12 h-10 rounded-lg overflow-hidden shrink-0">
                      <SmartImage src={cls.coverImage} alt={cls.title} fill sizes="48px" className="object-cover" style={{ objectPosition: cls.coverImagePosition || '50% 50%', transform: `scale(${cls.coverImageZoom || 1})` }} />
                    </div>
                  ) : (
                    <div className="w-12 h-10 rounded-lg bg-neutral-100 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-neutral-900 text-sm truncate">{cls.title}</p>
                    <p className="text-xs text-neutral-600 truncate">
                      {translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale)} · {translateLevel(messages, cls.level)}
                    </p>
                    {isSuperuser && (
                      <p className="text-[11px] font-semibold mt-0.5 truncate">
                        {cls.externalOrganizer ? (
                          <span className="text-primary">{t('externalOrganizer', { name: cls.externalOrganizer.name })}</span>
                        ) : (
                          <span className="text-neutral-700">{t('assignedTo', { name: cls.teacher.name })}</span>
                        )}
                      </p>
                    )}
                    <SeriesBadges cls={cls} today={today} />
                  </div>
                </div>
                <div role="cell">
                  <span className="text-xs text-neutral-600 bg-neutral-100 px-2 py-1 rounded-full">
                    {translateClassType(messages, cls.type)}
                  </span>
                </div>
                <div role="cell">
                  <span className={`text-xs font-semibold px-2 py-1 rounded-full ${getStatusColor(cls.status)}`}>
                    {t(`status.${cls.status}`)}
                  </span>
                </div>
                <div role="cell" className="text-xs text-neutral-600 min-w-0">
                  <span className="truncate block">{formatLocalizedTimeSlots(cls.timeSlots, messages).split(' | ')[0]}</span>
                </div>
                <div role="cell" className="text-xs text-neutral-600">
                  {cls.availableSpots ?? '—'}/{cls.maxSpots ?? '—'}
                </div>
                {isSuperuser && (
                  <div
                    role="cell"
                    className="text-xs text-neutral-600 flex items-center gap-1 whitespace-nowrap tabular-nums"
                    title={formatViewsText(cls.metrics.views)}
                    aria-label={formatViewsText(cls.metrics.views)}
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{cls.metrics.views}</span>
                  </div>
                )}
                {isSuperuser && (
                  <div
                    role="cell"
                    className="text-xs text-neutral-600 flex items-center gap-1 whitespace-nowrap tabular-nums"
                    title={formatBookingsText(upcomingBookingsByClassId[cls.id] ?? 0)}
                    aria-label={formatBookingsText(upcomingBookingsByClassId[cls.id] ?? 0)}
                  >
                    <CalendarCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{upcomingBookingsByClassId[cls.id] ?? 0}</span>
                  </div>
                )}
                <div role="cell" className="text-xs font-semibold text-neutral-900">
                  {formatLocalizedPrice(cls.priceType, cls.price, cls.currency, messages)}
                </div>
                <div role="cell">
                  {confirmDelete === cls.id ? (
                    <div className="flex items-center gap-2 animate-fade-in">
                      <span className="text-xs text-neutral-600 whitespace-nowrap">{t('deleteConfirm')}</span>
                      <button onClick={() => handleDelete(cls.id)} className="text-xs font-semibold text-red hover:text-red-text whitespace-nowrap">
                        {t('yesDelete')}
                      </button>
                      <button onClick={() => setConfirmDelete(null)} className="text-xs font-semibold text-neutral-600 hover:text-neutral-700 whitespace-nowrap">
                        {t('cancel')}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 animate-fade-in">
                      {cls.status === 'draft' && (
                        academiaPending ? (
                          <button
                            type="button"
                            onClick={() => showToast(t('toasts.academiaPendingShort'), 'info')}
                            className="text-xs px-2.5 py-1.5 rounded-btn border border-amber bg-amber-bg text-amber-text font-semibold hover:bg-amber/15 transition-colors flex items-center gap-1"
                            title={t('actions.academiaPendingTitle')}
                          >
                            {t('actions.publish')} <span className="text-[10px] bg-amber-bg/80 text-amber-text font-bold px-1 py-0.2 rounded">{t('actions.inReview')}</span>
                          </button>
                        ) : (
                          <button
                            onClick={() => publishClass(cls.id)}
                            disabled={isPending}
                            className={`btn-dark btn-xs flex items-center gap-1.5 ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
                          >
                            {mutatingId === cls.id && mutatingAction === 'publish' && (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            )}
                            {mutatingId === cls.id && mutatingAction === 'publish' ? t('actions.publishing') : t('actions.publish')}
                          </button>
                        )
                      )}
                      {cls.status === 'published' && (
                        <button
                          onClick={() => hideClass(cls.id)}
                          disabled={isPending}
                          className={`btn-outline btn-xs flex items-center gap-1.5 ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
                        >
                          {mutatingId === cls.id && mutatingAction === 'hide' && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          {mutatingId === cls.id && mutatingAction === 'hide' ? t('actions.hiding') : t('actions.hide')}
                        </button>
                      )}
                      {cls.status === 'archived' && (
                        <button
                          onClick={() => publishClass(cls.id)}
                          disabled={isPending}
                          className={`btn-dark btn-xs flex items-center gap-1.5 ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
                        >
                          {mutatingId === cls.id && mutatingAction === 'publish' && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          {mutatingId === cls.id && mutatingAction === 'publish' ? t('actions.activating') : t('actions.activate')}
                        </button>
                      )}
                      <Link href={`/dashboard/crear-clase?edit=${cls.id}`} title={t('actions.edit')}
                        className="p-1.5 hover:bg-neutral-100 rounded-lg text-neutral-400 hover:text-neutral-700 transition-colors active:scale-90">
                        <Edit2 className="w-4 h-4" />
                      </Link>
                      {cls.status === 'draft' && cls.autoPublishAt && (
                        <button type="button" title={t('actions.dontAutoPublish')} onClick={() => handleCancelAutoPublish(cls.id)} disabled={isPending}
                          className="text-[11px] font-semibold text-neutral-500 hover:text-neutral-800 underline-offset-2 hover:underline disabled:opacity-50 whitespace-nowrap">
                          {t('actions.dontAutoPublish')}
                        </button>
                      )}
                      <button
                        title={t('actions.duplicate')}
                        onClick={() => handleDuplicate(cls.id)}
                        disabled={isPending}
                        className={`p-1.5 hover:bg-blue-50 rounded-lg text-neutral-400 hover:text-blue-600 transition-colors active:scale-90 disabled:opacity-50 ${isPending ? 'cursor-wait' : ''}`}
                      >
                        {mutatingId === cls.id && mutatingAction === 'duplicate' ? (
                          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      {cls.status === 'published' && (
                        <Link href={classUrl(cls)} title={t('actions.viewListing')} target="_blank"
                          className="p-1.5 hover:bg-green-bg rounded-lg text-neutral-400 hover:text-green transition-colors active:scale-90">
                          <ExternalLink className="w-4 h-4" />
                        </Link>
                      )}
                      <button title={t('actions.delete')} onClick={() => setConfirmDelete(cls.id)}
                        className="p-1.5 hover:bg-red-bg rounded-lg text-neutral-400 hover:text-red transition-colors active:scale-90">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                  {rowErrors[cls.id] && (
                    <div role="alert" className="mt-2 rounded-lg bg-red-bg px-2.5 py-2 text-[11px] leading-snug text-red-text">
                      <p>{rowErrors[cls.id].message}</p>
                      {rowErrors[cls.id].canArchive && cls.status !== 'archived' && (
                        <button
                          type="button"
                          onClick={() => hideClass(cls.id)}
                          disabled={isPending}
                          className="mt-1 font-bold underline underline-offset-2 disabled:opacity-50"
                        >
                          {t('actions.archive')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {filtered.map(cls => (
          <div key={cls.id} className={`bg-white card-dash p-4 ${removingId === cls.id ? 'opacity-0 scale-[0.98] transition-[opacity,transform] duration-150' : 'transition-[opacity,transform] duration-150'}`}>
            <div className="flex items-start gap-3">
              {cls.coverImage ? (
                <div className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0">
                  <SmartImage src={cls.coverImage} alt={cls.title} fill sizes="64px" className="object-cover" style={{ objectPosition: cls.coverImagePosition || '50% 50%', transform: `scale(${cls.coverImageZoom || 1})` }} />
                </div>
              ) : (
                <div className="w-16 h-16 rounded-xl bg-neutral-100 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-neutral-900 text-sm">{cls.title}</p>
                    <p className="text-xs text-neutral-600">
                      {translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale)} · {translateLevel(messages, cls.level)}
                    </p>
                    {isSuperuser && (
                      <p className="text-[11px] font-semibold mt-0.5">
                        {cls.externalOrganizer ? (
                          <span className="text-primary">{t('externalOrganizer', { name: cls.externalOrganizer.name })}</span>
                        ) : (
                          <span className="text-neutral-700">{t('assignedTo', { name: cls.teacher.name })}</span>
                        )}
                      </p>
                    )}
                    <SeriesBadges cls={cls} today={today} />
                  </div>
                  <button onClick={() => setOpenMenu(openMenu === cls.id ? null : cls.id)} className="p-1 text-neutral-400">
                    <MoreHorizontal className="w-5 h-5" />
                  </button>
                </div>
                <div className="flex items-center flex-wrap gap-2 mt-2">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${getStatusColor(cls.status)}`}>
                    {t(`status.${cls.status}`)}
                  </span>
                  <span className="text-xs text-neutral-900 font-semibold">{formatLocalizedPrice(cls.priceType, cls.price, cls.currency, messages)}</span>
                  {isSuperuser && (
                    <span className="text-xs text-neutral-600 flex items-center gap-1 tabular-nums">
                      <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
                      {formatViewsText(cls.metrics.views)}
                    </span>
                  )}
                  {isSuperuser && (
                    <span className="text-xs text-neutral-600 flex items-center gap-1 tabular-nums">
                      <CalendarCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                      {formatBookingsText(upcomingBookingsByClassId[cls.id] ?? 0)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-600 mt-1">{formatLocalizedTimeSlots(cls.timeSlots, messages).split(' | ')[0]}</p>
              </div>
            </div>

            {openMenu === cls.id && (
              <div className="mt-3 pt-3 border-t border-neutral-100 space-y-2 animate-fade-in">
                <div className="flex gap-2">
                  {cls.status === 'draft' && (
                    academiaPending ? (
                      <button
                        type="button"
                        onClick={() => {
                          showToast(t('toasts.academiaPendingShort'), 'info');
                          setOpenMenu(null);
                        }}
                        className="text-xs font-bold text-amber-text flex items-center gap-1 border border-amber bg-amber-bg px-3 py-1.5 rounded-btn hover:bg-amber/15 transition-colors"
                      >
                        <Eye className="w-3 h-3" /> {t('actions.publishInReview')}
                      </button>
                    ) : (
                      <button
                        onClick={() => { publishClass(cls.id); }}
                        disabled={isPending}
                        className={`btn-dark btn-xs flex items-center gap-1.5 ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
                      >
                        {mutatingId === cls.id && mutatingAction === 'publish' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Eye className="w-3 h-3" />
                        )}
                        {mutatingId === cls.id && mutatingAction === 'publish' ? t('actions.publishing') : t('actions.publish')}
                      </button>
                    )
                  )}
                  {cls.status === 'published' && (
                    <button
                      onClick={() => { hideClass(cls.id); }}
                      disabled={isPending}
                      className={`btn-outline btn-xs flex items-center gap-1.5 ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
                    >
                      {mutatingId === cls.id && mutatingAction === 'hide' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <EyeOff className="w-3 h-3" />
                      )}
                      {mutatingId === cls.id && mutatingAction === 'hide' ? t('actions.hiding') : t('actions.hide')}
                    </button>
                  )}
                  {cls.status === 'archived' && (
                    <button
                      onClick={() => { publishClass(cls.id); }}
                      disabled={isPending}
                      className={`btn-dark btn-xs flex items-center gap-1.5 ${isPending ? 'cursor-wait disabled:opacity-75' : ''}`}
                    >
                      {mutatingId === cls.id && mutatingAction === 'publish' ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Eye className="w-3 h-3" />
                      )}
                      {mutatingId === cls.id && mutatingAction === 'publish' ? t('actions.activating') : t('actions.activate')}
                    </button>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <Link href={`/dashboard/crear-clase?edit=${cls.id}`}
                    className="text-xs font-medium text-neutral-900 flex items-center gap-1 bg-neutral-100 px-3 py-1.5 rounded-lg">
                    <Edit2 className="w-3 h-3" /> {t('actions.edit')}
                  </Link>
                  {cls.status === 'draft' && cls.autoPublishAt && (
                    <button type="button" onClick={() => { handleCancelAutoPublish(cls.id); setOpenMenu(null); }} disabled={isPending}
                      className="text-xs font-medium text-neutral-600 flex items-center gap-1 bg-neutral-100 px-3 py-1.5 rounded-lg disabled:opacity-50">
                      {t('actions.dontAutoPublish')}
                    </button>
                  )}
                  <button
                    onClick={() => { handleDuplicate(cls.id); }}
                    disabled={isPending}
                    className={`text-xs font-medium text-blue-600 flex items-center gap-1 bg-blue-50 px-3 py-1.5 rounded-lg disabled:opacity-50 ${isPending ? 'cursor-wait' : ''}`}
                  >
                    {mutatingId === cls.id && mutatingAction === 'duplicate' ? (
                      <Loader2 className="w-3 h-3 animate-spin text-blue-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {mutatingId === cls.id && mutatingAction === 'duplicate' ? t('actions.duplicating') : t('actions.duplicate')}
                  </button>
                  {cls.status === 'published' && (
                    <Link href={classUrl(cls)} target="_blank"
                      className="text-xs font-medium text-green-text flex items-center gap-1 bg-green-bg px-3 py-1.5 rounded-lg">
                      <ExternalLink className="w-3 h-3" /> {t('actions.viewShort')}
                    </Link>
                  )}
                  {confirmDelete === cls.id ? (
                    <div className="flex items-center gap-2 w-full mt-1 animate-fade-in">
                      <span className="text-xs text-neutral-600">{t('actions.deleteThisClass')}</span>
                      <button onClick={() => handleDelete(cls.id)} className="text-xs font-semibold text-red">{t('actions.yes')}</button>
                      <button onClick={() => setConfirmDelete(null)} className="text-xs font-semibold text-neutral-600">{t('actions.no')}</button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDelete(cls.id)}
                      className="text-xs font-medium text-red flex items-center gap-1 bg-red-bg px-3 py-1.5 rounded-lg animate-fade-in">
                      <Trash2 className="w-3 h-3" /> {t('actions.delete')}
                    </button>
                  )}
                </div>
              </div>
            )}
            {rowErrors[cls.id] && (
              <div role="alert" className="mt-3 rounded-lg bg-red-bg px-3 py-2 text-xs leading-snug text-red-text">
                <p>{rowErrors[cls.id].message}</p>
                {rowErrors[cls.id].canArchive && cls.status !== 'archived' && (
                  <button
                    type="button"
                    onClick={() => hideClass(cls.id)}
                    disabled={isPending}
                    className="mt-1 font-bold underline underline-offset-2 disabled:opacity-50"
                  >
                    {t('actions.archive')}
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
