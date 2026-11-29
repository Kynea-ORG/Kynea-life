'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { safeRevalidateTag } from '@/lib/cache';
import { checkClassEditGuard, deleteBlockedReason, GUARD_MESSAGES, loadBookingStats, translateGuardError } from '@/lib/bookings/guards';
import { createClient } from '@/lib/supabase/server';
import { assertRole } from '@/lib/auth/assertRole';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { hasFeatureFlag } from '@/lib/flags/server';
import { lookupLevelId, lookupStyleId } from '@/lib/catalog/lookups';
import {
  findOrCreateVenue, venueNeedsUpdate, insertClassStyles, insertClassSchedules, buildClassColumns, getTodayLima,
} from './helpers';
import { parseSeriesMonths } from './series';
import { createSeriesCopies } from './seriesCopies';
import { syncClassAccess, fetchClassAccessLink, copyClassAccess } from './classAccess';
import { generateClassSessions } from '@/lib/bookings/sessions';
import {
  validateForPublish, formDataToValidationInput, dbRowToValidationInput, parsePublishError,
} from './validation';
import { assertPublishAllowed } from './publishGuard';
import { CLASS_SELECT } from './queries';
import type { FormSlot, ClassUpdatePayload, DbClassRow, ClassActionResult } from './types';
import { classCreationRateLimiter, checkRateLimit } from '@/lib/ratelimit';

