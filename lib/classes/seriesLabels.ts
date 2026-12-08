// lib/classes/seriesLabels.ts
//
// Textos de "Mis clases" para las series mensuales (módulo puro, sin servidor).
import { AUTO_PUBLISH_LEAD_DAYS } from './series';
import { getLocalizedShortMonth, tServerError } from '@/lib/i18n/actionErrors';

export function formatShortDate(date: string, locale?: string): string {
  const day = Number(date.slice(8, 10));
  const monthIdx = Number(date.slice(5, 7)) - 1;
  return `${day} ${getLocalizedShortMonth(monthIdx, locale).toLowerCase()}`;
}

export interface SeriesInfo {
  inSeries?: boolean;
  /** "Se publica el 20 oct" — copia en borrador programada. */
  scheduled?: string;
  /** "Publicada automáticamente el 1 oct" — solo los últimos 14 días. */
  autoPublished?: string;
  /** Motivo del primer intento fallido (falta WhatsApp, academia sin aprobar…). */
  error?: string;
}

type SeriesFields = {
  status: string;
  seriesId?: string;
  autoPublishAt?: string;
  autoPublishedAt?: string;
  autoPublishError?: string;
};

function daysBetween(from: string, to: string): number {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) -
    Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86400000);
}

export function seriesInfo(cls: SeriesFields, today: string, locale?: string): SeriesInfo {
  if (!cls.seriesId) return {};
  const info: SeriesInfo = { inSeries: true };

  if (cls.status === 'draft' && cls.autoPublishAt) {
    info.scheduled = cls.autoPublishAt <= today
      ? tServerError('series.scheduledSoon', undefined, locale)
      : tServerError('series.scheduledOn', { date: formatShortDate(cls.autoPublishAt, locale) }, locale);
  }

  if (cls.autoPublishedAt) {
    const when = cls.autoPublishedAt.slice(0, 10);
    if (daysBetween(when, today) <= AUTO_PUBLISH_LEAD_DAYS) {
      info.autoPublished = tServerError('series.autoPublishedOn', { date: formatShortDate(when, locale) }, locale);
    }
  }

  if (cls.status === 'draft' && cls.autoPublishError) info.error = cls.autoPublishError;
  return info;
}

/** Aviso tras crear una clase (llega por ?published=1&series=N). */
export function creationToast(published: boolean, seriesCopies: number, locale?: string): { msg: string; durationMs: number } | null {
  if (seriesCopies > 0) {
    const unit = seriesCopies === 1
      ? tServerError('series.copySingular', undefined, locale)
      : tServerError('series.copyPlural', undefined, locale);
    const params = { count: seriesCopies, unit, days: AUTO_PUBLISH_LEAD_DAYS };
    return {
      msg: published
        ? tServerError('series.toastPublishedWithCopies', params, locale)
        : tServerError('series.toastDraftWithCopies', params, locale),
      durationMs: 7000,
    };
  }
  return published ? { msg: tServerError('series.toastPublishedOnly', undefined, locale), durationMs: 3000 } : null;
}
