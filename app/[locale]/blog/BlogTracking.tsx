'use client';
import type { ComponentProps } from 'react';
import { Link } from '@/i18n/navigation';
import { trackSelectPost, trackBlogCategoryFilter } from '@/lib/analytics';

export function TrackedPostLink({
  postSlug, postTitle, category, listName, ...linkProps
}: {
  postSlug: string;
  postTitle: string;
  category?: string;
  listName: 'blog_home_featured' | 'blog_home_grid';
} & ComponentProps<typeof Link>) {
  return (
    <Link
      {...linkProps}
      onClick={() => trackSelectPost({ postSlug, postTitle, category, listName })}
    />
  );
}

export function TrackedCategoryLink({
  category, ...linkProps
}: { category: string } & ComponentProps<typeof Link>) {
  return (
    <Link
      {...linkProps}
      onClick={() => trackBlogCategoryFilter({ category })}
    />
  );
}
