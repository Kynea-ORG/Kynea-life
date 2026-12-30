// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { afterEach } from 'vitest';
import { NextIntlClientProvider } from 'next-intl';
import commonMessages from '@/messages/es/common.json';
import headerMessages from '@/messages/es/header.json';
import homeMessages from '@/messages/es/home.json';
import HomeClient, { FeaturedCategoryRow } from './HomeClient';
import type { DanceClass } from '@/lib/types';

const messages = { common: commonMessages, header: headerMessages, home: homeMessages };
const render = (ui: React.ReactElement) =>
  rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

const pushMock = vi.fn();
const abortSignal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: () => ({ abortSignal }) }) }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

vi.mock('@/components/ClassCard', () => ({
  default: ({ cls }: { cls: DanceClass }) => <div data-testid="class-card">{cls.id}</div>,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
  window.dataLayer = [];
});

function makeClass(id: string): DanceClass {
  return { id, style: 'Heels' } as DanceClass;
}

describe('FeaturedCategoryRow', () => {
  it('renders nothing when there are no classes for the style', () => {
    const { container } = render(<FeaturedCategoryRow style="Heels" classes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the style heading and one card per class', () => {
    render(<FeaturedCategoryRow style="Heels" classes={[makeClass('1'), makeClass('2')]} />);

    expect(screen.getByRole('heading', { name: 'Heels' })).toBeInTheDocument();
    expect(screen.getAllByTestId('class-card')).toHaveLength(2);
  });

  it('links "Ver todas" to the style-filtered classes page', () => {
    render(<FeaturedCategoryRow style="Contemporáneo" classes={[makeClass('1')]} />);

    // Dos accesos: el enlace de la cabecera y, solo en mobile, la tarjeta final del carrusel.
    const links = screen.getAllByRole('link', { name: /Ver todas/ });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('href', `/clases?style=${encodeURIComponent('Contemporáneo')}`);
    }
  });

  it('el carrusel termina con una tarjeta "Ver todas las clases" solo para mobile', () => {
    render(<FeaturedCategoryRow style="Heels" classes={[makeClass('1')]} />);

    const tile = screen.getByRole('link', { name: 'Ver todas las clases' });
    expect(tile.className).toContain('md:hidden');
  });
});

describe('HomeClient AI Search Default Experience', () => {
  const defaultProps = {
    danceStylesWithClasses: [{ id: 1, name: 'Salsa', slug: 'salsa', emoji: '💃' }],
    recommendedClasses: [],
    featuredCategories: [],
    initialTeachers: [],
    initialAcademias: [],
    danceStyles: [{ id: 1, name: 'Salsa', slug: 'salsa', emoji: '💃' }],
    stats: { classes: 10, teachers: 5, styles: 1, cities: 1, cityNames: ['Lima'] },
    userRole: null as null,
  };

  it('descarta la barra compacta al cruzar a móvil y volver arriba antes de 240 ms', () => {
    const media = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal('matchMedia', () => media);
    let reportHeroOut: (() => void) | undefined;
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: unknown[]) => void, options?: IntersectionObserverInit) {
        if (options?.rootMargin === '-64px 0px 0px 0px') {
          reportHeroOut = () => callback([{ isIntersecting: false, boundingClientRect: { top: -80, height: 70 } }]);
        }
      }
      observe() {}
      disconnect() {}
    });
    const { container } = render(<HomeClient {...defaultProps} />);
    const compact = () => container.querySelector('header input[role="combobox"]');
    act(() => reportHeroOut?.());
    expect(compact()).toBeInTheDocument();
    act(() => { media.matches = false; media.dispatchEvent(new Event('change')); });
    expect(compact()).toBeNull();
    // Al volver a 768, antes de que se entregue la nueva observación del hero.
    act(() => { media.matches = true; media.dispatchEvent(new Event('change')); });
    expect(compact()).toBeNull();
    expect(container.querySelector('.animate-header-slide-out')).toBeNull();
  });

  it('permite elegir un estilo con una letra y registra el destino canónico', () => {
    render(<HomeClient {...defaultProps} />);
    const input = screen.getByRole('combobox', { name: homeMessages.search.ariaInput });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'S' } });
    fireEvent.click(screen.getByRole('option', { name: 'Salsa' }));
    expect(pushMock).toHaveBeenCalledExactlyOnceWith('/clases?style=Salsa');
    expect(window.dataLayer).toContainEqual(expect.objectContaining({ event: 'recent_search_added', class_style: 'Salsa' }));
  });

  it('navega con slug archivado y registra una clase de organizador externo', async () => {
    abortSignal.mockResolvedValueOnce({ data: { classes: [{
      id: 'c', title: 'Salsa noche', type: 'evento', slug: 'noche', teacher_id: null, style_slug: 'antiguo', main_style: null,
    }], profiles: [] } });
    render(<HomeClient {...defaultProps} />);
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Sal' } });
    fireEvent.click(await screen.findByText('Salsa noche'));
    expect(pushMock).toHaveBeenCalledExactlyOnceWith('/antiguo/evento/noche');
    expect(window.dataLayer).toContainEqual(expect.objectContaining({
      event: 'select_item', class_style: '', teacher_id: 'external-organizer', list_name: 'home_search_autocomplete',
    }));
  });

  it('Enter sin selección envía una vez el texto original y vacío va al catálogo', () => {
    render(<HomeClient {...defaultProps} />);
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: ' SálSa  ahora ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(pushMock).toHaveBeenCalledExactlyOnceWith('/resultados?q=S%C3%A1lSa++ahora');
    expect(window.dataLayer?.filter(e => e.event === 'search')).toHaveLength(1);
    expect(localStorage.getItem('kynea_recent_searches')).toBeNull();
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(pushMock).toHaveBeenLastCalledWith('/clases');
  });

  it('renders with intelligent AI search as the default experience with Descubrir button', async () => {
    render(<HomeClient {...defaultProps} />);

    // In default AI mode, classic city search input is not rendered
    expect(screen.queryByPlaceholderText('¿Dónde bailas?')).not.toBeInTheDocument();

    // Mode toggle button is eliminated
    expect(screen.queryByRole('button', { name: /Modo IA/i })).not.toBeInTheDocument();

    // Submit button says Buscar
    const submitButtons = screen.getAllByRole('button', { name: /Buscar/i });
    expect(submitButtons.length).toBeGreaterThan(0);

    // Micro-label is present
    expect(screen.getAllByText('¿Qué tienes ganas de bailar?').length).toBeGreaterThan(0);

    // Búsqueda inteligente suggestions header is present
    expect(screen.getByText(/Búsqueda inteligente, prueba sugerencias como:/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Salsa o bachata este fin de semana/i })).toBeInTheDocument();

    // Typing in the search input updates value and submits via router
    const input = screen.getAllByRole('combobox')[0];
    fireEvent.change(input, { target: { value: 'salsa en Miraflores' } });
    expect(input).toHaveValue('salsa en Miraflores');

    fireEvent.click(submitButtons[0]);
    expect(pushMock).toHaveBeenCalledWith(expect.stringContaining('salsa+en+Miraflores'));
  });
});

