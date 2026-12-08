'use server';

import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { clearAiCache } from '@/lib/ai/gateway';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { fetchIsAdmin } from '@/lib/admin/queries';
import {
  MAX_IMAGE_BYTES,
  validateImageFile,
  type AllowedImageMime,
} from '@/lib/classes/imageValidation';
import { DEFAULT_LOCALE, LOCALES } from '@/i18n/routing';
import { normalizeStyleSlug } from '@/lib/i18n/catalog';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';
import type { AdminDanceStyle, StyleTranslations } from '@/lib/types';

export type StyleActionErrorCode =
  | 'INVALID_ID'
  | 'INVALID_NAME'
  | 'INVALID_SLUG'
  | 'INVALID_IMAGE_URL'
  | 'DUPLICATE_NAME'
  | 'DUPLICATE_SLUG'
  | 'NOT_FOUND'
  | 'DB_ERROR';

export type StyleImageUploadErrorCode =
  | 'NO_FILE'
  | 'EMPTY_FILE'
  | 'INVALID_IMAGE_TYPE'
  | 'IMAGE_TOO_LARGE'
  | 'UPLOAD_ERROR';

export type StyleImageUploadResult =
  | { ok: true; url: string }
  | { ok: false; error: string; code: StyleImageUploadErrorCode };

export interface DanceStyleInput {
  name: string;
  slug?: string;
  translations?: StyleTranslations;
  emoji?: string | null;
  is_featured?: boolean;
  image_url?: string | null;
}

export type StyleMutationResult =
  | { ok: true; style: AdminDanceStyle }
  | { ok: false; error: string; code: StyleActionErrorCode };

interface DbAdminStyleRow {
  id: number;
  name: string;
  slug: string;
  emoji: string | null;
  translations: StyleTranslations | null;
  is_featured: boolean | null;
  image_url: string | null;
  deleted_at: string | null;
}

const STYLE_SELECT_COLUMNS =
  'id, name, slug, emoji, translations, is_featured, image_url, deleted_at';
const STYLE_IMAGES_BUCKET = 'style-images';
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LEGACY_CATEGORY_IMAGE_RE = /^\/categorias\/[a-zA-Z0-9._-]+$/;
const SUPABASE_STORAGE_PUBLIC_PATH_RE = /^\/storage\/v1\/object\/public\/[^/]+\/.+/;
const MAX_NAME_LENGTH = 80;
const MAX_SLUG_LENGTH = 80;
const MAX_EMOJI_LENGTH = 16;
const MAX_IMAGE_URL_LENGTH = 500;

const EXT_BY_MIME: Record<AllowedImageMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

async function requireAdmin(locale: string): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  if (!(await fetchIsAdmin())) throw new Error(tServerError('auth.unauthorized', undefined, locale));
}

function revalidateStyleCaches(): void {
  clearAiCache();
  safeRevalidateTag('catalog', 'max');
  safeRevalidateTag('stats', 'max');
  safeRevalidateTag('classes', 'max');
  safeRevalidateTag('profiles', 'max');
  revalidateLocalizedPath('/');
  revalidateLocalizedPath('/categorias');
  revalidateLocalizedPath('/clases');
  revalidateLocalizedPath('/dashboard/admin/categorias');
}

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

const TRANSLATABLE_LOCALES = LOCALES.filter(locale => locale !== DEFAULT_LOCALE);

function sanitizeTranslations(
  input?: StyleTranslations,
): { ok: true; value: StyleTranslations } | { ok: false; locale: string } {
  const result: StyleTranslations = {};
  if (!input) return { ok: true, value: result };
  for (const locale of TRANSLATABLE_LOCALES) {
    const value = input[locale]?.trim();
    if (value) {
      if (value.length > MAX_NAME_LENGTH) {
        return { ok: false, locale };
      }
      result[locale] = value;
    }
  }
  return { ok: true, value: result };
}

function mapRow(
  row: DbAdminStyleRow,
  classCount = 0,
  profileCount = 0,
): AdminDanceStyle {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    emoji: row.emoji ?? null,
    translations: row.translations && typeof row.translations === 'object' ? row.translations : {},
    is_featured: Boolean(row.is_featured),
    image_url: row.image_url ?? null,
    deleted_at: row.deleted_at ?? null,
    classCount,
    profileCount,
  };
}

function isAllowedSupabaseHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).hostname.toLowerCase() === lower;
    } catch {
      return false;
    }
  }
  return lower.endsWith('.supabase.co');
}

function extractStyleImageStoragePath(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || !isAllowedSupabaseHost(parsed.hostname)) {
      return null;
    }
    const prefix = `/storage/v1/object/public/${STYLE_IMAGES_BUCKET}/`;
    if (!parsed.pathname.startsWith(prefix)) return null;
    const objectPath = decodeURIComponent(parsed.pathname.slice(prefix.length));
    if (!objectPath || objectPath.includes('..')) return null;
    return objectPath;
  } catch {
    return null;
  }
}

function normalizeImageUrl(raw?: string | null): { ok: true; value: string | null } | { ok: false } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > MAX_IMAGE_URL_LENGTH) return { ok: false };
  if (LEGACY_CATEGORY_IMAGE_RE.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      isAllowedSupabaseHost(parsed.hostname) &&
      SUPABASE_STORAGE_PUBLIC_PATH_RE.test(parsed.pathname) &&
      !parsed.pathname.includes('..')
    ) {
      return { ok: true, value: trimmed };
    }
  } catch {
    return { ok: false };
  }
  return { ok: false };
}

function validateAndNormalizeInput(
  input: DanceStyleInput,
  locale: string,
):
  | {
      ok: true;
      data: {
        name: string;
        slug: string;
        translations: StyleTranslations;
        emoji: string | null;
        is_featured: boolean;
        image_url: string | null;
      };
    }
  | { ok: false; error: string; code: StyleActionErrorCode } {
  const name = (input.name ?? '').trim();
  if (!name || name.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      error: tServerError('adminStyles.INVALID_NAME', undefined, locale),
      code: 'INVALID_NAME',
    };
  }

  const rawSlug = (input.slug ?? '').trim().toLowerCase();
  const slug = rawSlug || normalizeStyleSlug(name);
  if (!slug || slug.length > MAX_SLUG_LENGTH || !SLUG_RE.test(slug)) {
    return {
      ok: false,
      error: tServerError('adminStyles.INVALID_SLUG', undefined, locale),
      code: 'INVALID_SLUG',
    };
  }

  const normalizedImage = normalizeImageUrl(input.image_url);
  if (!normalizedImage.ok) {
    return {
      ok: false,
      error: tServerError('adminStyles.INVALID_IMAGE_URL', undefined, locale),
      code: 'INVALID_IMAGE_URL',
    };
  }

  const rawEmoji = (input.emoji ?? '').trim();
  const emoji = rawEmoji ? rawEmoji.slice(0, MAX_EMOJI_LENGTH) : null;
  const translationsRes = sanitizeTranslations(input.translations);
  if (!translationsRes.ok) {
    return {
      ok: false,
      error: tServerError('adminStyles.INVALID_TRANSLATION', { locale: translationsRes.locale, max: MAX_NAME_LENGTH }, locale),
      code: 'INVALID_NAME',
    };
  }
  const translations = translationsRes.value;
  const is_featured = Boolean(input.is_featured);

  return {
    ok: true,
    data: { name, slug, translations, emoji, is_featured, image_url: normalizedImage.value },
  };
}

function mapUniqueViolation(message: string, locale: string): { error: string; code: StyleActionErrorCode } {
  const lower = message.toLowerCase();
  if (lower.includes('slug')) {
    return { error: tServerError('adminStyles.DUPLICATE_SLUG', undefined, locale), code: 'DUPLICATE_SLUG' };
  }
  return { error: tServerError('adminStyles.DUPLICATE_NAME', undefined, locale), code: 'DUPLICATE_NAME' };
}