export async function createClass(formData: FormData): Promise<ClassActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  await assertRole(supabase, user.id, ['profesor', 'academia']);

  const { success } = await checkRateLimit(classCreationRateLimiter, user.id);
  if (!success) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: 'Has alcanzado el límite de creación de clases por hoy (máx. 20 por día). Por favor intenta mañana.',
      },
    };
  }

  const [isSuperuser, bookingsEnabled] = await Promise.all([
    isSuperuserModeActive(),
    hasFeatureFlag('bookings'),
  ]);

  if (formData.get('status') === 'published') {
    const validationInput = formDataToValidationInput(formData);
    if (!bookingsEnabled) validationInput.bookingMode = 'none';
    const result = validateForPublish(validationInput);
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Completa los campos obligatorios antes de publicar.',
          errors: result.errors,
        },
      };
    }
  }

  let targetTeacherId: string | null = user.id;
  let externalOrganizerName: string | null = null;
  let externalInfoUrl: string | null = null;
  let externalWhatsapp: string | null = null;
  let externalInstagram: string | null = null;

  if (isSuperuser) {
    const superuserMode = ((formData.get('superuserMode') as string) || 'assigned').trim();
    if (superuserMode === 'external') {
      const orgName = ((formData.get('externalOrganizerName') as string) || '').trim();
      const infoUrl = ((formData.get('externalInfoUrl') as string) || '').trim();
      const extWa   = ((formData.get('externalWhatsapp') as string) || '').trim();
      const extIg   = ((formData.get('externalInstagram') as string) || '').trim();
      if (!orgName) {
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: 'Ingresa el nombre del organizador externo.',
            errors: [{ field: 'externalOrganizerName', message: 'Ingresa el nombre del organizador externo.' }],
          },
        };
      }
      targetTeacherId = null;
      externalOrganizerName = orgName;
      externalInfoUrl = infoUrl || null;
      externalWhatsapp = extWa || null;
      externalInstagram = extIg || null;
    } else {
      const assignedId = ((formData.get('assignedTeacherId') as string) || '').trim();
      if (!assignedId) {
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: 'Selecciona el profesor o academia al que se le asignará la clase.',
            errors: [{ field: 'assignedTeacherId', message: 'Selecciona el profesor o academia al que se le asignará la clase.' }],
          },
        };
      }
      targetTeacherId = assignedId;
    }
  }

  const styleName = formData.get('style')    as string;
  const levelName = formData.get('level')    as string;
  const modality  = formData.get('modality') as string;
  const city      = formData.get('city')     as string;
  const district  = formData.get('district') as string;
  const country   = (formData.get('country') as string) || undefined;
  const address   = formData.get('address')  as string;
  const reference = formData.get('reference') as string;
  const timeSlots = formData.get('timeSlots') as string;
  const placeId   = (formData.get('placeId') as string) || null;
  const lat       = parseFloat(formData.get('lat') as string) || null;
  const lng       = parseFloat(formData.get('lng') as string) || null;

  const isPresencial = modality !== 'Online';

  const [levelId, styleId] = await Promise.all([
    lookupLevelId(supabase, levelName),
    lookupStyleId(supabase, styleName),
  ]);

  let venueId: string | null = null;
  if (isPresencial && address) {
    // No fallback to `address` here: the detail page shows venue name and
    // address as separate lines, so defaulting an unnamed venue's name to
    // its own address made that block print the address twice.
    const venueName = (formData.get('venueName') as string) || '';
    venueId = await findOrCreateVenue(supabase, targetTeacherId, {
      name: venueName, address, reference, city, district, country, placeId, lat, lng, uploaderId: user.id,
    });
  }

  const cols = buildClassColumns(formData, { levelId, venueId });
  // Sin flag 'bookings' o para organizadores externos nunca se habilitan reservas en Kynea.
  if (!bookingsEnabled || (isSuperuser && externalOrganizerName)) {
    cols.booking_mode = 'none';
  }

  if (cols.status === 'published' && targetTeacherId !== null) {
    try {
      await assertPublishAllowed(supabase, targetTeacherId, cols.contact_mode ?? 'whatsapp');
    } catch (err) {
      const parsed = parsePublishError(err);
      if (parsed) return { ok: false, error: parsed };
      return { ok: false, error: { code: 'VALIDATION', message: err instanceof Error ? err.message : 'Error al verificar publicación' } };
    }
  }

  const { data: newClass, error } = await supabase
    .from('classes')
    .insert({
      ...cols,
      teacher_id:    targetTeacherId,
      ...(isSuperuser && {
        created_by_superuser: true,
        external_organizer_name: externalOrganizerName,
        external_info_url: externalInfoUrl,
        external_whatsapp: externalWhatsapp,
        external_instagram: externalInstagram,
      }),
      cover_image:   formData.get('coverImage') || null,
      cover_image_position: (formData.get('coverImagePosition') as string) || '50% 50%',
      cover_image_zoom: formData.get('coverImageZoom') ? parseFloat(formData.get('coverImageZoom') as string) : 1,
      published_at:  cols.status === 'published' ? new Date().toISOString() : null,
    })
    .select('id')
    .single();

  if (error || !newClass) {
    console.error('[createClass]', error?.code, error?.message);
    return { ok: false, error: { code: 'VALIDATION', message: error?.message ?? 'Error al crear clase' } };
  }

  const classId = newClass.id;
  const slots: FormSlot[] = timeSlots ? JSON.parse(timeSlots) : [];
  try {
    await Promise.all([
      insertClassStyles(supabase, classId, styleId),
      insertClassSchedules(supabase, classId, slots, cols.start_date),
      isPresencial ? Promise.resolve() : syncClassAccess(supabase, classId, formData.get('accessLink') as string | null),
    ]);
  } catch {
    // Roll back the orphaned class row rather than leaving a published/draft
    // class with no style or schedule attached.
    await supabase.from('classes').delete().eq('id', classId);
    return { ok: false, error: { code: 'VALIDATION', message: 'Error al asociar horarios a la clase' } };
  }

  // Clases "por fecha": crea las fechas reservables a partir del horario semanal.
  if (cols.booking_mode === 'session') await generateClassSessions(supabase, classId);

  // Copias mensuales (serie): una por mes marcado en el calendario del wizard, en borrador.
  // Solo al crear una clase Mensual. No pasan por el rate limit: se cuenta 1 por createClass.
  // Si la original sale publicada, las copias se programan para publicarse solas 14 días antes.
  const seriesMonths = cols.recurrence === 'mensual'
    ? parseSeriesMonths(formData.get('seriesMonths') as string | null, getTodayLima(), cols.start_date ?? '')
    : [];
  let seriesCopies = 0;
  if (seriesMonths.length > 0) {
    const series = await createSeriesCopies(supabase, {
      originalId: classId,
      teacherId: targetTeacherId,
      months: seriesMonths,
      autoPublish: cols.status === 'published',
    });
    if (!series.ok) {
      // Todo o nada: sin las copias que el profesor pidió, no dejamos una original a medias.
      await supabase.from('classes').delete().eq('id', classId);
      return { ok: false, error: { code: 'VALIDATION', message: series.message } };
    }
    seriesCopies = series.createdIds.length;
    if (cols.booking_mode === 'session') {
      for (const copyId of series.createdIds) await generateClassSessions(supabase, copyId);
    }
  }

  revalidatePath('/dashboard/mis-clases');
  revalidatePath('/clases');
  revalidatePath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');

  const params = new URLSearchParams();
  if (cols.status === 'published') params.set('published', '1');
  if (seriesCopies > 0) params.set('series', String(seriesCopies));
  const query = params.toString();
  redirect(query ? `/dashboard/mis-clases?${query}` : '/dashboard/mis-clases');
}

