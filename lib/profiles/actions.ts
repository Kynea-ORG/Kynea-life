'use server';
import { cookies } from 'next/headers';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { buildWhatsAppVerifiedMetadata } from '@/lib/auth/whatsappMetadata';
import { createClient } from '@/lib/supabase/server';
import { isAppLocale } from '@/lib/i18n/paths';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';
import type { AppLocale } from '@/i18n/routing';
import { extractSocialHandle, buildWebsiteUrl } from '@/lib/utils';
import { validateProfileWhatsApp } from '@/lib/onboarding/validation';

export async function updateProfile(updates: {
  name?: string;
  bio?: string;
  nationality?: string;
  years_experience?: number;
  ruc?: string;
  whatsapp?: string;
  show_whatsapp?: boolean;
  show_spots?: boolean;
  instagram?: string;
  tiktok?: string;
  youtube?: string;
  website?: string;
  style_names?: string[];
  photo_url?: string;
  photo_position?: string;
  photo_zoom?: number;
  team_size?: string;
  branch_count?: string;
  cover_image_url?: string;
  cover_image_position?: string;
  cover_image_zoom?: number;
  primary_venue?: {
    address: string;
    district?: string;
    city?: string;
    placeId?: string;
    lat?: number;
    lng?: number;
  };
}) {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));

  const profileUpdate: Record<string, unknown> = {};
  if (updates.name             !== undefined) profileUpdate.name = updates.name;
  if (updates.bio              !== undefined) profileUpdate.bio = updates.bio;
  if (updates.nationality      !== undefined) profileUpdate.nationality = updates.nationality;
  if (updates.years_experience !== undefined) profileUpdate.years_experience = updates.years_experience;
  if (updates.ruc              !== undefined) profileUpdate.ruc = updates.ruc;
  if (updates.whatsapp         !== undefined) {
    const waCheck = validateProfileWhatsApp(updates.whatsapp, locale);
    if (!waCheck.ok) {
      throw new Error(waCheck.errors[0].message);
    }
    profileUpdate.whatsapp = updates.whatsapp.trim();
  }
  if (updates.show_whatsapp    !== undefined) profileUpdate.show_whatsapp = updates.show_whatsapp;
  if (updates.show_spots       !== undefined) profileUpdate.show_spots = updates.show_spots;
  if (updates.instagram        !== undefined) {
    const cleaned = updates.instagram ? extractSocialHandle(updates.instagram, 'instagram') : '';
    profileUpdate.instagram = cleaned || null;
  }
  if (updates.tiktok           !== undefined) {
    const cleaned = updates.tiktok ? extractSocialHandle(updates.tiktok, 'tiktok') : '';
    profileUpdate.tiktok = cleaned || null;
  }
  if (updates.youtube          !== undefined) {
    const cleaned = updates.youtube ? extractSocialHandle(updates.youtube, 'youtube') : '';
    profileUpdate.youtube = cleaned || null;
  }
  if (updates.website          !== undefined) {
    const cleaned = updates.website ? buildWebsiteUrl(updates.website) : '';
    profileUpdate.website = cleaned || null;
  }
  if (updates.photo_url        !== undefined) profileUpdate.photo_url = updates.photo_url;
  if (updates.photo_position   !== undefined) profileUpdate.photo_position = updates.photo_position;
  if (updates.photo_zoom       !== undefined) profileUpdate.photo_zoom = updates.photo_zoom;
  if (updates.team_size          !== undefined) profileUpdate.team_size = updates.team_size;
  if (updates.branch_count       !== undefined) profileUpdate.branch_count = updates.branch_count;
  if (updates.cover_image_url      !== undefined) profileUpdate.cover_image_url = updates.cover_image_url;
  if (updates.cover_image_position !== undefined) profileUpdate.cover_image_position = updates.cover_image_position;
  if (updates.cover_image_zoom     !== undefined) profileUpdate.cover_image_zoom = updates.cover_image_zoom;

  if (Object.keys(profileUpdate).length > 0) {
    const { error } = await supabase.from('profiles').update(profileUpdate).eq('id', user.id);
    if (error) throw new Error(error.message);
  }

  if (updates.whatsapp !== undefined) {
    await supabase.auth.updateUser({ data: buildWhatsAppVerifiedMetadata() });
  }

  if (updates.primary_venue !== undefined) {
    const { address, district, city, placeId, lat, lng } = updates.primary_venue;
    const { data: existingPrimary } = await supabase
      .from('venues')
      .select('id')
      .eq('owner_id', user.id)
      .eq('is_primary', true)
      .maybeSingle();

    if (address.trim()) {
      if (existingPrimary) {
        const { error: venueUpdateErr } = await supabase
          .from('venues')
          .update({
            name: updates.name || tServerError('profiles.primaryVenueDefault', undefined, locale),
            address: address.trim(),
            district: district?.trim() || null,
            city: city?.trim() || null,
            place_id: placeId || null,
            lat: lat ?? null,
            lng: lng ?? null,
          })
          .eq('id', existingPrimary.id);
        if (venueUpdateErr) throw new Error(venueUpdateErr.message);
      } else {
        const { error: venueInsertErr } = await supabase.from('venues').insert({
          owner_id: user.id,
          name: updates.name || tServerError('profiles.primaryVenueDefault', undefined, locale),
          address: address.trim(),
          district: district?.trim() || null,
          city: city?.trim() || null,
          place_id: placeId || null,
          lat: lat ?? null,
          lng: lng ?? null,
          is_primary: true,
        });
        if (venueInsertErr && venueInsertErr.code !== '23505') throw new Error(venueInsertErr.message);
      }
    } else if (existingPrimary) {
      await supabase.from('venues').delete().eq('id', existingPrimary.id);
    }
  }

  if (updates.style_names !== undefined) {
    const [{ data: existingRows }, activeRowsRes] = await Promise.all([
      supabase
        .from('profile_styles')
        .select('style_id, dance_styles(deleted_at)')
        .eq('profile_id', user.id),
      updates.style_names.length > 0
        ? supabase
            .from('dance_styles')
            .select('id')
            .in('name', updates.style_names)
            .is('deleted_at', null)
        : Promise.resolve({ data: [] as { id: number }[] }),
    ]);

    const activeStyleIds = (activeRowsRes.data ?? []).map(r => r.id);
    const activeStyleIdSet = new Set(activeStyleIds);

    // Preservar estilos soft-deleted ya asociados al perfil para no borrarlos
    // silenciosamente cuando el usuario edita otros campos o estilos activos.
    const existingAllIds = new Set<number>();
    const toDeleteIds: number[] = [];
    for (const row of existingRows ?? []) {
      existingAllIds.add(row.style_id);
      const ds = Array.isArray(row.dance_styles) ? row.dance_styles[0] : row.dance_styles;
      const isSoftDeleted = Boolean(ds?.deleted_at);
      if (!isSoftDeleted && !activeStyleIdSet.has(row.style_id)) {
        toDeleteIds.push(row.style_id);
      }
    }

    const toInsertIds = activeStyleIds.filter(id => !existingAllIds.has(id));

    const [stylesDelete, stylesInsert] = await Promise.all([
      toDeleteIds.length > 0
        ? supabase
            .from('profile_styles')
            .delete()
            .eq('profile_id', user.id)
            .in('style_id', toDeleteIds)
        : Promise.resolve({ error: null }),
      toInsertIds.length > 0
        ? supabase
            .from('profile_styles')
            .insert(toInsertIds.map(id => ({ profile_id: user.id, style_id: id })))
        : Promise.resolve({ error: null }),
    ]);

    if (stylesDelete.error || stylesInsert.error) {
      console.error('[updateProfile:styles]', stylesDelete.error?.message, stylesInsert.error?.message);
      // PostgREST resuelve con `{ error }`: restaurar el estado previo para no
      // dejar el perfil con estilos borrados o agregados a medias.
      const rollback = await Promise.all([
        stylesInsert.error && toDeleteIds.length > 0
          ? supabase.from('profile_styles').insert(toDeleteIds.map(id => ({ profile_id: user.id, style_id: id })))
          : Promise.resolve({ error: null }),
        stylesDelete.error && toInsertIds.length > 0
          ? supabase.from('profile_styles').delete().eq('profile_id', user.id).in('style_id', toInsertIds)
          : Promise.resolve({ error: null }),
      ]);
      if (rollback.some(r => r.error)) console.error('[updateProfile:styles] rollback parcialmente fallido');
      throw new Error(tServerError('profiles.styleSaveError', undefined, locale));
    }
  }

  revalidateLocalizedPath('/dashboard/perfil');
  revalidateLocalizedPath('/dashboard/configuracion');
  // 'layout' so the shared dashboard sidebar (name/photo, fetched in
  // app/dashboard/layout.tsx) revalidates too — it stays mounted across
  // client-side nav within /dashboard/*, so a plain 'page' revalidation
  // of '/dashboard' alone wouldn't refresh it.
  revalidateLocalizedPath('/dashboard', 'layout');
  revalidateLocalizedPath('/profesores');
  revalidateLocalizedPath('/');
  safeRevalidateTag('profiles', 'max');
  safeRevalidateTag('classes', 'max');
}