export async function listAdminDanceStyles(): Promise<AdminDanceStyle[]> {
  const locale = await getActionLocale();
  await requireAdmin(locale);
  const admin = createAdminClient();

  const [stylesRes, classStylesRes, profileStylesRes] = await Promise.all([
    admin
      .from('dance_styles')
      .select(STYLE_SELECT_COLUMNS)
      .order('name', { ascending: true }),
    admin.from('class_styles').select('style_id'),
    admin.from('profile_styles').select('style_id'),
  ]);

  if (stylesRes.error) {
    throw new Error(stylesRes.error.message);
  }

  const classCounts: Record<number, number> = {};
  for (const row of (classStylesRes.data ?? []) as { style_id: number }[]) {
    classCounts[row.style_id] = (classCounts[row.style_id] ?? 0) + 1;
  }

  const profileCounts: Record<number, number> = {};
  for (const row of (profileStylesRes.data ?? []) as { style_id: number }[]) {
    profileCounts[row.style_id] = (profileCounts[row.style_id] ?? 0) + 1;
  }

  return ((stylesRes.data ?? []) as DbAdminStyleRow[]).map(row =>
    mapRow(row, classCounts[row.id] ?? 0, profileCounts[row.id] ?? 0),
  );
}

export async function createDanceStyle(input: DanceStyleInput): Promise<StyleMutationResult> {
  const locale = await getActionLocale();
  await requireAdmin(locale);

  const validated = validateAndNormalizeInput(input, locale);
  if (!validated.ok) return validated;

  const { name, slug, translations, emoji, is_featured, image_url } = validated.data;
  const admin = createAdminClient();

  const [dupNameRes, dupSlugRes] = await Promise.all([
    admin.from('dance_styles').select('id').ilike('name', escapeIlikePattern(name)).limit(1),
    admin.from('dance_styles').select('id').eq('slug', slug).limit(1),
  ]);

  if ((dupNameRes.data ?? []).length > 0) {
    return { ok: false, error: tServerError('adminStyles.DUPLICATE_NAME', undefined, locale), code: 'DUPLICATE_NAME' };
  }
  if ((dupSlugRes.data ?? []).length > 0) {
    return { ok: false, error: tServerError('adminStyles.DUPLICATE_SLUG', undefined, locale), code: 'DUPLICATE_SLUG' };
  }

  const { data, error } = await admin
    .from('dance_styles')
    .insert({ name, slug, translations, emoji, is_featured, image_url })
    .select(STYLE_SELECT_COLUMNS)
    .single();

  if (error || !data) {
    if (error?.code === '23505') {
      return { ok: false, ...mapUniqueViolation(error.message, locale) };
    }
    return {
      ok: false,
      error: error?.message ?? tServerError('adminStyles.DB_ERROR', undefined, locale),
      code: 'DB_ERROR',
    };
  }

  revalidateStyleCaches();
  return { ok: true, style: mapRow(data as DbAdminStyleRow, 0, 0) };
}

export async function updateDanceStyle(
  id: number,
  input: DanceStyleInput,
): Promise<StyleMutationResult> {
  const locale = await getActionLocale();
  await requireAdmin(locale);

  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: tServerError('adminStyles.INVALID_ID', undefined, locale), code: 'INVALID_ID' };
  }

  const validated = validateAndNormalizeInput(input, locale);
  if (!validated.ok) return validated;

  const { name, slug, translations, emoji, is_featured, image_url } = validated.data;
  const admin = createAdminClient();

  const [dupNameRes, dupSlugRes, currentRes] = await Promise.all([
    admin.from('dance_styles').select('id').ilike('name', escapeIlikePattern(name)).neq('id', id).limit(1),
    admin.from('dance_styles').select('id').eq('slug', slug).neq('id', id).limit(1),
    admin.from('dance_styles').select('image_url').eq('id', id).maybeSingle(),
  ]);

  if ((dupNameRes.data ?? []).length > 0) {
    return { ok: false, error: tServerError('adminStyles.DUPLICATE_NAME', undefined, locale), code: 'DUPLICATE_NAME' };
  }
  if ((dupSlugRes.data ?? []).length > 0) {
    return { ok: false, error: tServerError('adminStyles.DUPLICATE_SLUG', undefined, locale), code: 'DUPLICATE_SLUG' };
  }

  const previousImageUrl = (currentRes.data as { image_url: string | null } | null)?.image_url ?? null;

  const { data, error } = await admin
    .from('dance_styles')
    .update({ name, slug, translations, emoji, is_featured, image_url })
    .eq('id', id)
    .select(STYLE_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    if (error.code === '23505') {
      return { ok: false, ...mapUniqueViolation(error.message, locale) };
    }
    return { ok: false, error: error.message, code: 'DB_ERROR' };
  }

  if (!data) {
    return { ok: false, error: tServerError('adminStyles.NOT_FOUND', undefined, locale), code: 'NOT_FOUND' };
  }

  if (previousImageUrl && previousImageUrl !== image_url) {
    const previousPath = extractStyleImageStoragePath(previousImageUrl);
    if (previousPath) {
      try {
        await admin.storage.from(STYLE_IMAGES_BUCKET).remove([previousPath]);
      } catch (storageErr) {
        console.warn('[updateDanceStyle] failed to remove previous style image:', storageErr);
      }
    }
  }

  revalidateStyleCaches();
  return { ok: true, style: mapRow(data as DbAdminStyleRow) };
}

