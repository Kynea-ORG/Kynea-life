import { getCurrencySymbol } from './currencies';
import { formatBookingDate } from './i18n/format';
import { isAppLocale } from './i18n/paths';
import type { AppLocale } from '@/i18n/routing';

// Portada por defecto que ve una academia en el onboarding/conversión antes
// de subir la suya — así entiende que puede cambiarla en vez de ver un
// recuadro vacío. No se persiste en profiles.cover_image_url a menos que
// suban un archivo real: el perfil público cae a esta misma constante
// cuando cover_image_url es null.
export const DEFAULT_ACADEMIA_COVER = '/img-portada-kynea.png';

// Trims freeform bio/description textarea input to a meta-description-sized
// snippet — cuts on a word boundary (never mid-word) so search engines don't
// render a truncated word, and collapses newlines since textareas allow
// them but a single-line <meta description> shouldn't include raw \n.
export function truncateForMeta(text: string, maxLength = 155): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLength) return flat;
  const cut = flat.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

export function getStatusLabel(status: string): string {
  const map: Record<string, string> = {
    published: 'Publicada',
    draft: 'Borrador',
    finished: 'Finalizada',
    archived: 'Archivada',
  };
  return map[status] ?? status;
}

export function getStatusColor(status: string): string {
  const map: Record<string, string> = {
    published: 'bg-emerald-50 text-emerald-700',
    draft: 'bg-gray-100 text-gray-500',
    finished: 'bg-blue-50 text-blue-600',
    archived: 'bg-yellow-50 text-yellow-700',
  };
  return map[status] ?? 'bg-gray-100 text-gray-500';
}

export function getTypeLabel(type: string): string {
  const map: Record<string, string> = {
    taller: 'Taller', programa: 'Programa', workshop: 'Workshop',
    masterclass: 'Masterclass', evento: 'Evento', 'clase-suelta': 'Clase suelta',
  };
  return map[type] ?? type;
}

const FREE_LABEL: Record<AppLocale, string> = {
  es: 'Gratis',
  en: 'Free',
  pt: 'Grátis',
};

const PRICE_SUFFIX: Record<AppLocale, { monthly: string; perClass: string }> = {
  es: { monthly: '/mes', perClass: '/clase' },
  en: { monthly: '/mo', perClass: '/class' },
  pt: { monthly: '/mês', perClass: '/aula' },
};

const DAY_NAMES_BY_LOCALE: Record<AppLocale, Record<string, string>> = {
  es: {
    Lunes: 'Lunes',
    Martes: 'Martes',
    Miércoles: 'Miércoles',
    Jueves: 'Jueves',
    Viernes: 'Viernes',
    Sábado: 'Sábado',
    Domingo: 'Domingo',
  },
  en: {
    Lunes: 'Monday',
    Martes: 'Tuesday',
    Miércoles: 'Wednesday',
    Jueves: 'Thursday',
    Viernes: 'Friday',
    Sábado: 'Saturday',
    Domingo: 'Sunday',
  },
  pt: {
    Lunes: 'Segunda',
    Martes: 'Terça',
    Miércoles: 'Quarta',
    Jueves: 'Quinta',
    Viernes: 'Sexta',
    Sábado: 'Sábado',
    Domingo: 'Domingo',
  },
};

export function formatPrice(
  priceType: string,
  price: number,
  currency: string,
  locale: AppLocale | string = 'es',
): string {
  const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : 'es';
  if (priceType === 'Gratis') return FREE_LABEL[resolvedLocale];
  const symbol = getCurrencySymbol(currency);
  const suffixes = PRICE_SUFFIX[resolvedLocale];
  const suffix = priceType === 'Mensual' ? suffixes.monthly : priceType === 'Por clase' ? suffixes.perClass : '';
  const needsSpace = /[a-zA-Z]$/.test(symbol);
  return `${symbol}${needsSpace ? ' ' : ''}${price}${suffix}`;
}

// Bare price for space-constrained UI (map pin pills) — no periodicity
// suffix, since that varies per class and doesn't fit a small pill.
export function formatPriceShort(
  priceType: string,
  price: number,
  currency: string,
  locale: AppLocale | string = 'es',
): string {
  const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : 'es';
  if (priceType === 'Gratis') return FREE_LABEL[resolvedLocale];
  const symbol = getCurrencySymbol(currency);
  const needsSpace = /[a-zA-Z]$/.test(symbol);
  return `${symbol}${needsSpace ? ' ' : ''}${price}`;
}