// A profesor requesting to become an academia — see docs/TASKS.md sección 8.
// Does NOT touch `profiles.role`: the requester keeps functioning as a
// normal profesor with zero restriction while pending. `role` only changes
// when an admin approves via approve_academia_request() (Supabase RPC),
// the sole path the role-immutability trigger allows for this transition.
//
// Collects the same "corporate" fields as a fresh academia signup's
// onboarding (see app/onboarding/page.tsx paso "Tu academia") — the profesor
// already has bio/contact/styles from their own onboarding, so this only
// asks for what's new. All fields optional, same criterio as onboarding:
// enriquecen el perfil, no bloquean la solicitud.
export async function requestAcademiaConversion(input: {
  name?: string;
  ruc?: string;
  teamSize?: string;
  branchCount?: string;
  address?: string;
  placeId?: string;
  lat?: number;
  lng?: number;
  district?: string;
  city?: string;
  photoUrl?: string;
  photoPosition?: string;
  photoZoom?: number;
  coverImageUrl?: string;
  coverImagePosition?: string;
  coverImageZoom?: number;
}) {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));

  // Solo un profesor puede pedir convertirse en academia — app/convertir-academia/page.tsx
  // ya redirige a quien no lo es, pero ese es un gate de UI, no de seguridad:
  // sin este chequeo, cualquier rol podía llamar esta Server Action directo y
  // crear una solicitud de conversión que después revienta la transacción de
  // approve_academia_request() (protect_profile_role solo acepta profesor->academia).
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (profileError) throw new Error(profileError.message);
  if (profile.role !== 'profesor') {
    throw new Error(tServerError('profiles.onlyProfesorCanConvert', undefined, locale));
  }

  await updateProfile({
    name:                 input.name || undefined,
    ruc:                  input.ruc || undefined,
    team_size:            input.teamSize || undefined,
    branch_count:         input.branchCount || undefined,
    photo_url:            input.photoUrl || undefined,
    photo_position:       input.photoUrl ? input.photoPosition : undefined,
    photo_zoom:           input.photoUrl ? input.photoZoom : undefined,
    cover_image_url:      input.coverImageUrl || undefined,
    cover_image_position: input.coverImageUrl ? input.coverImagePosition : undefined,
    cover_image_zoom:     input.coverImageUrl ? input.coverImageZoom : undefined,
    primary_venue: input.address?.trim() ? {
      address: input.address.trim(),
      district: input.district?.trim() || undefined,
      city: input.city?.trim() || undefined,
      placeId: input.placeId || undefined,
      lat: input.lat,
      lng: input.lng,
    } : undefined,
  });

  const { error } = await supabase.from('academia_requests').insert({
    profile_id: user.id,
    kind: 'conversion',
    ruc: input.ruc || null,
  });
  if (error) {
    // academia_requests_one_pending_per_profile (partial unique index)
    // rejects a second pending request — surface a friendly message
    // instead of the raw Postgres constraint error.
    if (error.code === '23505') throw new Error(tServerError('profiles.pendingRequestExists', undefined, locale));
    throw new Error(error.message);
  }

  // AcademiaConversionCard lives on the dashboard home, not Configuración.
  revalidateLocalizedPath('/dashboard');
}

