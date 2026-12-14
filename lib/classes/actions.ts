'use server';
import { redirect } from 'next/navigation';
import { localizePath } from '@/lib/i18n/paths';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { assertRole } from '@/lib/auth/assertRole';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { checkClassEditGuard, loadBookingStats, translateGuardError } from '@/lib/bookings/guards';
import { hasFeatureFlag } from '@/lib/flags/server';
import { lookupLevelId, lookupStyleIds } from '@/lib/catalog/lookups';
import {
  findOrCreateVenue, venueNeedsUpdate, insertClassStyles, insertClassSchedules, buildClassColumns, getTodayLima,
} from './helpers';
import { parseSeriesMonths } from './series';
import { createSeriesCopies } from './seriesCopies';
import { syncClassAccess, fetchClassAccessLink, copyClassAccess } from './classAccess';
import { generateClassSessions } from '@/lib/bookings/sessions';
import {
  validateForPublish, formDataToValidationInput, formDataToMergedValidationInput, dbRowToValidationInput, parsePublishError, extractStylesFromFormData,
} from './validation';
import { buildClassUpdatePayload } from './updatePayload';
import { assertPublishAllowed } from './publishGuard';
import { CLASS_SELECT } from './queries';
import type { FormSlot, ClassUpdatePayload, DbClassRow, ClassActionResult } from './types';
import { classCreationRateLimiter, checkRateLimit } from '@/lib/ratelimit';

export async function createClass(formData: FormData): Promise<ClassActionResult> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);

  const { success } = await checkRateLimit(classCreationRateLimiter, user.id);
  if (!success) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: tServerError('classes.rateLimit', undefined, locale),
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
    const result = validateForPublish(validationInput, { locale });
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: tServerError('classes.completeRequired', undefined, locale),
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
        const msg = tServerError('classes.validation.externalOrganizerNameRequired', undefined, locale);
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: msg,
            errors: [{ field: 'externalOrganizerName', message: msg }],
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
        const msg = tServerError('classes.validation.assignedTeacherRequired', undefined, locale);
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: msg,
            errors: [{ field: 'assignedTeacherId', message: msg }],
          },
        };
      }
      targetTeacherId = assignedId;
    }
  }

  const { styles: submittedStyles, mainStyle: submittedMainStyle } = extractStylesFromFormData(formData);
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

  const [levelId, styleIdMap] = await Promise.all([
    lookupLevelId(supabase, levelName),
    lookupStyleIds(supabase, submittedStyles),
  ]);
  const selectedStyleIds = [...new Set(
    submittedStyles
      .map(name => styleIdMap.get(name))
      .filter((id): id is number => id !== undefined),
  )];
  const mainStyleId = (submittedMainStyle ? styleIdMap.get(submittedMainStyle) : undefined) ?? selectedStyleIds[0] ?? null;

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
      await assertPublishAllowed(supabase, targetTeacherId, cols.contact_mode ?? 'whatsapp', locale);
    } catch (err) {
      const parsed = parsePublishError(err);
      if (parsed) return { ok: false, error: parsed };
      return { ok: false, error: { code: 'VALIDATION', message: err instanceof Error ? err.message : tServerError('classes.verifyPublishError', undefined, locale) } };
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
    return { ok: false, error: { code: 'VALIDATION', message: error?.message ?? tServerError('classes.createError', undefined, locale) } };
  }

  const classId = newClass.id;
  const slots: FormSlot[] = timeSlots ? JSON.parse(timeSlots) : [];
  try {
    await Promise.all([
      insertClassStyles(supabase, classId, selectedStyleIds, mainStyleId),
      insertClassSchedules(supabase, classId, slots, cols.start_date),
      isPresencial ? Promise.resolve() : syncClassAccess(supabase, classId, formData.get('accessLink') as string | null),
    ]);
  } catch {
    // Roll back the orphaned class row rather than leaving a published/draft
    // class with no style or schedule attached.
    await supabase.from('classes').delete().eq('id', classId);
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.attachSchedulesError', undefined, locale) } };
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
      locale,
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

  revalidateLocalizedPath('/dashboard/mis-clases');
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');

  const params = new URLSearchParams();
  if (cols.status === 'published') params.set('published', '1');
  if (seriesCopies > 0) params.set('series', String(seriesCopies));
  const query = params.toString();
  redirect(localizePath(query ? `/dashboard/mis-clases?${query}` : '/dashboard/mis-clases', locale));
}

