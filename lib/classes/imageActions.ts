'use server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertRole } from '@/lib/auth/assertRole';
import { validateImageFile, type AllowedImageMime } from './imageValidation';
import { imageUploadRateLimiter, checkRateLimit } from '@/lib/ratelimit';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';

// Canonical extension per validated MIME — derived from the CHECKED mime, not
// from file.name, so a ".png"-named file with JPEG bytes still gets a ".jpg"
// path (avoids trusting the client's filename for anything beyond cosmetics).
const EXT_BY_MIME: Record<AllowedImageMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export async function uploadClassImage(formData: FormData): Promise<{ url?: string; error?: string }> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: tServerError('auth.unauthenticated', undefined, locale) };
  await assertRole(supabase, user.id, ['profesor', 'academia']);

  const { success } = await checkRateLimit(imageUploadRateLimiter, user.id);
  if (!success) {
    return { error: tServerError('image.rateLimit', undefined, locale) };
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return { error: tServerError('image.noFile', undefined, locale) };
  }

  const buf = new Uint8Array(await file.arrayBuffer());
  const result = validateImageFile({ type: file.type, size: file.size, head: buf.subarray(0, 16), full: buf }, locale);
  if (!result.ok) {
    return { error: result.errors[0].message };
  }

  // Path prefix is derived from the authenticated user.id — never from client
  // input — so a client cannot target another user's folder. Direct INSERT on
  // `class-images` is closed to `authenticated` (migration 99), so uploads go
  // through the service-role client after auth, role, rate-limit and byte checks.
  const ext = EXT_BY_MIME[file.type as AllowedImageMime];
  const path = `${user.id}/${Date.now()}.${ext}`;

  const admin = createAdminClient();
  const { error: uploadErr } = await admin.storage.from('class-images').upload(path, buf, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });
  if (uploadErr) return { error: uploadErr.message };

  const { data: { publicUrl } } = admin.storage.from('class-images').getPublicUrl(path);
  return { url: publicUrl };
}
