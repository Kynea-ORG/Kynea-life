'use server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchIsAdmin } from '@/lib/admin/queries';
import { validateImageFile, type AllowedImageMime } from '@/lib/classes/imageValidation';
import { imageUploadRateLimiter, checkRateLimit } from '@/lib/ratelimit';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';

// validateImageFile es genérica (sin acoplamiento a clases) — se reusa tal
// cual desde lib/classes/imageValidation.ts, solo cambia el bucket acá.
const EXT_BY_MIME: Record<AllowedImageMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export async function uploadBlogImage(formData: FormData): Promise<{ url?: string; error?: string }> {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: tServerError('auth.unauthenticated', undefined, locale) };
  if (!(await fetchIsAdmin())) return { error: tServerError('auth.unauthorized', undefined, locale) };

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

  const ext = EXT_BY_MIME[file.type as AllowedImageMime];
  const path = `${user.id}/${Date.now()}.${ext}`;

  const admin = createAdminClient();
  const { error: uploadErr } = await admin.storage.from('blog-images').upload(path, buf, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });
  if (uploadErr) return { error: uploadErr.message };

  const { data: { publicUrl } } = admin.storage.from('blog-images').getPublicUrl(path);
  return { url: publicUrl };
}
