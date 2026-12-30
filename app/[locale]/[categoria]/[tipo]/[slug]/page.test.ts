import { describe, it, expect, vi, beforeEach } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import type { DanceClass } from '@/lib/types';

const notFound = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

vi.mock('next/navigation', () => ({
  notFound: () => notFound(),
  permanentRedirect: vi.fn(),
}));

vi.mock('next-intl', () => ({
  hasLocale: (locales: readonly string[], locale: string) => locales.includes(locale),
  NextIntlClientProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('next-intl/server', () => ({
  getMessages: async () => ({}),
  getTranslations: async () => (key: string) => key,
  setRequestLocale: vi.fn(),
}));

vi.mock('@/lib/classes/queries', () => ({
  fetchClassBySlugOrId: vi.fn(),
  fetchSimilarActiveClasses: vi.fn(),
}));

vi.mock('@/lib/flags/server', () => ({
  getGlobalFlagStatuses: async () => ({
    bookings: { status: 'on', roleModes: { alumno: 'all' } },
  }),
}));

vi.mock('@/i18n/request', () => ({ pickNamespaces: () => ({}) }));
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => ({ isLoggedIn: false, user: null }) }));
vi.mock('./ClaseDetailClient', () => ({ default: () => null }));

import * as classesQueries from '@/lib/classes/queries';
import ClaseDetailPage, { generateMetadata } from './page';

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

function makeClass(over: Partial<DanceClass> = {}): DanceClass {
  return {
    id: 'cls-1',
    slug: 'salsa-finalizada',
    type: 'taller',
    title: 'Salsa Finalizada',
    style: 'Salsa',
    styleSlug: 'salsa',
    secondaryStyles: [],
    shortDescription: 'Clase de salsa',
    fullDescription: 'Clase de salsa',
    city: 'Lima',
    district: 'Miraflores',
    startDate: '2020-01-10',
    endDate: '2020-02-10',
    price: 100,
    currency: 'PEN',
    status: 'published',
    teacher: {
      id: 't1',
      slug: 'ana',
      name: 'Ana',
      type: 'profesor',
      role: 'profesor',
    },
    ...over,
  } as unknown as DanceClass;
}

const params = Promise.resolve({
  locale: 'es',
  categoria: 'salsa',
  tipo: 'taller',
  slug: 'salsa-finalizada',
});

describe('ClaseDetailPage · SEO de clases finalizadas', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generateMetadata no marca noindex para una clase publicada finalizada', async () => {
    vi.mocked(classesQueries.fetchClassBySlugOrId).mockResolvedValue(makeClass());

    const metadata = await generateMetadata({ params });

    expect(metadata.robots).toBeUndefined();
    expect(notFound).not.toHaveBeenCalled();
  });

  it('generateMetadata sigue llamando notFound para borradores', async () => {
    vi.mocked(classesQueries.fetchClassBySlugOrId).mockResolvedValue(
      makeClass({ status: 'draft' as DanceClass['status'] }),
    );

    await expect(generateMetadata({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('JSON-LD de una clase finalizada marca la oferta como Discontinued y acepta similares', async () => {
    vi.mocked(classesQueries.fetchClassBySlugOrId).mockResolvedValue(makeClass());
    vi.mocked(classesQueries.fetchSimilarActiveClasses).mockResolvedValue([
      makeClass({ id: 'cls-active', slug: 'salsa-activa', endDate: '2099-12-31' }),
    ]);

    const tree = await ClaseDetailPage({ params });
    const elements = collectElements(tree);
    const script = elements.find(
      el => el.type === 'script' && (el.props as { type?: string }).type === 'application/ld+json',
    );
    expect(script).toBeDefined();
    const jsonLd = JSON.parse(
      (script!.props as { dangerouslySetInnerHTML: { __html: string } }).dangerouslySetInnerHTML.__html,
    );

    expect(jsonLd.offers.availability).toBe('https://schema.org/Discontinued');
    expect(classesQueries.fetchSimilarActiveClasses).toHaveBeenCalledWith(expect.objectContaining({ id: 'cls-1' }), 4);
  });

  it('JSON-LD de una clase activa no marca disponibilidad discontinuada', async () => {
    vi.mocked(classesQueries.fetchClassBySlugOrId).mockResolvedValue(
      makeClass({ endDate: '2099-12-31' }),
    );

    const tree = await ClaseDetailPage({ params });
    const elements = collectElements(tree);
    const script = elements.find(
      el => el.type === 'script' && (el.props as { type?: string }).type === 'application/ld+json',
    );
    const jsonLd = JSON.parse(
      (script!.props as { dangerouslySetInnerHTML: { __html: string } }).dangerouslySetInnerHTML.__html,
    );

    expect(jsonLd.offers.availability).toBeUndefined();
    expect(classesQueries.fetchSimilarActiveClasses).not.toHaveBeenCalled();
  });
});
