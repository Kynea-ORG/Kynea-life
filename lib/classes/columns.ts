// Lista positiva compartida por duplicados manuales, series y lecturas públicas.
// El acceso online se copia por separado mediante class_access (M81).
const COPY_COLUMNS = [
  'type', 'title', 'teacher_id', 'level_id', 'venue_id', 'short_description', 'full_description',
  'what_you_learn', 'for_whom', 'requirements', 'recurrence', 'start_date', 'end_date',
  'price_type', 'price', 'offer_price', 'currency', 'max_spots', 'is_trial_free', 'modality',
  'platform', 'cover_image', 'cover_image_position', 'cover_image_zoom', 'gallery', 'video_url',
  'footwear', 'clothing', 'to_bring', 'age_group', 'contact_mode', 'booking_mode',
  'cancellation_policy', 'reminder_hours_before', 'created_by_superuser',
  'external_organizer_name', 'external_info_url', 'external_whatsapp', 'external_instagram',
];
export const COPY_SELECT = COPY_COLUMNS.join(',');
export const CLASS_COLUMNS = `${COPY_SELECT}, id, slug, status, available_spots, views_count,
  contacts_count, saved_count, created_at, updated_at, published_at, series_id,
  auto_publish_at, auto_published_at, auto_publish_error`;

export function copyColumns(row: Record<string, unknown>) {
  return Object.fromEntries(COPY_COLUMNS.filter(k => k in row).map(k => [k, row[k]]));
}
