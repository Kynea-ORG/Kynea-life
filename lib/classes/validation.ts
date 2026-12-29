import type { ClassStatus, ClassType, Modality, PriceType } from '@/lib/types';
import { tServerError } from '@/lib/i18n/actionErrors';
import { DAY_MAP, parseTimeSlots } from './helpers';
import type { DbClassRow, DbClassSchedule } from './types';

// ─── Constants ────────────────────────────────────────────────────────────────

// Single source of truth for the fullDesc length cap — also drives the
// textarea live counter in CrearClaseForm.tsx.
export const MAX_FULL_DESC = 1000;

const REVERSE_DAY_MAP: Record<number, string> = Object.fromEntries(
  Object.entries(DAY_MAP).map(([day, idx]) => [idx, day])
);

// ─── Types ────────────────────────────────────────────────────────────────────

export type FieldError = { field: string; message: string };
export type ValidationResult = { ok: boolean; errors: FieldError[] };

export interface ValidationSlot {
  days: string[];
  startTime: string;
  endTime: string;
  startDate?: string;
  endDate?: string;
}

export interface ClassValidationInput {
  status: ClassStatus | string;
  type: ClassType | string;
  title: string;
  /** Legacy single-style field (kept for backwards compatibility when `styles` is omitted). */
  style: string;
  /** Selected dance style names (at least 1, no duplicates, no upper limit). */
  styles?: string[];
  /** Name of the style chosen as principal (must be included in `styles`). */
  mainStyle?: string;
  level: string;
  fullDesc: string;
  recurrence: string;
  startDate: string;
  endDate: string;
  priceType: PriceType | string;
  price: string | number;
  offerPrice: string | number | null | undefined;
  modality: Modality | string;
  city: string;
  district: string;
  address: string;
  accessLink: string;
  coverImage: string;
  slots: ValidationSlot[];
  /** 'none' | 'class' | 'session' (migración 82). Con reservas activas el cupo máximo es obligatorio. */
  bookingMode?: string;
  maxSpots?: string;
  superuserMode?: 'assigned' | 'external' | '';
  assignedTeacherId?: string;
  externalOrganizerName?: string;
  externalInfoUrl?: string;
}

// ─── Error envelope (shared by validation + publish gating + image upload) ────

export type PublishErrorPayload = {
  code: 'VALIDATION' | 'MISSING_CONTACT_CHANNEL' | 'WHATSAPP_HIDDEN' | 'INVALID_IMAGE' | 'ACADEMIA_NOT_APPROVED';
  // NOTE: 'INVALID_IMAGE' is used by imageActions.ts's uploadClassImage
  message: string;
  errors?: FieldError[];
  missing?: ('whatsapp' | 'instagram')[];
};

export function publishError(payload: PublishErrorPayload): Error {
  return new Error(JSON.stringify(payload));
}

export function parsePublishError(err: unknown): PublishErrorPayload | null {
  if (!(err instanceof Error)) return null;
  try {
    const parsed = JSON.parse(err.message);
    if (parsed && typeof parsed === 'object' && typeof parsed.code === 'string' && typeof parsed.message === 'string') {
      return parsed as PublishErrorPayload;
    }
    return null;
  } catch {
    return null;
  }
}

// Single source for the contact-gating deep link. Every call site (wizard
// banner, list-view toast) builds the identical href via this helper.
export function profileFixHref(missing: ('whatsapp' | 'instagram')[]): string {
  if (!missing.length) return '/dashboard/perfil#contacto';
  return `/dashboard/perfil?missing=${missing.join(',')}#contacto`;
}

// ─── Rule helpers ───────────────────────────────────────────────────────────

function isPastDate(dateStr: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(`${dateStr}T00:00:00`);
  return d.getTime() < today.getTime();
}

function toNumber(value: string | number | null | undefined): number {
  if (typeof value === 'number') return value;
  if (!value) return NaN;
  return parseFloat(value);
}

// ─── Validators ───────────────────────────────────────────────────────────────

// Drafts stay permissive — no field rules are enforced. Provided for symmetry
// with validateForPublish and future tightening.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function validateForDraft(_input: ClassValidationInput): ValidationResult {
  return { ok: true, errors: [] };
}

