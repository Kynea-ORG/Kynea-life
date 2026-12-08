'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, Check, X } from 'lucide-react';
import type { AcademiaRequestRow } from '@/lib/admin/queries';
import { approveAcademiaRequest } from '@/lib/admin/actions';
import { BOOKING_TIME_ZONE, formatDate as formatLocalizedDate } from '@/lib/i18n/format';
import ErrorBanner from '@/components/ErrorBanner';

function formatDate(iso: string, locale: string): string {
  return formatLocalizedDate(iso, locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: BOOKING_TIME_ZONE,
  });
}

export default function SolicitudesAcademiaClient({ requests: initialRequests }: { requests: AcademiaRequestRow[] }) {
  const locale = useLocale();
  const t = useTranslations('dashboard.admin.academias');
  const [requests, setRequests] = useState(initialRequests);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function handleDecision(id: string, approve: boolean) {
    setProcessingId(id);
    setError('');
    try {
      await approveAcademiaRequest(id, approve);
      setRequests(r => r.filter(req => req.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errorProcess'));
    } finally {
      setProcessingId(null);
    }
  }

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        <p className="text-neutral-600 text-sm mt-1">{t('pendingCount', { count: requests.length })}</p>
      </div>

      {error && <ErrorBanner className="mb-4">{error}</ErrorBanner>}

      {requests.length === 0 ? (
        <div className="text-center py-20">
          <h3 className="text-lg font-bold text-neutral-900 mb-2">{t('emptyTitle')}</h3>
          <p className="text-neutral-600 text-sm">{t('emptySubtitle')}</p>
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div role="table" aria-label={t('tableAria')} className="hidden md:block bg-white rounded-xl shadow-sm border border-neutral-900 overflow-hidden">
            <div
              role="row"
              className="grid gap-4 px-6 py-4 border-b border-neutral-100 text-xs font-semibold text-neutral-600 uppercase tracking-wide"
              style={{ gridTemplateColumns: '1.6fr 1.3fr 1fr 1.2fr 1.6fr' }}
            >
              <span role="columnheader">{t('columns.name')}</span>
              <span role="columnheader">{t('columns.type')}</span>
              <span role="columnheader">{t('columns.ruc')}</span>
              <span role="columnheader">{t('columns.requested')}</span>
              <span role="columnheader">{t('columns.actions')}</span>
            </div>
            <div role="rowgroup" className="divide-y divide-neutral-50">
              {requests.map(req => {
                const processing = processingId === req.id;
                return (
                  <div key={req.id} role="row" className="grid gap-4 items-center px-6 py-4" style={{ gridTemplateColumns: '1.6fr 1.3fr 1fr 1.2fr 1.6fr' }}>
                    <div role="cell" className="min-w-0">
                      <p className="font-semibold text-neutral-900 text-sm truncate">{req.profileName || t('noName')}</p>
                      <p className="text-[11px] text-neutral-400">{t('currentlyRole', { role: req.profileRole ?? '' })}</p>
                    </div>
                    <div role="cell">
                      <span className="text-xs text-neutral-600 bg-neutral-100 px-2 py-1 rounded-full">{t(`kind.${req.kind}`)}</span>
                    </div>
                    <div role="cell" className="text-xs text-neutral-600">{req.ruc || '—'}</div>
                    <div role="cell" className="text-xs text-neutral-600">{formatDate(req.createdAt, locale)}</div>
                    <div role="cell" className="flex items-center gap-2">
                      <button
                        onClick={() => handleDecision(req.id, true)}
                        disabled={processing}
                        className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-btn transition-colors disabled:opacity-50"
                      >
                        {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        {t('approve')}
                      </button>
                      <button
                        onClick={() => handleDecision(req.id, false)}
                        disabled={processing}
                        className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 border border-neutral-900 text-neutral-700 hover:bg-neutral-50 rounded-btn transition-colors disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        {t('reject')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-3">
            {requests.map(req => {
              const processing = processingId === req.id;
              return (
                <div key={req.id} className="bg-white rounded-xl border border-neutral-900 p-4 shadow-sm">
                  <p className="font-bold text-neutral-900 text-sm">{req.profileName || t('noName')}</p>
                  <p className="text-[11px] text-neutral-400">{t('currentlyRole', { role: req.profileRole ?? '' })}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-xs text-neutral-600 bg-neutral-100 px-2 py-1 rounded-full">{t(`kind.${req.kind}`)}</span>
                    <span className="text-xs text-neutral-600">{formatDate(req.createdAt, locale)}</span>
                  </div>
                  {req.ruc && <p className="text-xs text-neutral-600 mt-1">{t('columns.ruc')}: {req.ruc}</p>}
                  <div className="flex items-center gap-2 mt-3">
                    <button
                      onClick={() => handleDecision(req.id, true)}
                      disabled={processing}
                      className="flex-1 flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-btn transition-colors disabled:opacity-50"
                    >
                      {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      {t('approve')}
                    </button>
                    <button
                      onClick={() => handleDecision(req.id, false)}
                      disabled={processing}
                      className="flex-1 flex items-center justify-center gap-1.5 text-xs font-semibold px-3 py-2.5 border border-neutral-900 text-neutral-700 rounded-btn transition-colors disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      {t('reject')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