export async function updateClass(classId: string, updates: ClassUpdatePayload): Promise<ClassActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  const payload: ClassUpdatePayload = { ...updates };
  if (payload.booking_mode && payload.booking_mode !== 'none' && !(await hasFeatureFlag('bookings'))) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: 'Las reservas en Kynea no están habilitadas para tu cuenta.',
      },
    };
  }
  let publishedBookingMode: string | null = null;

  // Despublicar o archivar una clase con reservas activas requiere cancelarlas primero.
  if (payload.status === 'draft' || payload.status === 'archived') {
    const stats = await loadBookingStats(supabase, classId);
    if (stats.active > 0) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Esta clase tiene reservas activas: cancélalas antes de archivarla o pasarla a borrador.',
        },
      };
    }
  }

  // Publish strictness parity (Addition B): the list-view "Publicar"/"Activar"
  // path bypasses the wizard's form entirely, so it must independently fetch
  // the stored row + schedules and run the SAME validate+guard pipeline the
  // wizard runs. Non-published transitions (draft/archived) stay permissive.
  if (payload.status === 'published') {
    let rowQuery = supabase
      .from('classes')
      .select(CLASS_SELECT)
      .eq('id', classId);
    if (!isSuperuser) rowQuery = rowQuery.eq('teacher_id', user.id);
    const { data: row } = await rowQuery.single();

    if (!row) return { ok: false, error: { code: 'VALIDATION', message: 'Clase no encontrada' } };

    const typedRow = row as unknown as DbClassRow;
    publishedBookingMode = typedRow.booking_mode ?? null;
    const accessLink = await fetchClassAccessLink(supabase, classId);
    const result = validateForPublish(dbRowToValidationInput(typedRow, typedRow.class_schedules ?? [], accessLink), { isEdit: true });
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Completa los campos obligatorios antes de publicar.',
          errors: result.errors,
        },
      };
    }

    if (typedRow.teacher_id) {
      try {
        await assertPublishAllowed(supabase, typedRow.teacher_id, typedRow.contact_mode ?? 'whatsapp');
      } catch (err) {
        const parsed = parsePublishError(err);
        if (parsed) return { ok: false, error: parsed };
        return { ok: false, error: { code: 'VALIDATION', message: err instanceof Error ? err.message : 'Error al verificar publicación' } };
      }
    }

    if (!payload.published_at) payload.published_at = new Date().toISOString();
  }

  let updateQuery = supabase
    .from('classes')
    .update(payload)
    .eq('id', classId);
  if (!isSuperuser) updateQuery = updateQuery.eq('teacher_id', user.id);
  const { error } = await updateQuery;

  if (error) return { ok: false, error: { code: 'VALIDATION', message: translateGuardError(error.message) ?? error.message } };

  // Si se publicó una clase "por fecha" desde la lista, asegura sus fechas reservables de inmediato.
  if (payload.status === 'published' && (payload.booking_mode ?? publishedBookingMode) === 'session') {
    await generateClassSessions(supabase, classId);
  }

  revalidatePath('/dashboard/mis-clases');
  revalidatePath(`/clases/${classId}`);
  revalidatePath('/clases');
  revalidatePath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  return { ok: true, classId };
}