export interface ValidateForPublishOptions {
  // True when validating an edit to an already-existing class (vs. its first
  // publish). An existing class's startDate is real history — a recurring
  // class drifts its startDate into the past just by staying active for a
  // while, and that's expected, not an error. Only a brand-new class being
  // published for the first time should be blocked from claiming a past
  // start. See lib/classes/validation.test.ts's "editing an existing class"
  // block for the bug this guards against.
  isEdit?: boolean;
  locale?: string;
}

export function validateForPublish(input: ClassValidationInput, options: ValidateForPublishOptions = {}): ValidationResult {
  const { isEdit = false, locale } = options;
  const err = (key: string, params?: Record<string, string | number>) =>
    tServerError(`classes.validation.${key}`, params, locale);
  const errors: FieldError[] = [];

  if (!input.title || !input.title.trim()) {
    errors.push({ field: 'title', message: err('titleRequired') });
  }
  if (Array.isArray(input.styles)) {
    const trimmedStyles = input.styles.map(s => s.trim()).filter(Boolean);
    if (trimmedStyles.length === 0) {
      errors.push({ field: 'style', message: err('styleRequired') });
    } else {
      const uniqueStyles = new Set(trimmedStyles);
      if (uniqueStyles.size !== trimmedStyles.length) {
        errors.push({ field: 'style', message: err('styleDuplicate') });
      }
      const mainCandidate = input.mainStyle !== undefined
        ? input.mainStyle.trim()
        : (input.style?.trim() || trimmedStyles[0]);
      if (!mainCandidate || !uniqueStyles.has(mainCandidate)) {
        errors.push({ field: 'style', message: err('mainStyleInvalid') });
      }
    }
  } else if (!input.style || !input.style.trim()) {
    errors.push({ field: 'style', message: err('styleRequired') });
  }
  if (!input.level || !input.level.trim()) {
    errors.push({ field: 'level', message: err('levelRequired') });
  }
  if (!input.coverImage || !input.coverImage.trim()) {
    errors.push({ field: 'coverImage', message: err('coverImageRequired') });
  }

  const slots = input.slots ?? [];
  if (slots.length === 0) {
    errors.push({ field: 'schedule', message: err('scheduleRequired') });
  } else {
    if (input.recurrence === 'mensual') {
      const totalDays = slots.reduce((sum, s) => sum + (s.days?.length ?? 0), 0);
      if (totalDays === 0) {
        errors.push({ field: 'schedule', message: err('scheduleDaysRequired') });
      }
    }
    for (const slot of slots) {
      if (slot.startTime && slot.endTime && slot.endTime.slice(0, 5) === slot.startTime.slice(0, 5)) {
        errors.push({ field: 'schedule', message: err('scheduleEndAfterStart') });
      }
    }
  }

  if (!input.startDate) {
    errors.push({ field: 'startDate', message: err('startDateRequired') });
  } else if (!isEdit && isPastDate(input.startDate)) {
    errors.push({ field: 'startDate', message: err('startDatePast') });
  }

  if (input.recurrence === 'mensual' && input.startDate && input.endDate) {
    if (input.endDate < input.startDate) {
      errors.push({ field: 'endDate', message: err('endDateBeforeStart') });
    }
  }

  if (input.priceType !== 'Gratis') {
    const price = toNumber(input.price);
    if (!input.price || Number.isNaN(price) || price <= 0) {
      errors.push({ field: 'price', message: err('pricePositive') });
    } else if (input.offerPrice !== '' && input.offerPrice !== null && input.offerPrice !== undefined) {
      const offer = toNumber(input.offerPrice);
      if (!Number.isNaN(offer) && offer >= price) {
        errors.push({ field: 'price', message: err('offerPriceLower') });
      }
    }
  }

  if (input.fullDesc && input.fullDesc.length > MAX_FULL_DESC) {
    errors.push({ field: 'fullDesc', message: err('fullDescMax', { max: MAX_FULL_DESC }) });
  }

  if (input.modality === 'Presencial') {
    if (!input.address || !input.address.trim()) errors.push({ field: 'address', message: err('addressRequired') });
    if (!input.city || !input.city.trim()) errors.push({ field: 'city', message: err('cityRequired') });
    if (!input.district || !input.district.trim()) errors.push({ field: 'district', message: err('districtRequired') });
  } else if (input.modality === 'Online') {
    if (!input.accessLink || !input.accessLink.trim()) errors.push({ field: 'accessLink', message: err('accessLinkRequired') });
  }

  // Con reservas activas el cupo es obligatorio (excepto organizador externo, que nunca acepta reservas).
  if (input.superuserMode !== 'external' && (input.bookingMode === 'class' || input.bookingMode === 'session')) {
    const spots = Number.parseInt(String(input.maxSpots ?? ''), 10);
    if (!Number.isInteger(spots) || spots < 1) {
      errors.push({ field: 'maxSpots', message: err('maxSpotsRequired') });
    }
  }

  if (input.superuserMode === 'assigned') {
    if (!input.assignedTeacherId || !input.assignedTeacherId.trim()) {
      errors.push({ field: 'assignedTeacherId', message: err('assignedTeacherRequired') });
    }
  } else if (input.superuserMode === 'external') {
    if (!input.externalOrganizerName || !input.externalOrganizerName.trim()) {
      errors.push({ field: 'externalOrganizerName', message: err('externalOrganizerNameRequired') });
    }
    if (!input.externalInfoUrl || !/^https?:\/\//i.test(input.externalInfoUrl.trim())) {
      errors.push({ field: 'externalInfoUrl', message: err('externalInfoUrlRequired') });
    }
  }

  return { ok: errors.length === 0, errors };
}

