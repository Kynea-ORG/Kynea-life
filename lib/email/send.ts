import type { SupabaseClient } from '@supabase/supabase-js';
import { SITE_URL } from '@/lib/constants';
import { renderEmail } from './templates';

// Envío de correos transaccionales con Resend (API REST, sin dependencias). El mismo proveedor
// que ya usa Supabase Auth. Variables: RESEND_API_KEY, EMAIL_FROM ("Kynea <reservas@dominio>"),
// NEXT_PUBLIC_SITE_URL. Sin RESEND_API_KEY no se envía nada y los correos esperan en la cola.

const MAX_ATTEMPTS = 5;

function resolveSiteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/+$/, '');
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production' && process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return SITE_URL;
}

export type SendResult =
  | { sent: true }
  | { sent: false; reason: 'not_configured' }
  | { sent: false; reason: 'error'; error: string };

export async function sendEmail(email: { to: string; subject: string; html: string; text: string }): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false, reason: 'not_configured' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || 'Kynea <onboarding@resend.dev>',
        to: [email.to], subject: email.subject, html: email.html, text: email.text,
      }),
    });
    if (!res.ok) return { sent: false, reason: 'error', error: `Resend ${res.status}: ${(await res.text()).slice(0, 300)}` };
    return { sent: true };
  } catch (err) {
    return { sent: false, reason: 'error', error: err instanceof Error ? err.message : String(err) };
  }
}

interface OutboxRow { id: string; to_email: string; template: string; payload: Record<string, unknown>; attempts: number }

/**
 * Elimina `actionToken` del payload (nivel raíz y dentro de `items[]`) para que los
 * tokens 1-tap no queden persistidos en claro en `email_outbox` tras el envío/fallo definitivo.
 */
export function scrubActionTokens(
  payload: Record<string, unknown>,
): { payload: Record<string, unknown>; scrubbed: boolean } {
  let scrubbed = false;
  const next: Record<string, unknown> = { ...payload };

  if ('actionToken' in next) {
    delete next.actionToken;
    scrubbed = true;
  }

  if (Array.isArray(next.items)) {
    let itemsChanged = false;
    const nextItems = next.items.map((item) => {
      if (item && typeof item === 'object' && !Array.isArray(item) && 'actionToken' in item) {
        itemsChanged = true;
        const copy = { ...(item as Record<string, unknown>) };
        delete copy.actionToken;
        return copy;
      }
      return item;
    });
    if (itemsChanged) {
      next.items = nextItems;
      scrubbed = true;
    }
  }

  return { payload: scrubbed ? next : payload, scrubbed };
}

/**
 * Despacha los correos pendientes de la cola. Nunca lanza: devuelve cuántos salieron o fallaron.
 * Los correos se "reclaman" con claim_email_outbox (migración 72): quedan en estado `sending` para
 * que dos ejecuciones simultáneas (la acción de reservar y el cron) no envíen el mismo correo.
 */
export async function dispatchOutbox(admin: SupabaseClient, limit = 25): Promise<{ sent: number; failed: number; skipped: number }> {
  const totals = { sent: 0, failed: 0, skipped: 0 };
  const { data, error } = await admin.rpc('claim_email_outbox', { p_limit: limit });
  if (error) {
    console.error('[dispatchOutbox] claim_email_outbox', error);
    return totals;
  }
  if (!data) return totals;

  const siteUrl = resolveSiteUrl();
  for (const row of data as OutboxRow[]) {
    // claim_email_outbox ya incrementó attempts atómicamente (migración 74).
    const attempts = Math.max(row.attempts, 1);
    let result: SendResult;
    try {
      result = await sendEmail({
        to: row.to_email,
        ...renderEmail(row.template, row.payload, {
          siteUrl,
          locale: typeof row.payload.locale === 'string' ? row.payload.locale : undefined,
        }),
      });
    } catch (err) {
      const { payload: cleaned, scrubbed } = scrubActionTokens(row.payload);
      await admin.from('email_outbox').update({
        status: 'failed',
        attempts,
        claimed_at: null,
        last_error: err instanceof Error ? err.message : String(err),
        ...(scrubbed ? { payload: cleaned } : {}),
      }).eq('id', row.id);
      totals.failed += 1;
      continue;
    }
    if (result.sent) {
      const { payload: cleaned, scrubbed } = scrubActionTokens(row.payload);
      await admin.from('email_outbox').update({
        status: 'sent',
        attempts,
        claimed_at: null,
        sent_at: new Date().toISOString(),
        last_error: null,
        ...(scrubbed ? { payload: cleaned } : {}),
      }).eq('id', row.id);
      totals.sent += 1;
    } else if (result.reason === 'not_configured') {
      // Sin proveedor configurado el correo espera en la cola: se libera devolviendo attempts.
      await admin.from('email_outbox').update({ status: 'pending', attempts: Math.max(row.attempts - 1, 0), claimed_at: null }).eq('id', row.id);
      totals.skipped += 1;
    } else {
      const isTerminal = attempts >= MAX_ATTEMPTS;
      const scrubbedPatch = isTerminal ? scrubActionTokens(row.payload) : null;
      await admin.from('email_outbox').update({
        status: isTerminal ? 'failed' : 'pending',
        attempts,
        claimed_at: null,
        last_error: result.error,
        ...(scrubbedPatch?.scrubbed ? { payload: scrubbedPatch.payload } : {}),
      }).eq('id', row.id);
      totals.failed += 1;
    }
  }
  return totals;
}
