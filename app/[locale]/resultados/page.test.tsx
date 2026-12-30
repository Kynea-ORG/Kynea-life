import { expect, it, vi } from 'vitest';
import ResultadosPage from './page';

const { published, search, profiles, danceStyles } = vi.hoisted(() => ({
  published: vi.fn(), search: vi.fn(), profiles: vi.fn(), danceStyles: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(), getTranslations: async () => vi.fn(), getMessages: async () => ({}),
}));
vi.mock('@/i18n/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/i18n/request', () => ({ pickNamespaces: () => ({}) }));
vi.mock('@/lib/ai/searchService', () => ({ searchClassesWithAi: search }));
vi.mock('@/lib/classes/queries', () => ({ fetchPublishedClasses: published }));
vi.mock('@/lib/profiles/queries', () => ({ searchProfilesByName: profiles }));
vi.mock('@/lib/catalog/queries', () => ({ fetchDanceStyles: danceStyles }));
vi.mock('./ResultadosClient', () => ({ default: () => null }));

const DEFAULT_STYLES = [
  { id: 1, name: 'Salsa', slug: 'salsa', emoji: '💃' },
  { id: 2, name: 'Danza', slug: 'danza', translations: { en: 'Dance', pt: 'Dança' } },
  { id: 3, name: 'Otro', slug: 'otro', translations: { en: 'Other' } },
];

it('comparte catálogo y estilos entre IA, perfil y predictor, manteniendo traducciones completas fuera del predictor', async () => {
  danceStyles.mockReset();
  published.mockReset();
  danceStyles.mockResolvedValue(DEFAULT_STYLES);
  const classes = [{ id: 'c', style: 'Salsa', secondaryStyles: [{ name: 'Danza' }], teacher: { id: 't' } }];
  published.mockResolvedValue(classes);
  profiles.mockResolvedValue([{ id: 't', type: 'profesor', name: 'Ana' }]);
  search.mockImplementation(async (_query, { loadCatalog, loadDanceStyles }) => {
    await loadDanceStyles();
    return { classes: await loadCatalog() };
  });
  const page = await ResultadosPage({ params: Promise.resolve({ locale: 'en' }), searchParams: Promise.resolve({ q: 'Ana' }) });
  const props = page.props.children.props;
  expect(published).toHaveBeenCalledOnce();
  expect(danceStyles).toHaveBeenCalledOnce();
  expect(props.teacherClasses).toEqual(classes);
  expect(props.searchStyles).toEqual([
    { id: 1, name: 'Salsa', slug: 'salsa' },
    { id: 2, name: 'Danza', slug: 'danza', translations: { en: 'Dance' } },
  ]);
  expect(props.styleTranslations.Otro.en).toBe('Other');
  expect(props.styleTranslations.Danza.pt).toBe('Dança');
});

it('no reincorpora clases de otro tipo al destacar un perfil', async () => {
  danceStyles.mockResolvedValue(DEFAULT_STYLES);
  const classes = ['taller', 'evento'].map(type => ({ id: type, type, style: 'Salsa', teacher: { id: 't' } }));
  published.mockResolvedValue(classes);
  profiles.mockResolvedValue([{ id: 't', type: 'profesor', name: 'Ana' }]);
  search.mockResolvedValue({ classes: [], interpretation: { filters: { type: 'evento' } } });
  const page = await ResultadosPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve({ q: 'evento Ana' }) });
  expect(page.props.children.props.classes).toEqual([classes[1]]);
});

it('recupera organizadores externos cuando la IA supone que tienen perfil', async () => {
  danceStyles.mockResolvedValue(DEFAULT_STYLES);
  const external = { id: 'e1', type: 'evento', style: 'Salsa', teacher: { id: 'external-organizer' } };
  published.mockImplementation(async filters => filters?.query ? [external] : []);
  profiles.mockResolvedValue([]);
  search.mockResolvedValue({ classes: [], interpretation: { isDirectProfileSearch: true, filters: {} } });
  const page = await ResultadosPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve({ q: 'Colectivo' }) });
  expect(page.props.children.props.classes).toEqual([external]);
});

it('mantiene presupuesto post-IA independiente aunque searchClassesWithAi tarde en frío', async () => {
  vi.useFakeTimers();
  try {
    danceStyles.mockResolvedValue(DEFAULT_STYLES);
    const external = { id: 'e-cold', type: 'taller', style: 'Flamenco', teacher: { id: 'org-1' } };
    published.mockImplementation(filters => {
      if (filters?.query) {
        return new Promise(resolve => setTimeout(() => resolve([external]), 400));
      }
      return Promise.resolve([]);
    });
    profiles.mockResolvedValue([]);
    search.mockImplementation(() => new Promise(resolve => {
      setTimeout(() => resolve({ classes: [], interpretation: { isDirectProfileSearch: true, filters: {} } }), 2500);
    }));

    const pagePromise = ResultadosPage({
      params: Promise.resolve({ locale: 'es' }),
      searchParams: Promise.resolve({ q: 'castañuelas' }),
    });
    await vi.advanceTimersByTimeAsync(3500);
    const page = await pagePromise;
    expect(page.props.children.props.classes).toEqual([external]);
  } finally {
    vi.useRealTimers();
  }
});

it('conserva estado vacío limpio con suggestedStyles cuando la búsqueda híbrida devuelve 0 clases', async () => {
  danceStyles.mockReset();
  published.mockReset();
  danceStyles.mockResolvedValue(DEFAULT_STYLES);
  published.mockResolvedValue([{ id: 'c1', style: 'Salsa', teacher: { id: 't1' } }]);
  profiles.mockResolvedValue([]);
  search.mockResolvedValue({
    classes: [],
    aiSummary: 'No encontramos clases para tu búsqueda.',
    matchBadges: [],
    interpretation: { isOutOfDomain: false, filters: {}, matchBadges: [], isDirectProfileSearch: false },
  });

  const page = await ResultadosPage({
    params: Promise.resolve({ locale: 'es' }),
    searchParams: Promise.resolve({ q: 'patines' }),
  });
  const props = page.props.children.props;
  expect(props.classes).toEqual([]);
  expect(props.isOutOfDomain).toBe(false);
  expect(props.suggestedStyles).toEqual(['Salsa']);
});