// ─── Adapters (mechanical — zero business rules) ───────────────────────────────

export function extractStylesFromFormData(fd: FormData): {
  styles: string[];
  mainStyle: string;
  hasStylesField: boolean;
} {
  const rawStyles = fd
    .getAll('styles')
    .filter((v): v is string => typeof v === 'string')
    .map(s => s.trim())
    .filter(Boolean);
  const rawMain = ((fd.get('mainStyle') as string) ?? '').trim();
  const legacyStyle = ((fd.get('style') as string) ?? '').trim();

  if (fd.has('styles')) {
    const mainStyle =
      rawMain ||
      (legacyStyle && rawStyles.includes(legacyStyle) ? legacyStyle : rawStyles[0] ?? '');
    return { styles: rawStyles, mainStyle, hasStylesField: true };
  }

  if (legacyStyle) {
    return {
      styles: [legacyStyle],
      mainStyle: rawMain || legacyStyle,
      hasStylesField: true,
    };
  }

  return {
    styles: [],
    mainStyle: rawMain,
    hasStylesField: fd.has('style') || fd.has('mainStyle'),
  };
}

export function formDataToValidationInput(fd: FormData): ClassValidationInput {
  const parsedTimeSlots = parseTimeSlots(fd.get('timeSlots'));
  const slots: ValidationSlot[] = parsedTimeSlots.ok ? parsedTimeSlots.slots : [];
  const superuserModeRaw = (fd.get('superuserMode') as string) ?? '';
  const superuserMode = superuserModeRaw === 'assigned' || superuserModeRaw === 'external' ? superuserModeRaw : '';
  const { styles, mainStyle } = extractStylesFromFormData(fd);

  return {
    status: (fd.get('status') as string) ?? 'draft',
    type: (fd.get('type') as string) ?? 'taller',
    title: (fd.get('title') as string) ?? '',
    style: mainStyle || styles[0] || '',
    styles,
    mainStyle,
    level: (fd.get('level') as string) ?? '',
    fullDesc: (fd.get('fullDesc') as string) ?? '',
    recurrence: (fd.get('recurrence') as string) ?? '',
    startDate: (fd.get('startDate') as string) ?? '',
    endDate: (fd.get('endDate') as string) ?? '',
    priceType: (fd.get('priceType') as string) ?? 'Gratis',
    price: (fd.get('price') as string) ?? '',
    offerPrice: (fd.get('offerPrice') as string) ?? '',
    modality: (fd.get('modality') as string) ?? 'Presencial',
    city: (fd.get('city') as string) ?? '',
    district: (fd.get('district') as string) ?? '',
    address: (fd.get('address') as string) ?? '',
    accessLink: (fd.get('accessLink') as string) ?? '',
    bookingMode: (fd.get('bookingMode') as string) ?? 'none',
    maxSpots: (fd.get('maxSpots') as string) ?? '',
    coverImage: (fd.get('coverImage') as string) ?? '',
    slots,
    ...(superuserMode && {
      superuserMode,
      assignedTeacherId: (fd.get('assignedTeacherId') as string) ?? '',
      externalOrganizerName: (fd.get('externalOrganizerName') as string) ?? '',
      externalInfoUrl: (fd.get('externalInfoUrl') as string) ?? '',
    }),
  };
}