export async function updateClass(classId: string, updates: ClassUpdatePayload): Promise<ClassActionResult> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  const { payload, invalidStatus } = buildClassUpdatePayload(updates, { isSuperuser });
  if (invalidStatus) {
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.invalidStatus', undefined, locale) } };
  }

  if (payload.booking_mode && payload.booking_mode !== 'none' && !(await hasFeatureFlag('bookings'))) {
    return {
      ok: false,
      error: {
        code: 'VALIDATION',
        message: tServerError('classes.bookingsDisabled', undefined, locale),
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
          message: tServerError('classes.activeBookingsBlock', undefined, locale),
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

    if (!row) return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.classNotFound', undefined, locale) } };

    const typedRow = row as unknown as DbClassRow;
    // Validate the state that will actually be persisted — the stored row with
    // this request's allowed changes applied — not the stale pre-update row.
    const mergedRow = { ...typedRow, ...payload } as DbClassRow;
    publishedBookingMode = typedRow.booking_mode ?? null;
    const accessLink = await fetchClassAccessLink(supabase, classId);
    const result = validateForPublish(
      dbRowToValidationInput(mergedRow, typedRow.class_schedules ?? [], accessLink),
      { isEdit: true, locale },
    );
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: tServerError('classes.completeRequired', undefined, locale),
          errors: result.errors,
        },
      };
    }

    if (mergedRow.teacher_id) {
      try {
        await assertPublishAllowed(supabase, mergedRow.teacher_id, mergedRow.contact_mode ?? 'whatsapp', locale);
      } catch (err) {
        const parsed = parsePublishError(err);
        if (parsed) return { ok: false, error: parsed };
        return { ok: false, error: { code: 'VALIDATION', message: err instanceof Error ? err.message : tServerError('classes.verifyPublishError', undefined, locale) } };
      }
    }

    if (!payload.published_at) payload.published_at = new Date().toISOString();
  }

  let updateQuery = supabase
    .from('classes')
    .update(payload)
    .eq('id', classId);
  if (!isSuperuser) updateQuery = updateQuery.eq('teacher_id', user.id);
  // `.select()` devuelve las filas realmente actualizadas. Sin él PostgREST
  // responde `{ error: null }` aunque RLS o un id inexistente dejen 0 filas, y
  // la UI mostraría un éxito falso (así "Ocultar" podía no persistir nada).
  const { data: updatedRows, error } = await updateQuery.select('id');

  if (error) return { ok: false, error: { code: 'VALIDATION', message: translateGuardError(error.message) ?? error.message } };
  if (!updatedRows?.length) {
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.classNotFoundOrNotAllowed', undefined, locale) } };
  }

  // Si se publicó una clase "por fecha" desde la lista, asegura sus fechas reservables de inmediato.
  if (payload.status === 'published' && (payload.booking_mode ?? publishedBookingMode) === 'session') {
    await generateClassSessions(supabase, classId);
  }

  revalidateLocalizedPath('/dashboard/mis-clases');
  revalidateLocalizedPath(`/clases/${classId}`);
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  return { ok: true, classId };
}

export type DeleteClassErrorCode =
  | 'HAS_ACTIVE_BOOKINGS'
  | 'HAS_BOOKINGS_HISTORY'
  | 'CLASS_NOT_FOUND'
  | 'DELETE_FAILED';

export type DeleteClassResult =
  | { ok: true }
  | { ok: false; code: DeleteClassErrorCode; message: string };

export async function deleteClass(classId: string): Promise<DeleteClassResult> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  // Borrar una clase borraría en cascada las reservas de los alumnos: se bloquea si las tiene.
  const stats = await loadBookingStats(supabase, classId);
  if (stats.active > 0) {
    return {
      ok: false,
      code: 'HAS_ACTIVE_BOOKINGS',
      message: tServerError('classes.deleteActiveBookings', undefined, locale),
    };
  }
  if (stats.total > 0) {
    return {
      ok: false,
      code: 'HAS_BOOKINGS_HISTORY',
      message: tServerError('classes.deleteHasBookingsHistory', undefined, locale),
    };
  }

  let deleteQuery = supabase
    .from('classes')
    .delete()
    .eq('id', classId);
  if (!isSuperuser) deleteQuery = deleteQuery.eq('teacher_id', user.id);
  // Igual que en updateClass: sin `.select()` un DELETE bloqueado por RLS
  // devuelve `{ error: null }` y la acción diría "eliminada" sin haber borrado nada.
  const { data: deletedRows, error } = await deleteQuery.select('id');

  if (error) {
    // 23503 = la FK RESTRICT de bookings.class_id impide borrar una clase con
    // historial; la RLS sí deja ver esas reservas al dueño, pero este camino
    // cubre también el caso en que el pre-chequeo no las vea.
    if (error.code === '23503' || error.message.includes('bookings_')) {
      return {
        ok: false,
        code: 'HAS_BOOKINGS_HISTORY',
        message: tServerError('classes.deleteHasBookingsHistory', undefined, locale),
      };
    }
    console.error('[deleteClass]', error.code, error.message);
    return {
      ok: false,
      code: 'DELETE_FAILED',
      message: tServerError('classes.deleteError', undefined, locale),
    };
  }
  if (!deletedRows?.length) {
    return {
      ok: false,
      code: 'CLASS_NOT_FOUND',
      message: tServerError('classes.classNotFound', undefined, locale),
    };
  }

  revalidateLocalizedPath('/dashboard/mis-clases');
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  return { ok: true };
}