export async function deleteClass(classId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  // Borrar una clase borraría en cascada las reservas de los alumnos: se bloquea si las tiene.
  const blocked = deleteBlockedReason(await loadBookingStats(supabase, classId));
  if (blocked) return { ok: false, message: blocked };

  let deleteQuery = supabase
    .from('classes')
    .delete()
    .eq('id', classId);
  if (!isSuperuser) deleteQuery = deleteQuery.eq('teacher_id', user.id);
  const { error } = await deleteQuery;

  if (error) {
    if (error.code === '23503' || error.message.includes('bookings_')) {
      return {
        ok: false,
        message: 'Esta clase tiene historial de reservas y no se puede eliminar. Mejor archívala para ocultarla.',
      };
    }
    throw new Error(error.message);
  }

  revalidatePath('/dashboard/mis-clases');
  revalidatePath('/clases');
  revalidatePath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  return { ok: true };
}

export async function duplicateClass(classId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  let origQuery = supabase.from('classes').select('*').eq('id', classId);
  if (!isSuperuser) origQuery = origQuery.eq('teacher_id', user.id);

  const [originalResult, stylesResult, schedulesResult] = await Promise.all([
    origQuery.single(),
    supabase.from('class_styles').select('style_id, is_main').eq('class_id', classId),
    supabase.from('class_schedules').select('day_of_week, start_time, end_time').eq('class_id', classId),
  ]);

  if (originalResult.error || !originalResult.data) throw new Error('Clase no encontrada');

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, created_at, published_at, views_count, contacts_count, saved_count, slug, updated_at, ...rest } = originalResult.data;

  if (rest.booking_mode && rest.booking_mode !== 'none' && !(await hasFeatureFlag('bookings'))) {
    rest.booking_mode = 'none';
  }

  const { data: newClass, error: insertError } = await supabase
    .from('classes')
    .insert({ ...rest, title: `${originalResult.data.title} (copia)`, status: 'draft' })
    .select('id')
    .single();

  if (insertError || !newClass) throw new Error(insertError?.message ?? 'Error al duplicar');

  const newClassId = newClass.id;
  await copyClassAccess(supabase, classId, newClassId);
  const styleRows  = (stylesResult.data ?? []).map(s => ({ ...s, class_id: newClassId }));
  const schedRows  = (schedulesResult.data ?? []).map(s => ({ ...s, class_id: newClassId }));

  await Promise.all([
    styleRows.length  ? supabase.from('class_styles').insert(styleRows)   : Promise.resolve(),
    schedRows.length  ? supabase.from('class_schedules').insert(schedRows) : Promise.resolve(),
  ]);

  // Las fechas reservables se generan a partir del horario, así que van después de copiarlo.
  if (rest.booking_mode === 'session') await generateClassSessions(supabase, newClassId);

  revalidatePath('/dashboard/mis-clases');
}

// Una copia de serie en borrador deja de publicarse sola (el profesor la publicará a mano o la borrará).
export async function cancelAutoPublish(classId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  let cancelQuery = supabase
    .from('classes')
    .update({ auto_publish_at: null })
    .eq('id', classId);
  if (!isSuperuser) cancelQuery = cancelQuery.eq('teacher_id', user.id);
  const { error } = await cancelQuery;
  if (error) throw new Error(error.message);

  revalidatePath('/dashboard/mis-clases');
}

