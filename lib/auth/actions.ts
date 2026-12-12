'use server';
import { headers } from 'next/headers';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { authRateLimiter, checkRateLimit, getClientIpFromHeaders } from '@/lib/ratelimit';
import { SITE_URL } from '@/lib/constants';
import { DEFAULT_LOCALE } from '@/i18n/routing';
import { isAppLocale } from '@/lib/i18n/paths';

export type RequestPasswordResetResult =
  | { ok: true }
  | { ok: false; error: 'invalid_email' | 'rate_limit' | 'send_error' };

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveResetOrigin(hdrs: { get(name: string): string | null }): string {
  const rawOrigin = hdrs.get('origin');
  if (rawOrigin) {
    try {
      const parsed = new URL(rawOrigin);
      const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      const host = parsed.hostname.toLowerCase();
      const isAllowedHost =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === 'kynea.dance' ||
        host === 'www.kynea.dance' ||
        host.endsWith('.vercel.app');
      if (isHttp && isAllowedHost) {
        return parsed.origin;
      }
    } catch {
      // Malformed origin header — fall back to SITE_URL
    }
  }
  return SITE_URL;
}

/**
 * Solicita el restablecimiento de contraseña desde el servidor (KYN-8).
 *
 * - Aplica `authRateLimiter` por IP (defensa en profundidad frente a enumeración/abuso).
 * - Consulta `email_signup_provider` con `service_role` (revocado a `anon`/`authenticated`).
 * - Solo invoca `resetPasswordForEmail` cuando la cuenta tiene proveedor `email`
 *   (evita enviar correos de reset a cuentas creadas solo con Google).
 * - Devuelve siempre la misma respuesta genérica `{ ok: true }` para `email`,
 *   `google` y `none`, evitando enumeración de correos o proveedores.
 */
export async function requestPasswordReset(
  rawEmail: string,
  locale?: string,
): Promise<RequestPasswordResetResult> {
  const hdrs = await headers();
  const ip = getClientIpFromHeaders(hdrs);
  const { success: allowed } = await checkRateLimit(authRateLimiter, ip);
  if (!allowed) {
    return { ok: false, error: 'rate_limit' };
  }

  const normalizedEmail = typeof rawEmail === 'string' ? rawEmail.trim() : '';
  if (!normalizedEmail || !BASIC_EMAIL_REGEX.test(normalizedEmail)) {
    return { ok: false, error: 'invalid_email' };
  }

  const admin = createAdminClient();
  const { data: provider, error: providerError } = await admin.rpc(
    'email_signup_provider',
    { p_email: normalizedEmail },
  );

  if (providerError) {
    console.error('[requestPasswordReset] Error consultando proveedor:', providerError);
    return { ok: false, error: 'send_error' };
  }

  if (provider !== 'email') {
    return { ok: true };
  }

  const origin = resolveResetOrigin(hdrs);
  const safeLocale = isAppLocale(locale) ? locale : DEFAULT_LOCALE;
  const redirectTo = `${origin}/auth/callback?next=/reset-password&locale=${safeLocale}`;

  const supabase = await createClient();
  const { error: resetError } = await supabase.auth.resetPasswordForEmail(
    normalizedEmail,
    { redirectTo },
  );

  if (resetError) {
    console.error('[requestPasswordReset] Error enviando enlace de recuperación:', resetError);
    return { ok: false, error: 'send_error' };
  }

  return { ok: true };
}

export async function completeOAuthRegistration(
  role: 'alumno' | 'profesor' | 'academia',
  locale?: string,
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const { error } = await supabase
    .from('profiles')
    .update({ role })
    .eq('id', user.id);

  if (error) throw new Error(error.message);

  // Sync role (and active locale for Supabase Auth emails) to user_metadata.
  await supabase.auth.updateUser({
    data: {
      role,
      ...(isAppLocale(locale) ? { locale } : {}),
    },
  });
}

// Deleting the auth.users row (not just the profiles row) requires the
// service-role admin API — there's no self-service "delete my own auth user"
// call in supabase-js. profiles.id -> auth.users(id) ON DELETE CASCADE takes
// care of profiles/profile_styles/classes/venues/saved_classes underneath it.
export async function deleteAccount() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) throw new Error(error.message);

  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('profiles', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('catalog', 'max');
  revalidateLocalizedPath('/');
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/profesores');

  await supabase.auth.signOut();
}