export async function softDeleteDanceStyle(id: number): Promise<StyleMutationResult> {
  const locale = await getActionLocale();
  await requireAdmin(locale);

  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: tServerError('adminStyles.INVALID_ID', undefined, locale), code: 'INVALID_ID' };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('dance_styles')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .select(STYLE_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message, code: 'DB_ERROR' };
  }
  if (!data) {
    return { ok: false, error: tServerError('adminStyles.NOT_FOUND', undefined, locale), code: 'NOT_FOUND' };
  }

  revalidateStyleCaches();
  return { ok: true, style: mapRow(data as DbAdminStyleRow) };
}

export async function restoreDanceStyle(id: number): Promise<StyleMutationResult> {
  const locale = await getActionLocale();
  await requireAdmin(locale);

  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, error: tServerError('adminStyles.INVALID_ID', undefined, locale), code: 'INVALID_ID' };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('dance_styles')
    .update({ deleted_at: null })
    .eq('id', id)
    .select(STYLE_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message, code: 'DB_ERROR' };
  }
  if (!data) {
    return { ok: false, error: tServerError('adminStyles.NOT_FOUND', undefined, locale), code: 'NOT_FOUND' };
  }

  revalidateStyleCaches();
  return { ok: true, style: mapRow(data as DbAdminStyleRow) };
}

export async function uploadDanceStyleImage(
  formData: FormData,
): Promise<StyleImageUploadResult> {
  const locale = await getActionLocale();
  await requireAdmin(locale);

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return { ok: false, error: tServerError('adminStyles.NO_FILE', undefined, locale), code: 'NO_FILE' };
  }

  if (file.size <= 0) {
    return {
      ok: false,
      error: tServerError('adminStyles.EMPTY_FILE', undefined, locale),
      code: 'EMPTY_FILE',
    };
  }

  if (file.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: tServerError('adminStyles.IMAGE_TOO_LARGE', undefined, locale),
      code: 'IMAGE_TOO_LARGE',
    };
  }

  const buf = new Uint8Array(await file.arrayBuffer());
  const validation = validateImageFile(
    {
      type: file.type,
      size: file.size,
      head: buf.subarray(0, 16),
    },
    locale,
  );
  if (!validation.ok) {
    return {
      ok: false,
      error: validation.errors[0].message,
      code: 'INVALID_IMAGE_TYPE',
    };
  }

  const rawSlug = formData.get('slug');
  const safeSlug = typeof rawSlug === 'string' ? normalizeStyleSlug(rawSlug) : '';
  const prefix = safeSlug && safeSlug.length <= MAX_SLUG_LENGTH ? safeSlug : 'categoria';
  const ext = EXT_BY_MIME[file.type as AllowedImageMime];
  const path = `${prefix}-${Date.now()}.${ext}`;

  const admin = createAdminClient();
  const { error: uploadErr } = await admin.storage
    .from(STYLE_IMAGES_BUCKET)
    .upload(path, buf, {
      cacheControl: '31536000',
      contentType: file.type,
      upsert: false,
    });

  if (uploadErr) {
    return { ok: false, error: uploadErr.message, code: 'UPLOAD_ERROR' };
  }

  const {
    data: { publicUrl },
  } = admin.storage.from(STYLE_IMAGES_BUCKET).getPublicUrl(path);

  return { ok: true, url: publicUrl };
}