export async function updateClassFromForm(classId: string, formData: FormData): Promise<ClassActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const [isSuperuser, bookingsEnabled] = await Promise.all([
    isSuperuserModeActive(),
    hasFeatureFlag('bookings'),
  ]);

  if (formData.get('status') === 'published') {
    const result = validateForPublish(formDataToValidationInput(formData), { isEdit: true });
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Completa los campos obligatorios antes de publicar.',
          errors: result.errors,
        },
      };
    }
  }

  const styleName  = formData.get('style')     as string;
  const levelName  = formData.get('level')     as string;
  const modality   = formData.get('modality')  as string;
  const city       = formData.get('city')      as string;
  const district   = formData.get('district')  as string;
  const country    = (formData.get('country') as string) || undefined;
  const address    = formData.get('address')   as string;
  const reference  = formData.get('reference') as string;
  const timeSlots  = formData.get('timeSlots') as string;
  const coverImage = formData.get('coverImage') as string | null;
  const placeId    = (formData.get('placeId') as string) || null;
  const lat        = parseFloat(formData.get('lat') as string) || null;
  const lng        = parseFloat(formData.get('lng') as string) || null;

  let existingQuery = supabase
    .from('classes')
    .select('teacher_id, venue_id, booking_mode, venues(place_id, address, name, city, district, country_code)')
    .eq('id', classId);
  if (!isSuperuser) existingQuery = existingQuery.eq('teacher_id', user.id);
  const { data: existing } = await existingQuery.single();

  if (!existing) return { ok: false, error: { code: 'VALIDATION', message: 'Clase no encontrada' } };

  let targetTeacherId: string | null = existing.teacher_id ?? user.id;
  let externalOrganizerName: string | null = null;
  let externalInfoUrl: string | null = null;
  let externalWhatsapp: string | null = null;
  let externalInstagram: string | null = null;

  if (isSuperuser && formData.get('superuserMode')) {
    const superuserMode = ((formData.get('superuserMode') as string) || 'assigned').trim();
    if (superuserMode === 'external') {
      const orgName = ((formData.get('externalOrganizerName') as string) || '').trim();
      const infoUrl = ((formData.get('externalInfoUrl') as string) || '').trim();
      const extWa   = ((formData.get('externalWhatsapp') as string) || '').trim();
      const extIg   = ((formData.get('externalInstagram') as string) || '').trim();
      if (!orgName) {
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: 'Ingresa el nombre del organizador externo.',
            errors: [{ field: 'externalOrganizerName', message: 'Ingresa el nombre del organizador externo.' }],
          },
        };
      }
      targetTeacherId = null;
      externalOrganizerName = orgName;
      externalInfoUrl = infoUrl || null;
      externalWhatsapp = extWa || null;
      externalInstagram = extIg || null;
    } else {
      const assignedId = ((formData.get('assignedTeacherId') as string) || '').trim();
      if (!assignedId) {
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: 'Selecciona el profesor o academia al que se le asignará la clase.',
            errors: [{ field: 'assignedTeacherId', message: 'Selecciona el profesor o academia al que se le asignará la clase.' }],
          },
        };
      }
      targetTeacherId = assignedId;
      externalOrganizerName = null;
      externalInfoUrl = null;
      externalWhatsapp = null;
      externalInstagram = null;
    }
  }

  const isPresencial = modality !== 'Online';

  const [levelId, styleId] = await Promise.all([
    lookupLevelId(supabase, levelName),
    lookupStyleId(supabase, styleName),
  ]);

  // `venues` is a to-one FK relation, but PostgREST types it as an array when
  // inferred loosely — normalize before reading.
  const currentVenueRaw = existing.venues as { place_id: string | null; address: string | null; name: string | null; city: string | null; district: string | null; country_code: string | null } | Array<{ place_id: string | null; address: string | null; name: string | null; city: string | null; district: string | null; country_code: string | null }> | null;
  const currentVenue = Array.isArray(currentVenueRaw) ? (currentVenueRaw[0] ?? null) : currentVenueRaw;

  let venueId: string | null = existing.venue_id ?? null;
  if (isPresencial && address) {
    // See createClass: no fallback to `address` — an unnamed venue should
    // stay unnamed, not silently mirror the address into the name field.
    const venueName = (formData.get('venueName') as string) || '';
    if (venueNeedsUpdate(currentVenue, { placeId, address, name: venueName, city, district, country })) {
      const newVenueId = await findOrCreateVenue(supabase, targetTeacherId, {
        name: venueName, address, reference, city, district, country, placeId, lat, lng, uploaderId: user.id,
      });
      if (newVenueId) venueId = newVenueId;
    }
  } else if (!isPresencial) {
    venueId = null;
  }

  const cols = buildClassColumns(formData, { levelId, venueId });
  // Sin flag 'bookings' no se puede activar ni modificar la configuración de reservas;
  // se preserva el modo existente para no bloquear ediciones de clases con reservas previas.
  if (!bookingsEnabled) {
    cols.booking_mode = (existing.booking_mode as 'none' | 'class' | 'session' | null) ?? 'none';
    delete cols.cancellation_policy;
    delete cols.reminder_hours_before;
  }
  // Una clase de organizador externo nunca acepta reservas en Kynea.
  if (isSuperuser && externalOrganizerName) {
    cols.booking_mode = 'none';
  }

  // Con reservas hechas no se puede cambiar el modo ni bajar los cupos por debajo de lo reservado,
  // ni archivar/despublicar mientras existan reservas activas.
  // Se revisa ANTES de reescribir estilos y horarios para no dejar un guardado a medias.
  const bookingStats = await loadBookingStats(supabase, classId);
  if ((cols.status === 'draft' || cols.status === 'archived') && bookingStats.active > 0) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: 'Esta clase tiene reservas activas: cancélalas antes de archivarla o pasarla a borrador.',
      },
    };
  }
  const guard = checkClassEditGuard({
    currentMode: (existing.booking_mode as 'none' | 'class' | 'session' | null) ?? 'none',
    newMode: cols.booking_mode ?? 'none',
    newMaxSpots: cols.max_spots ?? null,
    stats: bookingStats,
  });
  if (!guard.ok) return { ok: false, error: { code: 'VALIDATION', message: GUARD_MESSAGES[guard.code] } };

  const updates: ClassUpdatePayload = {
    ...cols,
    ...(isSuperuser && formData.get('superuserMode') && {
      teacher_id: targetTeacherId,
      external_organizer_name: externalOrganizerName,
      external_info_url: externalInfoUrl,
      external_whatsapp: externalWhatsapp,
      external_instagram: externalInstagram,
    }),
  };

  if (cols.status === 'published' && targetTeacherId !== null) {
    try {
      await assertPublishAllowed(supabase, targetTeacherId, cols.contact_mode ?? 'whatsapp');
    } catch (err) {
      const parsed = parsePublishError(err);
      if (parsed) return { ok: false, error: parsed };
      return { ok: false, error: { code: 'VALIDATION', message: err instanceof Error ? err.message : 'Error al verificar publicación' } };
    }
  }

  if (coverImage) {
    updates.cover_image = coverImage;
    updates.cover_image_position = (formData.get('coverImagePosition') as string) || '50% 50%';
    updates.cover_image_zoom = formData.get('coverImageZoom') ? parseFloat(formData.get('coverImageZoom') as string) : 1;
  }
  if (cols.status === 'published') updates.published_at = new Date().toISOString();

  // Style/schedule writes run BEFORE the `classes` update, not after: they're
  // the step most likely to fail (e.g. a UNIQUE violation from overlapping
  // slots), and doing the riskier work first means a failure here leaves the
  // `classes` row completely untouched — no partial save, nothing to roll
  // back. (createClass has an explicit rollback for the same reason; here we
  // just avoid ever needing one.)

  // Capture the old rows' ids before writing the new ones, so if the new
  // insert fails we throw with the previous style/schedule still intact
  // instead of losing them to a delete that already committed.
  const [{ data: oldStyleRows }, { data: oldScheduleRows }] = await Promise.all([
    supabase.from('class_styles').select('style_id').eq('class_id', classId),
    supabase.from('class_schedules').select('id, day_of_week, start_time, end_time').eq('class_id', classId),
  ]);

  const slots: FormSlot[] = timeSlots ? JSON.parse(timeSlots) : [];
  let newScheduleKeys: { day_of_week: number; start_time: string; end_time: string }[] = [];
  try {
    [, newScheduleKeys] = await Promise.all([
      insertClassStyles(supabase, classId, styleId),
      insertClassSchedules(supabase, classId, slots, cols.start_date),
      // Presencial: sin enlace (borra el que hubiera). Online: guarda el del formulario.
      syncClassAccess(supabase, classId, isPresencial ? null : (formData.get('accessLink') as string | null)),
    ]);
  } catch (err) {
    console.error('[updateClassFromForm:styles_schedules]', err);
    return {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: err instanceof Error ? err.message : 'Error al actualizar estilos u horarios de la clase',
      },
    };
  }

  // insertClassStyles/insertClassSchedules upsert on their unique columns, so
  // a row matching a still-current style/slot was updated in place, not
  // duplicated — only truly stale rows from before this edit need deleting.
  // class_styles has no surrogate id (PK is the composite class_id+style_id),
  // so stale rows are deleted by that composite key, not by an `id` column.
  const oldStyleIds = (oldStyleRows ?? []).filter(r => r.style_id !== styleId).map(r => r.style_id);
  // Postgres `time` columns round-trip through PostgREST as "HH:MM:SS", but
  // the client only ever sends "HH:MM" — comparing the raw strings meant an
  // unchanged slot's key never matched its own DB row, so every save deleted
  // the schedule it had just (re)written. Truncate both sides to "HH:MM".
  const scheduleKey = (day: number, start: string, end: string) => `${day}|${start.slice(0, 5)}|${end.slice(0, 5)}`;
  const newScheduleKeySet = new Set(newScheduleKeys.map(k => scheduleKey(k.day_of_week, k.start_time, k.end_time)));
  const oldScheduleIds = (oldScheduleRows ?? [])
    .filter(r => !newScheduleKeySet.has(scheduleKey(r.day_of_week, r.start_time, r.end_time)))
    .map(r => r.id);
  await Promise.all([
    oldStyleIds.length ? supabase.from('class_styles').delete().eq('class_id', classId).in('style_id', oldStyleIds) : Promise.resolve(),
    oldScheduleIds.length ? supabase.from('class_schedules').delete().in('id', oldScheduleIds) : Promise.resolve(),
  ]);

  let updateQuery = supabase
    .from('classes')
    .update(updates)
    .eq('id', classId);
  if (!isSuperuser) updateQuery = updateQuery.eq('teacher_id', user.id);
  const { error } = await updateQuery;

  if (error) {
    console.error('[updateClassFromForm]', error.message);
    return { ok: false, error: { code: 'VALIDATION', message: translateGuardError(error.message) ?? error.message } };
  }

  // Clases "por fecha": (re)genera las fechas con el horario y el cupo recién guardados.
  if (cols.booking_mode === 'session') await generateClassSessions(supabase, classId);

  revalidatePath('/dashboard/mis-clases');
  revalidatePath(`/clases/${classId}`);
  revalidatePath('/clases');
  revalidatePath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  redirect(cols.status === 'published' ? '/dashboard/mis-clases?published=1' : '/dashboard/mis-clases');
}