// "2026-08-10" -> "Lun 10 Ago" — corto y amigable para cards/detalle, en vez
// del formato largo ("10 de agosto de 2026") o la fecha ISO cruda.
export function formatFriendlyDate(dateStr: string): string {
  // Mediodía evita que el parseo UTC-medianoche corra la fecha un día hacia
  // atrás en zonas horarias negativas (mismo truco que buildWhatsAppMessage).
  const date = new Date(`${dateStr}T12:00:00`);
  const raw = date.toLocaleDateString('es-PE', { weekday: 'short', day: 'numeric', month: 'short' });
  return raw.replace(/[.,]/g, '').split(/\s+/).filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

// El onboarding guarda el rango "10+ años" como el número 10 (colapsa
// 1-2/3-5/5-10/10+ a 1/3/5/10) — sin este piso, un profesor con 10+ años
// se ve como si tuviera exactamente 10.
export function formatExperience(years: number, locale: AppLocale | string = 'es'): string {
  const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : 'es';
  if (resolvedLocale === 'en') {
    if (years >= 10) return '10+ years';
    return `${years} ${years === 1 ? 'year' : 'years'}`;
  }
  if (resolvedLocale === 'pt') {
    if (years >= 10) return '10+ anos';
    return `${years} ${years === 1 ? 'ano' : 'anos'}`;
  }
  if (years >= 10) return '+de 10 años';
  return `${years} ${years === 1 ? 'año' : 'años'}`;
}

export function formatTimeSlots(
  slots: { days: string[]; startTime: string; endTime: string }[],
  locale: AppLocale | string = 'es',
): string {
  const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : 'es';
  const dayMap = DAY_NAMES_BY_LOCALE[resolvedLocale];
  // DB `time` columns come back as "HH:MM:SS" — trim to "HH:MM" for display.
  return slots
    .map(s => `${s.days.map(d => dayMap[d] ?? d).join(', ')} · ${s.startTime.slice(0, 5)} – ${s.endTime.slice(0, 5)}`)
    .join(' | ');
}

export function buildWhatsAppMessage(
  style: string,
  startDate: string,
  teacherPhone: string,
  locale: AppLocale | string = 'es',
): string {
  const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : 'es';
  const date = startDate ? formatBookingDate(startDate, resolvedLocale) : '';
  const rawMessage =
    resolvedLocale === 'en'
      ? `Hi, I saw your ${style} class on Kynea${date ? ` on ${date}` : ''} and I'd love to join. Is there still room?`
      : resolvedLocale === 'pt'
        ? `Olá, vi sua aula de ${style} na Kynea${date ? ` em ${date}` : ''} e gostaria de participar. Ainda há vagas?`
        : `Hola, vi tu clase de ${style}${date ? ` en Kynea el ${date}` : ' en Kynea'} y me gustaría asistir. ¿Está disponible?`;
  const text = encodeURIComponent(rawMessage);
  return `https://wa.me/${teacherPhone.replace(/\s+/g, '')}?text=${text}`;
}

export function buildExpiredWhatsAppMessage(
  teacherName: string,
  style: string,
  teacherPhone: string,
  locale: AppLocale | string = 'es',
): string {
  const resolvedLocale: AppLocale = isAppLocale(locale) ? locale : 'es';
  const rawMessage =
    resolvedLocale === 'en'
      ? `Hi ${teacherName}, I saw your ${style} class on Kynea and wanted to ask about upcoming dates or workshops.`
      : resolvedLocale === 'pt'
        ? `Olá ${teacherName}, vi sua aula de ${style} na Kynea e gostaria de saber sobre próximas datas ou workshops.`
        : `Hola ${teacherName}, vi tu clase de ${style} en Kynea y quisiera consultar por próximas fechas o talleres.`;
  return `https://wa.me/${teacherPhone.replace(/\s+/g, '')}?text=${encodeURIComponent(rawMessage)}`;
}

/**
 * Extracts a clean social handle from a raw input string, which could be:
 * - A raw handle: "dario_boada"
 * - A handle with @: "@dario_boada"
 * - A full profile URL: "https://www.instagram.com/dario_boada?stkn=MWdqN2RvMDcwc2RzZA=="
 * - A full TikTok URL: "https://www.tiktok.com/@dario_boada?_r=1&_t=ZS-9A9k9twWGFm"
 * - A full YouTube URL: "https://www.youtube.com/@kynea-dance?si=abc123"
 * - Domain without protocol: "instagram.com/dario_boada"
 * - Unclean input with spaces, slashes, query params or hashes.
 */
export function extractSocialHandle(input: string | null | undefined, platform?: 'instagram' | 'tiktok' | 'youtube'): string {
  if (!input) return '';
  let cleaned = input.trim();
  if (!cleaned) return '';

  const lower = cleaned.toLowerCase();

  // Strip protocol and platform domains if present (using last occurrence in case of duplicated prefixes)
  if (lower.includes('instagram.com')) {
    const idx = lower.lastIndexOf('instagram.com/');
    if (idx !== -1) {
      cleaned = cleaned.slice(idx + 'instagram.com/'.length);
    } else {
      cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/?/i, '');
    }
  } else if (lower.includes('tiktok.com')) {
    const idx = lower.lastIndexOf('tiktok.com/');
    if (idx !== -1) {
      cleaned = cleaned.slice(idx + 'tiktok.com/'.length);
    } else {
      cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:www\.)?(?:(?:vm|vt)\.)?tiktok\.com\/?/i, '');
    }
  } else if (lower.includes('youtube.com')) {
    const idx = lower.lastIndexOf('youtube.com/');
    if (idx !== -1) {
      cleaned = cleaned.slice(idx + 'youtube.com/'.length);
    } else {
      cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:(?:www|m)\.)?youtube\.com\/?/i, '');
    }
  } else if (platform === 'instagram') {
    cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/?/i, '');
  } else if (platform === 'tiktok') {
    cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:www\.)?(?:(?:vm|vt)\.)?tiktok\.com\/?/i, '');
  } else if (platform === 'youtube') {
    cleaned = cleaned.replace(/^(?:https?:\/\/)?(?:(?:www|m)\.)?youtube\.com\/?/i, '');
  }

  // Remove query parameters and hash fragments (?stkn=... / #...)
  cleaned = cleaned.split('?')[0].split('#')[0];

  // Strip leading and trailing slashes
  cleaned = cleaned.replace(/^\/+|\/+$/g, '');

  // Strip YouTube legacy path prefixes (/c/ or /user/) if present
  if (lower.includes('youtube.com') || platform === 'youtube') {
    cleaned = cleaned.replace(/^(?:c|user)\/+/i, '');
  }

  // If path segments remain, take the first path segment
  if (cleaned.includes('/')) {
    const segments = cleaned.split('/').filter(Boolean);
    cleaned = segments[0] || '';
  }

  // Strip leading '@' characters
  cleaned = cleaned.replace(/^@+/, '');

  return cleaned.trim();
}

