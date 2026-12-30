// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import common from '@/messages/es/common.json';
import catalog from '@/messages/es/catalog.json';
import ResultadosSearchBar from './ResultadosSearchBar';

const { push, abortSignal, progress } = vi.hoisted(() => ({ push: vi.fn(), abortSignal: vi.fn(), progress: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/navigation/progress', () => ({ startRouteProgress: progress }));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: () => ({ abortSignal }) }) }));

function setup() {
  const styles = [{ id: 7, name: 'Danza & Ritmo', slug: 'danza-ritmo', translations: { es: 'Ritmo' } }];
  render(<NextIntlClientProvider locale="es" messages={{ common, catalog }}>
    <ResultadosSearchBar autoFocus styles={styles} city="La Paz" />
  </NextIntlClientProvider>);
  return screen.getByRole('combobox', { name: catalog.results.searchBarAria });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.dataLayer = [];
  localStorage.clear();
});

it('solo abre tras edición con foco y cierra al borrar o escapar', () => {
  const input = setup();
  expect(input).toHaveFocus();
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(input, { target: { value: 'r' } });
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  expect(input).not.toHaveAttribute('aria-activedescendant');
  fireEvent.keyDown(input, { key: 'Escape' });
  fireEvent.blur(input);
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.change(input, { target: { value: 'ri' } });
  fireEvent.click(screen.getByLabelText(catalog.results.clearSearch));
  expect(input).toHaveValue('');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('la etiqueta traducida usa el nombre canónico en URL e historial', () => {
  const input = setup();
  fireEvent.change(input, { target: { value: 'r' } });
  fireEvent.click(screen.getByText('Ritmo'));
  expect(push).toHaveBeenCalledExactlyOnceWith('/clases?style=Danza+%26+Ritmo');
  expect(progress).toHaveBeenCalledOnce();
  expect(localStorage.getItem('kynea_recent_searches')).toContain('Danza & Ritmo');
});

it('Ver todos conserva ciudad, emite solo search y no pregraba historial', () => {
  fireEvent.change(setup(), { target: { value: 'mañana' } });
  fireEvent.click(screen.getByText(/Ver todos/));
  expect(push).toHaveBeenCalledExactlyOnceWith('/resultados?q=ma%C3%B1ana&city=La+Paz');
  expect(progress).toHaveBeenCalledOnce();
  expect(window.dataLayer).toEqual([{ event: 'search', search_term: 'mañana', city: 'La Paz' }]);
  expect(localStorage.getItem('kynea_recent_searches')).toBeNull();
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('abre la academia y registra su origen sin disparar un submit', async () => {
  abortSignal.mockResolvedValueOnce({ data: { classes: [], profiles: [
    { id: 'a', slug: 'rumba', role: 'academia', name: 'Rumba', photo_url: null },
  ] } });
  fireEvent.change(setup(), { target: { value: 'Rum' } });
  fireEvent.click(await screen.findByText('Rumba'));
  expect(push).toHaveBeenCalledExactlyOnceWith('/academias/rumba');
  expect(window.dataLayer).toEqual([
    expect.objectContaining({ event: 'select_profile', list_name: 'resultados_search_autocomplete' }),
    expect.objectContaining({ event: 'recent_search_added', class_style: '', search_term: 'Rum' }),
  ]);
});