// Un alumno pasando a profesor — ver migración 45 y el plan de esta
// feature. A diferencia de requestAcademiaConversion(), no crea ninguna
// solicitud: el cambio de rol es inmediato, sin aprobación de admin (la
// razón que sí exige revisión para "academia" — identidad institucional —
// no aplica a un profesor individual, que ya puede registrarse así desde
// cero sin ningún filtro).
export async function upgradeToProfesor() {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));

  const { error } = await supabase.rpc('upgrade_alumno_to_profesor');
  if (error) throw new Error(error.message);

  // Sync role to user_metadata so proxy.ts / el resto de la app puede
  // leerlo del JWT sin una query — mismo patrón que completeOAuthRegistration()
  // en lib/auth/actions.ts.
  await supabase.auth.updateUser({ data: { role: 'profesor' } });

  revalidateLocalizedPath('/dashboard', 'layout');
  revalidateLocalizedPath('/profesores');
  revalidateLocalizedPath('/');
  safeRevalidateTag('profiles', 'max');
  safeRevalidateTag('stats', 'max');
}

// Marca la pantalla de bienvenida de academia como vista — ver migración 42
// y AcademiaWelcomeModal.tsx. Se llama una sola vez, al cerrar el modal.
export async function dismissAcademiaWelcome() {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));

  const { error } = await supabase
    .from('profiles')
    .update({ academia_welcome_seen_at: new Date().toISOString() })
    .eq('id', user.id);
  if (error) throw new Error(error.message);

  revalidateLocalizedPath('/dashboard', 'layout');
}

