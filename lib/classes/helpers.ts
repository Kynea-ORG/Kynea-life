import type { SupabaseClient } from '@supabase/supabase-js';
import type { ClassStatus, ClassType, DanceClass, PriceType, Modality } from '@/lib/types';
import type { FormSlot, ClassUpdatePayload } from './types';
import { generateAndCacheVenueMapImage } from '@/lib/maps/staticMap';
import { addDays, hasClassEndedLima, isoWeekday } from '@/lib/bookings/dates';

// Canonical detail URL: /{categoria}/{tipo}/{slug} — categoria is the class's
// main dance style slug, tipo is the raw ClassType column value.
export function classUrl(cls: Pick<DanceClass, 'styleSlug' | 'type' | 'slug'>): string {
  return `/${cls.styleSlug}/${cls.type}/${cls.slug}`;
}

// day_of_week: 0 = Lunes ... 6 = Domingo (ISO/Peru convention)
export const DAY_MAP: Record<string, number> = {
  'Lunes': 0, 'Martes': 1, 'Miércoles': 2, 'Jueves': 3,
  'Viernes': 4, 'Sábado': 5, 'Domingo': 6,
};

const TIME_FORMAT_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export type ParseTimeSlotsResult =
  | { ok: true; slots: FormSlot[] }
  | { ok: false };

/**
 * Parses and validates the JSON-encoded `timeSlots` field from FormData.
 * Never throws on malformed JSON or invalid slot structures.
 */
export function parseTimeSlots(raw: FormDataEntryValue | null | undefined): ParseTimeSlotsResult {
  if (raw === null || raw === undefined) return { ok: true, slots: [] };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, slots: [] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false };
  }

  if (!Array.isArray(parsed)) return { ok: false };

  const slots: FormSlot[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false };
    const candidate = item as Record<string, unknown>;
    if (!Array.isArray(candidate.days) || !candidate.days.every(d => typeof d === 'string')) {
      return { ok: false };
    }
    if (typeof candidate.startTime !== 'string' || typeof candidate.endTime !== 'string') {
      return { ok: false };
    }
    if (!TIME_FORMAT_RE.test(candidate.startTime) || !TIME_FORMAT_RE.test(candidate.endTime)) {
      return { ok: false };
    }
    slots.push({
      days: candidate.days,
      startTime: candidate.startTime,
      endTime: candidate.endTime,
    });
  }

  return { ok: true, slots };
}

export type ParseJsonStringArrayResult =
  | { ok: true; values: string[] }
  | { ok: false };

/**
 * Parses and validates a JSON-encoded string[] field (`footwear`, `prerequisites`, `toBring`).
 * Never throws on malformed JSON or non-string-array payloads.
 */
export function parseJsonStringArray(raw: FormDataEntryValue | null | undefined): ParseJsonStringArrayResult {
  if (raw === null || raw === undefined) return { ok: true, values: [] };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, values: [] };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false };
  }

  if (!Array.isArray(parsed) || !parsed.every(v => typeof v === 'string')) {
    return { ok: false };
  }

  return { ok: true, values: parsed };
}

export interface ScheduleRowInput {
  day_of_week: number;
  start_time: string;
  end_time: string;
}

