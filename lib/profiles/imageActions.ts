'use server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { assertRole } from '@/lib/auth/assertRole';
import { validateImageFile, type AllowedImageMime } from '@/lib/classes/imageValidation';
import { imageUploadRateLimiter, checkRateLimit } from '@/lib/ratelimit';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';

// Same defense-in-depth as lib/classes/imageActions.ts's uploadClassImage —
// profile photo/cover uploads (onboarding, convertir-academia) went straight
// from the browser to Storage with only a client-side size check: no MIME/
// magic-byte validation and no role gate, unlike class images. That let any
// authenticated user (including alumno) upload arbitrary bytes — e.g. an SVG
// with an embedded <script>, served publicly from a public bucket.

const EXT_BY_MIME: Record<AllowedImageMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export async function uploadProfileImage(formData: FormData, suffix: 'photo' | 'cover'): Promise<{ url: string }> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  await assertRole(supabase, user.id, ['profesor', 'academia']);

  const { success } = await checkRateLimit(imageUploadRateLimiter, user.id);
  if (!success) {
    throw new Error(tServerError('image.rateLimit', undefined, locale));
  }

  const file = formData.get('file');
  if (!(file instanceof File)) throw new Error(tServerError('image.noFile', undefined, locale));

  const buf = new Uint8Array(await file.arrayBuffer());
  const result = validateImageFile({ type: file.type, size: file.size, head: buf.subarray(0, 16), full: buf }, locale);
  if (!result.ok) throw new Error(result.errors[0].message);

  // Path prefix from the authenticated user.id, never client input — see
  // uploadClassImage's identical reasoning. Direct INSERT on `class-images` is
  // closed to `authenticated` (migration 99), so upload runs via service role.
  const ext = EXT_BY_MIME[file.type as AllowedImageMime];
  const path = `${user.id}/${Date.now()}-${suffix}.${ext}`;

  const admin = createAdminClient();
  const { error: uploadErr } = await admin.storage.from('class-images').upload(path, buf, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });
  if (uploadErr) throw new Error(uploadErr.message);

  const { data: { publicUrl } } = admin.storage.from('class-images').getPublicUrl(path);
  return { url: publicUrl };
}