export function dbRowToValidationInput(
  row: DbClassRow,
  schedules: DbClassSchedule[],
  accessLink: string | null = null,
): ClassValidationInput {
  const days = schedules
    .map(s => REVERSE_DAY_MAP[s.day_of_week])
    .filter((d): d is string => Boolean(d));
  const startTime = schedules[0]?.start_time ?? '';
  const endTime = schedules[0]?.end_time ?? '';
  const recurrence = row.recurrence;
  const slots: ValidationSlot[] = schedules.length ? [{ days, startTime, endTime }] : [];

  const styleRows = row.class_styles ?? [];
  const mainStyle = styleRows.find(s => s.is_main) ?? styleRows[0];
  const mainStyleName = mainStyle?.dance_styles?.name ?? '';
  const allStyleNames = [
    ...new Set(
      styleRows
        .map(s => s.dance_styles?.name?.trim())
        .filter((n): n is string => Boolean(n)),
    ),
  ];
  const superuserMode: 'assigned' | 'external' | '' = row.external_organizer_name
    ? 'external'
    : row.created_by_superuser
      ? 'assigned'
      : '';

  return {
    status: row.status,
    type: row.type,
    title: row.title ?? '',
    style: mainStyleName,
    styles: allStyleNames,
    mainStyle: mainStyleName,
    level: row.level?.name ?? '',
    fullDesc: row.full_description ?? '',
    recurrence,
    startDate: row.start_date ?? '',
    endDate: row.end_date ?? '',
    priceType: row.price_type,
    price: row.price,
    offerPrice: row.offer_price,
    modality: row.modality,
    city: row.venue?.city ?? '',
    district: row.venue?.district ?? '',
    address: row.venue?.address ?? '',
    accessLink: accessLink ?? '',
    bookingMode: row.booking_mode ?? 'none',
    maxSpots: row.max_spots != null ? String(row.max_spots) : '',
    coverImage: row.cover_image ?? '',
    slots,
    ...(superuserMode && {
      superuserMode,
      assignedTeacherId: row.teacher_id ?? '',
      externalOrganizerName: row.external_organizer_name ?? '',
      externalInfoUrl: row.external_info_url ?? '',
    }),
  };
}

/**
 * Publish validation input for an edit request: what the form actually sends,
 * falling back to the stored row for whichever fields the request omits.
 * The wizard posts the whole form, but a partial edit (or an outdated client)
 * must still be validated against the state that will really be persisted.
 */
export function formDataToMergedValidationInput(fd: FormData, row: DbClassRow): ClassValidationInput {
  const form = formDataToValidationInput(fd);
  const stored = dbRowToValidationInput(row, row.class_schedules ?? []);
  const pick = <K extends keyof ClassValidationInput>(key: K, formField: string): ClassValidationInput[K] =>
    fd.has(formField) ? form[key] : stored[key];

  const hasStyleInForm = fd.has('styles') || fd.has('style') || fd.has('mainStyle');

  return {
    ...stored,
    ...form,
    status: pick('status', 'status'),
    type: pick('type', 'type'),
    title: pick('title', 'title'),
    style: hasStyleInForm ? form.style : stored.style,
    styles: hasStyleInForm ? form.styles : stored.styles,
    mainStyle: hasStyleInForm ? form.mainStyle : stored.mainStyle,
    level: pick('level', 'level'),
    fullDesc: pick('fullDesc', 'fullDesc'),
    recurrence: pick('recurrence', 'recurrence'),
    startDate: pick('startDate', 'startDate'),
    endDate: pick('endDate', 'endDate'),
    priceType: pick('priceType', 'priceType'),
    price: pick('price', 'price'),
    offerPrice: pick('offerPrice', 'offerPrice'),
    modality: pick('modality', 'modality'),
    city: pick('city', 'city'),
    district: pick('district', 'district'),
    address: pick('address', 'address'),
    accessLink: pick('accessLink', 'accessLink'),
    coverImage: pick('coverImage', 'coverImage'),
    slots: fd.has('timeSlots') ? form.slots : stored.slots,
  };
}
