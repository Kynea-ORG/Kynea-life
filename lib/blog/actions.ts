'use server';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { fetchIsAdmin } from '@/lib/admin/queries';
import { tServerError } from '@/lib/i18n/actionErrors';
import { getActionLocale } from '@/lib/i18n/actionLocale';
import { fetchPostById } from './queries';
import type { BlogPostFormPayload, BlogActionResult } from './types';

// Cada mutación re-chequea fetchIsAdmin() ella misma — igual que
// createUserAsAdmin/approveAcademiaRequest en lib/admin/actions.ts: un
// Server Action es un endpoint direccionable por cualquiera que conozca su
// id, el guard de la UI (app/dashboard/admin/layout.tsx) no alcanza solo.
async function assertAdmin() {
  const locale = await getActionLocale();
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error(tServerError('auth.unauthenticated', undefined, locale));
  if (!(await fetchIsAdmin())) throw new Error(tServerError('auth.unauthorized', undefined, locale));
  return { supabase, user, locale };
}

function revalidateBlog(slug?: string) {
  revalidateLocalizedPath('/blog');
  if (slug) revalidateLocalizedPath(`/blog/${slug}`);
  revalidateLocalizedPath('/dashboard/admin/blog');
  safeRevalidateTag('blog');
}

export async function createPost(payload: BlogPostFormPayload): Promise<BlogActionResult> {
  const { supabase, user, locale } = await assertAdmin();

  if (!payload.title.trim()) {
    return { ok: false, error: tServerError('blog.titleRequired', undefined, locale) };
  }

  const { data, error } = await supabase
    .from('blog_posts')
    .insert({
      slug: payload.slug.trim() || null,
      title: payload.title.trim(),
      excerpt: payload.excerpt.trim() || null,
      content: payload.content,
      cover_image: payload.coverImage || null,
      category: payload.category.trim() || null,
      accent_color: payload.accentColor || null,
      is_featured: payload.isFeatured,
      status: payload.status,
      author_id: user.id,
      published_at: payload.status === 'published' ? new Date().toISOString() : null,
      meta_title: payload.metaTitle.trim() || null,
      meta_description: payload.metaDescription.trim() || null,
    })
    .select('id, slug')
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? tServerError('blog.createError', undefined, locale) };

  revalidateBlog(data.slug ?? undefined);
  return { ok: true, id: data.id, slug: data.slug ?? undefined };
}

export async function updatePost(id: string, payload: BlogPostFormPayload): Promise<BlogActionResult> {
  const { locale } = await assertAdmin();
  const supabase = await createClient();

  if (!payload.title.trim()) {
    return { ok: false, error: tServerError('blog.titleRequired', undefined, locale) };
  }

  // published_at se fija la primera vez que pasa a 'published' (o si quedó
  // en null históricamente) — republicar con fecha ya existente no la reinicia.
  const existing = await fetchPostById(id);
  const isNewlyPublished = payload.status === 'published' && (existing?.status !== 'published' || !existing?.publishedAt);

  const { data, error } = await supabase
    .from('blog_posts')
    .update({
      slug: payload.slug.trim() || null,
      title: payload.title.trim(),
      excerpt: payload.excerpt.trim() || null,
      content: payload.content,
      cover_image: payload.coverImage || null,
      category: payload.category.trim() || null,
      accent_color: payload.accentColor || null,
      is_featured: payload.isFeatured,
      status: payload.status,
      ...(isNewlyPublished && { published_at: new Date().toISOString() }),
      meta_title: payload.metaTitle.trim() || null,
      meta_description: payload.metaDescription.trim() || null,
    })
    .eq('id', id)
    .select('id, slug')
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? tServerError('blog.updateError', undefined, locale) };

  revalidateBlog(existing?.slug);
  revalidateBlog(data.slug ?? undefined);
  return { ok: true, id: data.id, slug: data.slug ?? undefined };
}

export async function deletePost(id: string): Promise<void> {
  await assertAdmin();
  const supabase = await createClient();
  const existing = await fetchPostById(id);

  const { error } = await supabase.from('blog_posts').delete().eq('id', id);
  if (error) throw new Error(error.message);

  revalidateBlog(existing?.slug);
}

export async function setPostStatus(id: string, status: 'draft' | 'published'): Promise<void> {
  await assertAdmin();
  const supabase = await createClient();
  const existing = await fetchPostById(id);
  const isNewlyPublished = status === 'published' && (existing?.status !== 'published' || !existing?.publishedAt);

  const { error } = await supabase
    .from('blog_posts')
    .update({
      status,
      ...(isNewlyPublished && { published_at: new Date().toISOString() }),
    })
    .eq('id', id);
  if (error) throw new Error(error.message);

  revalidateBlog(existing?.slug);
}
