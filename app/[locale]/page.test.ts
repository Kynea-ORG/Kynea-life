import { describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
}));

vi.mock('next/server', () => ({
  after: vi.fn(),
}));

vi.mock('next-intl', () => ({
  hasLocale: (locales: readonly string[], locale: string) => locales.includes(locale),
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('next-intl/server', () => ({
  getMessages: async () => ({}),
  setRequestLocale: vi.fn(),
}));

vi.mock('@/lib/classes/queries', () => ({ fetchPublishedClasses: async () => [] }));
vi.mock('@/lib/classes/homeRecommendations', () => ({ selectHomeRecommendedClasses: () => [] }));
vi.mock('@/lib/profiles/queries', () => ({ fetchFeaturedProfiles: async () => [] }));
vi.mock('@/lib/catalog/queries', () => ({ fetchDanceStyles: async () => [] }));
vi.mock('@/lib/stats/queries', () => ({ fetchHomeStats: async () => ({}) }));
vi.mock('@/lib/search/catalogSignals', () => ({
  getHomeCatalogAiSuggestions: async () => ({ suggestions: [], source: 'cache' }),
  refreshCatalogAiSuggestions: vi.fn(),
}));
vi.mock('@/lib/supabase/public', () => ({ getPublicClient: () => ({}) }));
vi.mock('@/lib/blog/queries', () => ({ fetchPublishedPosts: async () => [] }));
vi.mock('@/lib/blog/highlight', () => ({ toBlogHighlight: () => null }));
vi.mock('@/lib/profiles/women', () => ({
  fetchWomanTeacherIds: async () => [],
  countClassesTaughtBy: () => 0,
  shouldShowWomenSection: () => false,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }),
}));
vi.mock('@/i18n/request', () => ({ pickNamespaces: () => ({}) }));
vi.mock('./HomeClient', () => ({ default: () => null }));
vi.mock('@/components/AuthErrorBanner', () => ({ default: () => null }));

import Page from './page';

function collectElements(node: ReactNode, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    node.forEach(child => collectElements(child, out));
  } else if (isValidElement(node)) {
    out.push(node);
    const props = node.props as { children?: ReactNode };
    if (props.children) collectElements(props.children, out);
  }
  return out;
}

describe('app/[locale]/page.tsx JSON-LD', () => {
  it('Organization sameAs matches Footer social links without Facebook', async () => {
    const tree = await Page({ params: Promise.resolve({ locale: 'es' }) });
    const elements = collectElements(tree);
    const script = elements.find(
      el => el.type === 'script' && (el.props as { type?: string }).type === 'application/ld+json',
    );
    expect(script).toBeDefined();
    const jsonLd = JSON.parse((script!.props as { dangerouslySetInnerHTML: { __html: string } }).dangerouslySetInnerHTML.__html);
    const organization = jsonLd['@graph'].find((item: { '@type': string }) => item['@type'] === 'Organization');

    expect(organization.sameAs).toEqual([
      'https://www.instagram.com/kynea.dance/',
      'https://www.youtube.com/@kynea-dance',
      'https://www.tiktok.com/@kynea.dance',
      'https://open.spotify.com/show/5vXXsP2kPsyxzUdeArxyJf',
    ]);
    expect(organization.sameAs.join(' ')).not.toContain('facebook.com');
  });
});