export async function duplicateClass(classId: string): Promise<ClassActionResult> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  let origQuery = supabase.from('classes').select('*').eq('id', classId);
  if (!isSuperuser) origQuery = origQuery.eq('teacher_id', user.id);

  const [originalResult, stylesResult, schedulesResult] = await Promise.all([
    origQuery.single(),
    supabase.from('class_styles').select('style_id, is_main').eq('class_id', classId),
    supabase.from('class_schedules').select('day_of_week, start_time, end_time').eq('class_id', classId),
  ]);

  if (originalResult.error || !originalResult.data) {
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.classNotFound', undefined, locale) } };
  }
  if (stylesResult.error || schedulesResult.error) {
    console.error('[duplicateClass] leer estilos/horarios:', stylesResult.error?.message, schedulesResult.error?.message);
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.duplicateError', undefined, locale) } };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, created_at, published_at, views_count, contacts_count, saved_count, slug, updated_at, ...rest } = originalResult.data;

  if (rest.booking_mode && rest.booking_mode !== 'none' && !(await hasFeatureFlag('bookings'))) {
    rest.booking_mode = 'none';
  }

  const { data: newClass, error: insertError } = await supabase
    .from('classes')
    .insert({ ...rest, title: `${originalResult.data.title} (${tServerError('classes.duplicateSuffix', undefined, locale)})`, status: 'draft' })
    .select('id')
    .single();

  if (insertError || !newClass) {
    console.error('[duplicateClass] crear copia:', insertError?.code, insertError?.message);
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.duplicateError', undefined, locale) } };
  }

  const newClassId = newClass.id;
  await copyClassAccess(supabase, classId, newClassId);
  const styleRows  = (stylesResult.data ?? []).map(s => ({ ...s, class_id: newClassId }));
  const schedRows  = (schedulesResult.data ?? []).map(s => ({ ...s, class_id: newClassId }));

  // PostgREST resuelve con `{ error }` en vez de rechazar: sin revisar cada
  // resultado, un fallo dejaría la copia creada sin estilos ni horarios.
  const [stylesInsert, schedulesInsert] = await Promise.all([
    styleRows.length  ? supabase.from('class_styles').insert(styleRows)   : Promise.resolve({ error: null }),
    schedRows.length  ? supabase.from('class_schedules').insert(schedRows) : Promise.resolve({ error: null }),
  ]);

  if (stylesInsert.error || schedulesInsert.error) {
    console.error('[duplicateClass] copiar estilos/horarios:', stylesInsert.error?.message, schedulesInsert.error?.message);
    // La copia no debe quedar huérfana: borrarla arrastra sus estilos/horarios por FK.
    const { error: rollbackError } = await supabase.from('classes').delete().eq('id', newClassId);
    if (rollbackError) console.error('[duplicateClass] rollback:', rollbackError.code, rollbackError.message);
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.attachSchedulesError', undefined, locale) } };
  }

  // Las fechas reservables se generan a partir del horario, así que van después de copiarlo.
  if (rest.booking_mode === 'session') await generateClassSessions(supabase, newClassId);

  revalidateLocalizedPath('/dashboard/mis-clases');
  return { ok: true, classId: newClassId };
}

// Una copia de serie en borrador deja de publicarse sola (el profesor la publicará a mano o la borrará).
export async function cancelAutoPublish(classId: string) {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const isSuperuser = await isSuperuserModeActive();

  let cancelQuery = supabase
    .from('classes')
    .update({ auto_publish_at: null })
    .eq('id', classId);
  if (!isSuperuser) cancelQuery = cancelQuery.eq('teacher_id', user.id);
  const { error } = await cancelQuery;
  if (error) throw new Error(error.message);

  revalidateLocalizedPath('/dashboard/mis-clases');
}