export function buildInstagramUrl(handleOrUrl: string | null | undefined): string {
  const handle = extractSocialHandle(handleOrUrl, 'instagram');
  return handle ? `https://instagram.com/${handle}` : '';
}

/**
 * Resolves a WhatsApp field for an external organizer publication.
 * Accepts full URLs (e.g. https://wa.link/..., https://wa.me/..., chat.whatsapp.com/...)
 * as well as raw phone numbers as fallback.
 */
export function resolveExternalWhatsAppUrl(
  rawValue: string | null | undefined,
  style: string,
  startDate: string,
  locale: AppLocale | string = 'es',
): string {
  if (!rawValue) return '';
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(?:www\.)?(?:wa\.link|wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return buildWhatsAppMessage(style, startDate, trimmed, locale);
}

/**
 * Resolves an Instagram field for an external organizer publication.
 * Preserves full post/reel/profile URLs (e.g. https://www.instagram.com/p/..., instagram.com/reel/...)
 * instead of stripping path segments to a profile handle. Falls back to handle resolution if not a URL.
 */
export function resolveExternalInstagramUrl(rawValue: string | null | undefined): string {
  if (!rawValue) return '';
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(?:www\.)?(?:instagram\.com|instagr\.am)\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return buildInstagramUrl(trimmed);
}

export function buildTikTokUrl(handleOrUrl: string | null | undefined): string {
  const handle = extractSocialHandle(handleOrUrl, 'tiktok');
  return handle ? `https://tiktok.com/@${handle}` : '';
}

export function buildYouTubeUrl(handleOrUrl: string | null | undefined): string {
  const handle = extractSocialHandle(handleOrUrl, 'youtube');
  return handle ? `https://youtube.com/@${handle}` : '';
}

export function buildWebsiteUrl(url: string | null | undefined): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

export function formatSocialHandle(handleOrUrl: string | null | undefined, platform?: 'instagram' | 'tiktok' | 'youtube'): string {
  const handle = extractSocialHandle(handleOrUrl, platform);
  return handle ? `@${handle}` : '';
}

// `venues.maps_url` exists in the schema but nothing writes to it — venues
// are saved from Google Places `placeId`/`lat`/`lng`, so build the Maps link
// from those instead of a column that's always empty in practice.
//
// `query` is what Google renders as the place label in the resulting URL —
// `query_place_id` only anchors the pin, it doesn't change that label. Use
// the address text as `query` (falling back to raw coordinates only when no
// address is available) so the link reads "Bolognesi 180, Miraflores…"
// instead of a lat/lng string.
export function buildGoogleMapsUrl(opts: { placeId?: string; lat?: number; lng?: number; address?: string }): string | undefined {
  const { placeId, lat, lng, address } = opts;
  const query = address || (lat != null && lng != null ? `${lat},${lng}` : undefined);
  if (!query) return undefined;

  const params = new URLSearchParams({ api: '1', query });
  if (placeId) params.set('query_place_id', placeId);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export function getConversionRate(views: number, contacts: number): string {
  if (views === 0) return '0%';
  return `${Math.round((contacts / views) * 100)}%`;
}

// Origin used only as a base to resolve relative redirect targets. It never
// leaves the server.
const REDIRECT_PROBE_ORIGIN = 'https://kynea.invalid';

// Backslashes and control characters are normalized or stripped differently by
// browsers and `URL`, which is how `/\evil.com` and `\t//evil.com` slip past a
// naive `startsWith('/')` check.
const UNSAFE_REDIRECT_CHARS = /[\\\u0000-\u001F\u007F]/;

function resolvesToSameOrigin(value: string, origin: string): boolean {
  try {
    const resolved = new URL(value, origin);
    if (resolved.origin !== origin) return false;
    // `//host` and `/\host` are protocol-relative once browsers normalize the
    // backslash, and stripping a locale prefix can expose a `//` further in.
    return !resolved.pathname.includes('//');
  } catch {
    return false;
  }
}

// Validates a `?redirect=` target is a same-origin relative path before it's
// carried through the auth/registro/onboarding chain — same rule
// app/auth/callback/route.ts already applies to its own `next` param.
// Prevents an open redirect (e.g. `?redirect=https://evil.com`, `/\evil.com`).
export function safeRedirectPath(value: string | null | undefined): string | null {
  if (!value || value !== value.trim()) return null;
  if (UNSAFE_REDIRECT_CHARS.test(value)) return null;
  if (!value.startsWith('/')) return null;
  return resolvesToSameOrigin(value, REDIRECT_PROBE_ORIGIN) ? value : null;
}

// Reusable guard for any absolute URL built from request input: it must keep
// the caller's origin and must not become protocol-relative.
export function isSameOrigin(value: string, origin: string): boolean {
  return resolvesToSameOrigin(value, origin);
}

/**
 * Serializes an object to JSON safely for embedding inside an HTML `<script>` tag.
 * Replaces `<` with `\u003c` to neutralize HTML closing tag breakouts (Stored XSS).
 */
export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function getProfileUrl(profile: { type?: string; role?: string; slug: string }): string {
  const isAcademia = profile.type === 'academia' || profile.role === 'academia';
  return isAcademia ? `/academias/${profile.slug}` : `/profesores/${profile.slug}`;
}

/**
 * Haversine formula to calculate the great-circle distance between two coordinates in kilometers.
 */
export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth's mean radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Formats a distance in kilometers into a human-readable string:
 * - Under 1 km: meters rounded (e.g. "450 m")
 * - 1 to 9.9 km: one decimal place (e.g. "1.2 km")
 * - 10+ km: integer (e.g. "12 km")
 */
export function formatDistance(distanceKm: number): string {
  if (distanceKm < 1) {
    const meters = Math.round(distanceKm * 1000);
    return `${meters} m`;
  }
  if (distanceKm < 10) {
    return `${distanceKm.toFixed(1)} km`;
  }
  return `${Math.round(distanceKm)} km`;
}

