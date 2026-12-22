'use server';

import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { executeBookingActionByToken } from '@/lib/bookings/tokens';
import { enqueueBookingApprovedEmail } from '@/lib/email/confirmations';
import { enqueueCancellationEmails } from '@/lib/email/cancellations';
import { dispatchOutbox } from '@/lib/email/send';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';
import type { BookingStatus } from '@/lib/bookings/types';

export type TokenActionResponse =
  | { ok: true; outcome: 'confirmed' | 'released' | 'already_resolved'; currentStatus: BookingStatus }
  | { ok: false; message: string };

/**
 * Ejecuta en POST la aprobación o liberación 1-tap de una reserva desde el enlace del correo.
 * No requiere login: la autorización se valida contra el hash SHA-256 en `booking_action_tokens`.
 */
export async function submitBookingTokenAction(
  token: string,
  decision: 'confirm' | 'release',
): Promise<TokenActionResponse> {
  const locale = await getActionLocale();
  if (!token?.trim() || (decision !== 'confirm' && decision !== 'release')) {
    return { ok: false, message: tServerError('booking.tokenInvalid', undefined, locale) };
  }

  const admin = createAdminClient();
  const result = await executeBookingActionByToken(admin, token, decision);
  if (!result.ok) {
    const message =
      result.reason === 'expired'
        ? tServerError('booking.tokenExpired', undefined, locale)
        : result.reason === 'db_error'
          ? tServerError('booking.UNKNOWN', undefined, locale)
          : tServerError('booking.tokenUnavailable', undefined, locale);
    return { ok: false, message };
  }

  if (result.outcome === 'confirmed') {
    await enqueueBookingApprovedEmail(admin, result.bookingId, locale);
    after(async () => {
      try { await dispatchOutbox(createAdminClient(), 10); } catch (err) { console.error('[tokenAction dispatch]', err); }
    });
  } else if (result.outcome === 'released') {
    await enqueueCancellationEmails(admin, [result.bookingId], result.teacherId, locale);
    after(async () => {
      try { await dispatchOutbox(createAdminClient(), 10); } catch (err) { console.error('[tokenAction dispatch]', err); }
    });
  }

  revalidateLocalizedPath('/dashboard/reservas');
  revalidateLocalizedPath('/dashboard/mis-reservas');
  revalidateLocalizedPath('/dashboard/admin/resumen');
  safeRevalidateTag('classes', 'max');

  return {
    ok: true,
    outcome: result.outcome,
    currentStatus: result.currentStatus,
  };
}
