import { expect, it, vi } from 'vitest';
import ResultadosPage from './page';

const { published, search, profiles } = vi.hoisted(() => ({
  published: vi.fn(), search: vi.fn(), profiles: vi.fn(),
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
vi.mock('@/lib/catalog/queries', () => ({ fetchDanceStyles: async () => [
  { id: 1, name: 'Salsa', slug: 'salsa', emoji: '💃' },
  { id: 2, name: 'Danza', slug: 'danza', translations: { en: 'Dance', pt: 'Dança' } },
  { id: 3, name: 'Otro', slug: 'otro', translations: { en: 'Other' } },
] }));
vi.mock('./ResultadosClient', () => ({ default: () => null }));

it('comparte el catálogo entre IA, perfil y predictor, manteniendo traducciones completas fuera del predictor', async () => {
  const classes = [{ id: 'c', style: 'Salsa', secondaryStyles: [{ name: 'Danza' }], teacher: { id: 't' } }];
  published.mockResolvedValue(classes);
  profiles.mockResolvedValue([{ id: 't', type: 'profesor', name: 'Ana' }]);
  search.mockImplementation(async (_query, { loadCatalog }) => ({ classes: await loadCatalog() }));
  const page = await ResultadosPage({ params: Promise.resolve({ locale: 'en' }), searchParams: Promise.resolve({ q: 'Ana' }) });
  const props = page.props.children.props;
  expect(published).toHaveBeenCalledOnce();
  expect(props.teacherClasses).toEqual(classes);
  expect(props.searchStyles).toEqual([
    { id: 1, name: 'Salsa', slug: 'salsa' },
    { id: 2, name: 'Danza', slug: 'danza', translations: { en: 'Dance' } },
  ]);
  expect(props.styleTranslations.Otro.en).toBe('Other');
  expect(props.styleTranslations.Danza.pt).toBe('Dança');
});

it('no reincorpora clases de otro tipo al destacar un perfil', async () => {
  const classes = ['taller', 'evento'].map(type => ({ id: type, type, style: 'Salsa', teacher: { id: 't' } }));
  published.mockResolvedValue(classes);
  profiles.mockResolvedValue([{ id: 't', type: 'profesor', name: 'Ana' }]);
  search.mockResolvedValue({ classes: [], interpretation: { filters: { type: 'evento' } } });
  const page = await ResultadosPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve({ q: 'evento Ana' }) });
  expect(page.props.children.props.classes).toEqual([classes[1]]);
});

it('recupera organizadores externos cuando la IA supone que tienen perfil', async () => {
  const external = { id: 'e1', type: 'evento', style: 'Salsa', teacher: { id: 'external-organizer' } };
  published.mockImplementation(async filters => filters?.query ? [external] : []);
  profiles.mockResolvedValue([]);
  search.mockResolvedValue({ classes: [], interpretation: { isDirectProfileSearch: true, filters: {} } });
  const page = await ResultadosPage({ params: Promise.resolve({ locale: 'es' }), searchParams: Promise.resolve({ q: 'Colectivo' }) });
  expect(page.props.children.props.classes).toEqual([external]);
});