/**
 * Actualiza el idioma preferido del usuario:
 * 1) Cookie NEXT_LOCALE (usada por next-intl middleware)
 * 2) user_metadata.locale en Supabase Auth
 * 3) profiles.preferred_locale (best-effort; ignora si la columna aún no existe en BD)
 */
export async function updatePreferredLocale(locale: AppLocale) {
  const actionLocale = await getActionLocale();
  if (!isAppLocale(locale)) {
    throw new Error(tServerError('profiles.invalidLocale', undefined, actionLocale));
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, actionLocale));

  const cookieStore = await cookies();
  cookieStore.set('NEXT_LOCALE', locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });

  const { error: authError } = await supabase.auth.updateUser({
    data: { locale },
  });
  if (authError) throw new Error(authError.message);

  // Best-effort: no romper si la columna preferred_locale aún no existe en BD.
  try {
    const { error: profileError } = await supabase
      .from('profiles')
      .update({ preferred_locale: locale })
      .eq('id', user.id);

    if (
      profileError &&
      profileError.code !== '42703' &&
      profileError.code !== 'PGRST204' &&
      !profileError.message.toLowerCase().includes('preferred_locale')
    ) {
      // Log non-schema errors without breaking the user's locale switch
      console.warn('updatePreferredLocale profile sync warning:', profileError.message);
    }
  } catch {
    // Ignore when column does not exist yet
  }

  revalidateLocalizedPath('/dashboard', 'layout');
}