export function buildScheduleRows(slots: FormSlot[], startDate?: string | null): ScheduleRowInput[] {
  // "Clase única" slots carry no `days` (single date, not a weekly recurrence) —
  // derive day_of_week from startDate so the schedule row still gets written.
  const fallbackDay = startDate ? (new Date(`${startDate}T12:00:00`).getDay() + 6) % 7 : null;

  const rawRows = slots.flatMap(slot => {
    if (slot.days.length === 0) {
      return fallbackDay !== null
        ? [{ day_of_week: fallbackDay, start_time: slot.startTime, end_time: slot.endTime }]
        : [];
    }
    return slot.days
      .filter(day => DAY_MAP[day] !== undefined)
      .map(day => ({ day_of_week: DAY_MAP[day], start_time: slot.startTime, end_time: slot.endTime }));
  });

  const seen = new Set<string>();
  const uniqueRows: ScheduleRowInput[] = [];
  for (const row of rawRows) {
    const key = `${row.day_of_week}|${row.start_time.slice(0, 5)}|${row.end_time.slice(0, 5)}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueRows.push(row);
    }
  }
  return uniqueRows;
}

export function venueNeedsUpdate(
  current: { place_id: string | null; address: string | null; name: string | null; city: string | null; district: string | null; country_code?: string | null } | null,
  incoming: { placeId: string | null; address: string; name: string; city: string; district: string; country?: string }
): boolean {
  if (!current) return true;
  if (current.name !== incoming.name) return true;
  if (current.city !== incoming.city || current.district !== incoming.district) return true;
  if (incoming.country && current.country_code !== incoming.country) return true;
  if (current.place_id && incoming.placeId) return current.place_id !== incoming.placeId;
  if (!incoming.placeId) return current.address !== incoming.address;
  return true;
}

export async function findOrCreateVenue(
  supabase: SupabaseClient,
  ownerId: string | null,
  opts: {
    name: string; address: string; reference: string; city: string; district: string;
    // ISO 3166-1 alpha-2, from Google Places — empty when the address field
    // fell back to plain-text entry (no API key / load failure), in which
    // case the venue keeps whatever country_code it already had, or the
    // column's 'PE' default on first insert.
    country?: string;
    placeId: string | null; lat: number | null; lng: number | null;
    // Storage folder owner when an admin in Superusuario mode creates a venue
    // for another profile or for an external organizer (ownerId === null).
    uploaderId?: string;
  }
): Promise<string | null> {
  const storageOwnerId = opts.uploaderId ?? ownerId;
  if (opts.placeId) {
    let lookupQuery = supabase
      .from('venues')
      .select('id, lat, lng, map_image_url');
    lookupQuery = ownerId !== null
      ? lookupQuery.eq('owner_id', ownerId)
      : lookupQuery.is('owner_id', null);
    const { data: existing, error: lookupError } = await lookupQuery
      .eq('place_id', opts.placeId)
      .maybeSingle();
    if (lookupError) console.error('[findOrCreateVenue] lookup', lookupError.message);
    if (existing?.id) {
      // Venues are reused across classes at the same place (see table
      // comment), so keep the shared row's editable fields in sync with
      // whatever the teacher just typed instead of leaving them frozen at
      // whatever they were the first time this place was saved.
      const update: Record<string, unknown> = { name: opts.name, reference: opts.reference, city: opts.city, district: opts.district, lat: opts.lat, lng: opts.lng };
      if (opts.country) update.country_code = opts.country;
      const { error: updateError } = await supabase
        .from('venues')
        .update(update)
        .eq('id', existing.id);
      if (updateError) console.error('[findOrCreateVenue] update', updateError.message);

      // Solo regenera el snapshot si la coordenada realmente cambió (se
      // reusa el mismo local en muchas clases — no vale la pena una llamada
      // a Google en cada guardado) o si nunca se generó uno.
      const coordsChanged = existing.lat !== opts.lat || existing.lng !== opts.lng;
      if (storageOwnerId && opts.lat != null && opts.lng != null && (coordsChanged || !existing.map_image_url)) {
        await generateAndCacheVenueMapImage(supabase, { venueId: existing.id, ownerId: storageOwnerId, lat: opts.lat, lng: opts.lng });
      }
      return existing.id;
    }
  }

  const { data, error } = await supabase
    .from('venues')
    .insert({
      owner_id: ownerId,
      name: opts.name,
      address: opts.address,
      reference: opts.reference,
      city: opts.city,
      district: opts.district,
      // Omitted (plain-text address fallback) lets the column's 'PE' default apply.
      ...(opts.country && { country_code: opts.country }),
      place_id: opts.placeId,
      lat: opts.lat,
      lng: opts.lng,
    })
    .select('id')
    .single();
  if (error) { console.error('[findOrCreateVenue] insert', error.message); return null; }
  if (!data?.id) return null;

  if (storageOwnerId && opts.lat != null && opts.lng != null) {
    await generateAndCacheVenueMapImage(supabase, { venueId: data.id, ownerId: storageOwnerId, lat: opts.lat, lng: opts.lng });
  }
  return data.id;
}

export async function insertClassStyles(
  supabase: SupabaseClient,
  classId: string,
  styleIds: number[],
  mainStyleId: number | null,
): Promise<void> {
  const uniqueIds = [...new Set(styleIds.filter((id): id is number => typeof id === 'number' && !Number.isNaN(id)))];
  if (!uniqueIds.length) return;
  const resolvedMainId = mainStyleId !== null && uniqueIds.includes(mainStyleId) ? mainStyleId : uniqueIds[0];
  const rows = uniqueIds.map(styleId => ({
    class_id: classId,
    style_id: styleId,
    is_main: styleId === resolvedMainId,
  }));
  // Upsert, not insert: class_styles has PRIMARY KEY (class_id, style_id), so
  // editing a class without changing its styles would otherwise violate that
  // key on every save — aborting the update before it reaches the schedule
  // cleanup step below and leaking a duplicate class_schedules row per retry.
  const { error } = await supabase
    .from('class_styles')
    .upsert(rows, { onConflict: 'class_id,style_id' });
  if (error) throw new Error(`No se pudo guardar el estilo de la clase: ${error.message}`);
}

export async function insertClassSchedules(
  supabase: SupabaseClient, classId: string, slots: FormSlot[], startDate?: string | null
): Promise<ScheduleRowInput[]> {
  const scheduleRows = buildScheduleRows(slots, startDate);
  if (scheduleRows.length) {
    const rows = scheduleRows.map(row => ({ class_id: classId, ...row }));
    // Upsert, not insert: class_schedules has a UNIQUE(class_id, day_of_week,
    // start_time, end_time) constraint, so re-saving a class without changing
    // its schedule would otherwise collide with the still-present old row
    // (the stale-row cleanup below runs after this, not before).
    const { error } = await supabase
      .from('class_schedules')
      .upsert(rows, { onConflict: 'class_id,day_of_week,start_time,end_time' });
    if (error) throw new Error(`No se pudo guardar el horario de la clase: ${error.message}`);
  }
  return scheduleRows;
}

// Returns the ~22 columns shared between createClass and updateClassFromForm.
// Callers add their specific fields (teacher_id, cover_image, published_at).
export function buildClassColumns(
  formData: FormData,
  { levelId, venueId }: { levelId: number | null; venueId: string | null }
): ClassUpdatePayload {
  const maxSpots     = formData.get('maxSpots') as string | null;
  const bookingModeRaw = formData.get('bookingMode') as string | null;
  const bookingMode: 'none' | 'class' | 'session' =
    bookingModeRaw === 'class' || bookingModeRaw === 'session' ? bookingModeRaw : 'none';
  const policyRaw = formData.get('cancellationPolicy') as string | null;
  const cancellationPolicy: 'flexible' | 'moderada' | 'estricta' =
    policyRaw === 'flexible' || policyRaw === 'estricta' ? policyRaw : 'moderada';
  const reminderRaw = Number(formData.get('reminderHoursBefore'));
  const VALID_REMINDER_HOURS = [1, 2, 4, 12, 24, 48] as const;
  const reminderHoursBefore = (VALID_REMINDER_HOURS as readonly number[]).includes(reminderRaw)
    ? reminderRaw
    : 24;
  const footwearParsed      = parseJsonStringArray(formData.get('footwear'));
  const prerequisitesParsed = parseJsonStringArray(formData.get('prerequisites'));
  const toBringParsed       = parseJsonStringArray(formData.get('toBring'));

  return {
    type:              formData.get('type') as ClassType,
    title:             formData.get('title') as string,
    // Si el formulario envió el campo 'slug' (incluso vacío), se incluye en el payload
    // para que el trigger de slug de la clase (BEFORE INSERT OR UPDATE OF slug) evalúe
    // si cambió (un valor vacío le pide al trigger que regenere del título actual).
    // Si el FormData no contiene 'slug' (null), se omite para no disparar el trigger.
    ...(formData.get('slug') !== null && { slug: (formData.get('slug') as string).trim() }),
    level_id:          levelId,
    venue_id:          venueId,
    short_description: (formData.get('shortDesc') as string) || null,
    full_description:  (formData.get('fullDesc') as string) || null,
    recurrence:        (formData.get('recurrence') as string) || 'mensual',
    start_date:        (formData.get('startDate') as string) || null,
    end_date:          (formData.get('endDate') as string) || null,
    price_type:        formData.get('priceType') as PriceType,
    price:             parseFloat(formData.get('price') as string) || 0,
    offer_price:       formData.get('offerPrice') ? parseFloat(formData.get('offerPrice') as string) : null,
    currency:          (formData.get('currency') as string) || 'PEN',
    max_spots:         maxSpots ? parseInt(maxSpots) : null,
    // Con reservas activas available_spots lo mantiene la base de datos (triggers de classes y
    // bookings, migración 84): reiniciarlo en cada edición borraría las reservas ya hechas.
    ...(bookingMode === 'none' && { available_spots: maxSpots ? parseInt(maxSpots) : null }),
    booking_mode:      bookingMode,
    cancellation_policy: cancellationPolicy,
    reminder_hours_before: reminderHoursBefore,
    modality:          formData.get('modality') as Modality,
    platform:          (formData.get('platform') as string) || null,
    footwear:          footwearParsed.ok ? footwearParsed.values : [],
    requirements:      prerequisitesParsed.ok ? prerequisitesParsed.values : [],
    clothing:          (formData.get('clothing') as string) || null,
    age_group:         (formData.get('ageGroup') as string) || null,
    to_bring:          toBringParsed.ok ? toBringParsed.values : [],
    contact_mode:      ((formData.get('contactMode') as string) || 'whatsapp') as 'whatsapp' | 'instagram' | 'both',
    status:            formData.get('status') as ClassStatus,
  };
}

/** Formats today's date in YYYY-MM-DD format under the America/Lima timezone (UTC-5). */
export function getTodayLima(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(now);
}

export interface ExpirableSlot {
  days?: string[];
  day_of_week?: number;
  dayOfWeek?: number;
  startTime?: string;
  endTime?: string;
  start_time?: string;
  end_time?: string;
}

export interface ExpirableClass {
  endDate?: string | null;
  timeSlots?: readonly ExpirableSlot[] | null;
  class_schedules?: readonly ExpirableSlot[] | null;
}

function slotAppliesToEndDate(slot: ExpirableSlot, endDate: string): boolean {
  const targetDay = isoWeekday(endDate);
  const rawDay = slot.day_of_week ?? slot.dayOfWeek;
  if (typeof rawDay === 'number') return rawDay === targetDay;
  if (slot.days && slot.days.length > 0) {
    return slot.days.some(day => DAY_MAP[day] === targetDay);
  }
  return true;
}

/**
 * Returns true if the class has a defined endDate that has already passed in America/Lima.
 * Handles overnight schedules (`endTime < startTime`) so a class ending at e.g. 03:00 on
 * `endDate + 1` stays active until 03:00 Lima rather than expiring at midnight.
 */
export function isClassExpired(
  cls: ExpirableClass,
  today?: string,
  now?: Date,
): boolean {
  if (!cls.endDate) return false;
  const effectiveNow = now ?? new Date();
  const effectiveToday = today ?? getTodayLima(effectiveNow);
  if (cls.endDate >= effectiveToday) return false;

  // Solo si `endDate` fue ayer respecto a `effectiveToday` puede seguir vigente un horario
  // con cruce de medianoche (endTime < startTime).
  if (addDays(cls.endDate, 1) !== effectiveToday) return true;

  const slots = cls.timeSlots ?? cls.class_schedules;
  if (!slots?.length) return true;

  const overnightSlots = slots.filter(slot => {
    const startTime = (slot.startTime ?? slot.start_time)?.slice(0, 5);
    const endTime = (slot.endTime ?? slot.end_time)?.slice(0, 5);
    return Boolean(
      startTime &&
      endTime &&
      endTime < startTime &&
      slotAppliesToEndDate(slot, cls.endDate!),
    );
  });

  if (overnightSlots.length === 0) return true;

  // Sigue activa mientras algún bloque nocturno del día `endDate` no haya terminado aún.
  return overnightSlots.every(slot => {
    const startTime = (slot.startTime ?? slot.start_time)!.slice(0, 5);
    const endTime = (slot.endTime ?? slot.end_time)!.slice(0, 5);
    return hasClassEndedLima(cls.endDate!, endTime, startTime, effectiveToday, now ?? (today === undefined ? effectiveNow : undefined));
  });
}

/**
 * Returns true if the class is published and has not expired (either no endDate or endDate >= today).
 */
export function isClassActive(
  cls: ExpirableClass & { status: string },
  today?: string,
  now?: Date,
): boolean {
  return cls.status === 'published' && !isClassExpired(cls, today, now);
}