export async function updateClassFromForm(classId: string, formData: FormData): Promise<ClassActionResult> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);
  const [isSuperuser, bookingsEnabled] = await Promise.all([
    isSuperuserModeActive(),
    hasFeatureFlag('bookings'),
  ]);

  const { styles: submittedStyles, mainStyle: submittedMainStyle } = extractStylesFromFormData(formData);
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
    .select(CLASS_SELECT)
    .eq('id', classId);
  if (!isSuperuser) existingQuery = existingQuery.eq('teacher_id', user.id);
  const { data: existing } = await existingQuery.single();

  if (!existing) return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.classNotFound', undefined, locale) } };

  const storedRow = existing as unknown as DbClassRow;

  // Publish validation runs BEFORE the style/venue lookups below: they can
  // create a venue, and a rejected publish must not leave that side effect
  // behind. It validates the state that will really be persisted — the
  // submitted form plus the stored row for fields this request leaves out.
  if (formData.get('status') === 'published') {
    const result = validateForPublish(formDataToMergedValidationInput(formData, storedRow), { isEdit: true, locale });
    if (!result.ok) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: tServerError('classes.completeRequired', undefined, locale),
          errors: result.errors,
        },
      };
    }
  }

  let targetTeacherId: string | null = storedRow.teacher_id ?? user.id;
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
        const msg = tServerError('classes.validation.externalOrganizerNameRequired', undefined, locale);
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: msg,
            errors: [{ field: 'externalOrganizerName', message: msg }],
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
        const msg = tServerError('classes.validation.assignedTeacherRequired', undefined, locale);
        return {
          ok: false,
          error: {
            code: 'VALIDATION',
            message: msg,
            errors: [{ field: 'assignedTeacherId', message: msg }],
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

  const [{ data: oldStyleRows }, { data: oldScheduleRows }] = await Promise.all([
    supabase.from('class_styles').select('style_id, is_main, dance_styles(name, deleted_at)').eq('class_id', classId),
    supabase.from('class_schedules').select('id, day_of_week, start_time, end_time').eq('class_id', classId),
  ]);

  const preservedStyleNames = new Set<string>();
  for (const r of oldStyleRows ?? []) {
    const ds = Array.isArray(r.dance_styles) ? r.dance_styles[0] : r.dance_styles;
    if (ds?.name) preservedStyleNames.add(ds.name);
  }

  const [levelId, styleIdMap] = await Promise.all([
    lookupLevelId(supabase, levelName),
    lookupStyleIds(supabase, submittedStyles, { preservedNames: preservedStyleNames }),
  ]);
  const selectedStyleIds = [...new Set(
    submittedStyles
      .map(name => styleIdMap.get(name))
      .filter((id): id is number => id !== undefined),
  )];
  const selectedStyleIdSet = new Set(selectedStyleIds);
  const mainStyleId = (submittedMainStyle ? styleIdMap.get(submittedMainStyle) : undefined) ?? selectedStyleIds[0] ?? null;
  const oldMainRow = (oldStyleRows ?? []).find(r => r.is_main);

  // CLASS_SELECT aliases the venue relation as `venue` (to-one FK).
  const currentVenue = storedRow.venue;

  let venueId: string | null = storedRow.venue_id ?? null;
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
    cols.booking_mode = (storedRow.booking_mode as 'none' | 'class' | 'session' | null) ?? 'none';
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
        message: tServerError('classes.activeBookingsBlock', undefined, locale),
      },
    };
  }
  const guard = checkClassEditGuard({
    currentMode: (storedRow.booking_mode as 'none' | 'class' | 'session' | null) ?? 'none',
    newMode: cols.booking_mode ?? 'none',
    newMaxSpots: cols.max_spots ?? null,
    stats: bookingStats,
  });
  if (!guard.ok) {
    const key = guard.code === 'CAPACITY_BELOW_BOOKINGS' ? 'classes.guardCapacityBelow' : 'classes.guardActiveBookings';
    return { ok: false, error: { code: 'VALIDATION', message: tServerError(key, undefined, locale) } };
  }

  const { payload: updates, invalidStatus } = buildClassUpdatePayload({
    ...cols,
    ...(isSuperuser && formData.get('superuserMode') && {
      teacher_id: targetTeacherId,
      external_organizer_name: externalOrganizerName,
      external_info_url: externalInfoUrl,
      external_whatsapp: externalWhatsapp,
      external_instagram: externalInstagram,
    }),
  }, { isSuperuser });
  if (invalidStatus) {
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.invalidStatus', undefined, locale) } };
  }

  if (cols.status === 'published' && targetTeacherId !== null) {
    try {
      await assertPublishAllowed(supabase, targetTeacherId, cols.contact_mode ?? 'whatsapp', locale);
    } catch (err) {
      const parsed = parsePublishError(err);
      if (parsed) return { ok: false, error: parsed };
      return { ok: false, error: { code: 'VALIDATION', message: err instanceof Error ? err.message : tServerError('classes.verifyPublishError', undefined, locale) } };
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

  const slots: FormSlot[] = timeSlots ? JSON.parse(timeSlots) : [];
  let newScheduleKeys: { day_of_week: number; start_time: string; end_time: string }[] = [];
  try {
    // Bajar is_main en el principal anterior ANTES de subir el nuevo para no
    // violar el índice único parcial class_styles_one_main_per_class_idx.
    if (mainStyleId !== null && oldMainRow && oldMainRow.style_id !== mainStyleId) {
      const { error: demoteError } = await supabase
        .from('class_styles')
        .update({ is_main: false })
        .eq('class_id', classId)
        .eq('style_id', oldMainRow.style_id);
      if (demoteError) {
        throw new Error(`No se pudo actualizar el estilo principal: ${demoteError.message}`);
      }
    }
    [, newScheduleKeys] = await Promise.all([
      insertClassStyles(supabase, classId, selectedStyleIds, mainStyleId),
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
        message: err instanceof Error ? err.message : tServerError('classes.attachSchedulesError', undefined, locale),
      },
    };
  }

  // insertClassStyles/insertClassSchedules upsert on their unique columns, so
  // a row matching a still-current style/slot was updated in place, not
  // duplicated — only truly stale rows from before this edit need deleting.
  // class_styles has no surrogate id (PK is the composite class_id+style_id),
  // so stale rows are deleted by that composite key, not by an `id` column.
  // Se preservan estilos archivados (dance_styles.deleted_at) para no perderlos
  // silenciosamente al editar otros campos o estilos activos.
  const oldStyleIds = selectedStyleIds.length > 0
    ? (oldStyleRows ?? [])
        .filter(r => {
          const ds = Array.isArray(r.dance_styles) ? r.dance_styles[0] : r.dance_styles;
          const isSoftDeleted = Boolean(ds?.deleted_at);
          return !isSoftDeleted && !selectedStyleIdSet.has(r.style_id);
        })
        .map(r => r.style_id)
    : [];
  // Postgres `time` columns round-trip through PostgREST as "HH:MM:SS", but
  // the client only ever sends "HH:MM" — comparing the raw strings meant an
  // unchanged slot's key never matched its own DB row, so every save deleted
  // the schedule it had just (re)written. Truncate both sides to "HH:MM".
  const scheduleKey = (day: number, start: string, end: string) => `${day}|${start.slice(0, 5)}|${end.slice(0, 5)}`;
  const newScheduleKeySet = new Set(newScheduleKeys.map(k => scheduleKey(k.day_of_week, k.start_time, k.end_time)));
  const oldScheduleIds = (oldScheduleRows ?? [])
    .filter(r => !newScheduleKeySet.has(scheduleKey(r.day_of_week, r.start_time, r.end_time)))
    .map(r => r.id);
  const [stylesDelete, schedulesDelete] = await Promise.all([
    oldStyleIds.length ? supabase.from('class_styles').delete().eq('class_id', classId).in('style_id', oldStyleIds) : Promise.resolve({ error: null }),
    oldScheduleIds.length ? supabase.from('class_schedules').delete().in('id', oldScheduleIds) : Promise.resolve({ error: null }),
  ]);
  if (stylesDelete.error || schedulesDelete.error) {
    console.error('[updateClassFromForm:cleanup]', stylesDelete.error?.message, schedulesDelete.error?.message);
    return { ok: false, error: { code: 'VALIDATION', message: tServerError('classes.attachSchedulesError', undefined, locale) } };
  }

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

  revalidateLocalizedPath('/dashboard/mis-clases');
  revalidateLocalizedPath(`/clases/${classId}`);
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  redirect(localizePath(cols.status === 'published' ? '/dashboard/mis-clases?published=1' : '/dashboard/mis-clases', locale));
}
