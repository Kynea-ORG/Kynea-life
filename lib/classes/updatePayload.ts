import type { ClassUpdatePayload } from './types';

// A teacher may only edit these columns through updateClass/updateClassFromForm.
// The TypeScript type is erased at runtime, so a crafted Server Action call can
// send any key it wants: this allowlist (not the type) is what keeps internal
// bookkeeping out of `.update()`.
//
// Mirrors the columns produced by buildClassColumns (helpers.ts) plus the
// cover-image trio. auto_publish_at stays out on purpose: the only legitimate
// scheduled publication is born in createSeriesCopies' INSERT, and a teacher
// fixing a date through UPDATE would let pg_cron publish the class without
// validateForPublish.
export const TEACHER_EDITABLE_CLASS_FIELDS = [
  'type',
  'title',
  'slug',
  'level_id',
  'venue_id',
  'short_description',
  'full_description',
  'recurrence',
  'start_date',
  'end_date',
  'price_type',
  'price',
  'offer_price',
  'currency',
  'max_spots',
  'available_spots',
  'modality',
  'platform',
  'access_link',
  'footwear',
  'requirements',
  'clothing',
  'age_group',
  'to_bring',
  'contact_mode',
  'booking_mode',
  'cancellation_policy',
  'reminder_hours_before',
  'status',
  'cover_image',
  'cover_image_position',
  'cover_image_zoom',
] as const satisfies readonly (keyof ClassUpdatePayload)[];

// Never accepted from the client, not even in superuser mode. `published_at`
// is stamped by the actions only on the transition to `published`.
export const SERVER_ONLY_CLASS_FIELDS = ['published_at'] as const satisfies readonly (keyof ClassUpdatePayload)[];

// Ownership and external-organizer data only travel when Superusuario mode is
// actually active server-side (`isSuperuser`), never on a teacher's request.
export const SUPERUSER_ONLY_CLASS_FIELDS = [
  'teacher_id',
  'external_organizer_name',
  'external_info_url',
  'external_whatsapp',
  'external_instagram',
] as const satisfies readonly (keyof ClassUpdatePayload)[];

// Columns the database trigger protect_class_internal_columns (migration 79)
// rejects for non-admins. Kept here as the app-side counterpart.
export const PROTECTED_CLASS_FIELDS: readonly string[] = [
  'created_by_superuser',
  'views_count',
  'series_id',
  'auto_published_at',
  'auto_publish_error',
  ...SUPERUSER_ONLY_CLASS_FIELDS,
];

export const ALLOWED_CLASS_STATUSES = ['draft', 'published', 'archived'] as const;

export type AllowedClassStatus = (typeof ALLOWED_CLASS_STATUSES)[number];

export function isValidClassStatus(value: unknown): value is AllowedClassStatus {
  return typeof value === 'string' && (ALLOWED_CLASS_STATUSES as readonly string[]).includes(value);
}

export interface BuildClassUpdatePayloadResult {
  payload: ClassUpdatePayload;
  // True when the request carried a `status` outside ALLOWED_CLASS_STATUSES
  // (e.g. 'finished' or arbitrary text). The caller must answer VALIDATION.
  invalidStatus: boolean;
}

/**
 * Filters `updates` down to the editable allowlist, keeping only keys that are
 * actually present. Internal counters, series bookkeeping, ownership and
 * `published_at` are always dropped unless explicitly allowed by `isSuperuser`.
 */
export function buildClassUpdatePayload(
  updates: ClassUpdatePayload,
  { isSuperuser = false }: { isSuperuser?: boolean } = {},
): BuildClassUpdatePayloadResult {
  const source = updates as Record<string, unknown>;
  const allowedFields: readonly string[] = isSuperuser
    ? [...TEACHER_EDITABLE_CLASS_FIELDS, ...SUPERUSER_ONLY_CLASS_FIELDS]
    : TEACHER_EDITABLE_CLASS_FIELDS;

  const payload: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(source, field)) payload[field] = source[field];
  }

  const invalidStatus =
    Object.prototype.hasOwnProperty.call(source, 'status') && !isValidClassStatus(source.status);
  if (invalidStatus) delete payload.status;

  return { payload: payload as ClassUpdatePayload, invalidStatus };
}
