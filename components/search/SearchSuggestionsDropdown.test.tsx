// @vitest-environment jsdom
import { useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import common from '@/messages/es/common.json';
import { useSearchCombobox } from './SearchSuggestionsDropdown';

const abortSignal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: () => ({ abortSignal }) }) }));
const navigation = { goToStyle: vi.fn(), goToClass: vi.fn(), goToProfile: vi.fn() };
const onSubmit = vi.fn();
const styles = [{ id: 7, name: 'Salsa', slug: 'salsa' }];

function Harness() {
  const [query, onChange] = useState('');
  const search = useSearchCombobox({ instanceId: 'hero', query, styles, enabled: true, navigation, onSubmit, onChange });
  return <form role="search" onSubmit={search.submit}>
    <input {...search.inputProps} value={query} />
    {search.dropdown}
  </form>;
}

function setup() {
  render(<NextIntlClientProvider locale="es" messages={{ common }}><Harness /></NextIntlClientProvider>);
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  return input;
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it('no preselecciona, enlaza IDs y permite recorrer en ambos sentidos y confirmar', () => {
  const input = setup();
  fireEvent.change(input, { target: { value: 'S' } });
  const list = screen.getByRole('listbox');
  expect(list).toHaveAttribute('id', input.getAttribute('aria-controls'));
  expect(input).not.toHaveAttribute('aria-activedescendant');
  expect(fireEvent.mouseDown(screen.getByText('Salsa'))).toBe(false);
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  expect(input).toHaveAttribute('aria-activedescendant', 'hero-opt-see-all');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input).toHaveAttribute('aria-activedescendant', 'hero-opt-style-7');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(navigation.goToStyle).toHaveBeenCalledExactlyOnceWith(styles[0], 'S', 'home_search_autocomplete');
  expect(onSubmit).not.toHaveBeenCalled();
  expect(input).not.toHaveAttribute('aria-activedescendant');
  expect(list).not.toBeInTheDocument();
});

it('Escape conserva el texto, Tab deja avanzar y Enter sin selección no elige el estilo', () => {
  const input = setup();
  fireEvent.change(input, { target: { value: 's' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input).toHaveValue('s');
  expect(input).toHaveAttribute('aria-expanded', 'false');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(fireEvent.keyDown(input, { key: 'Tab' })).toBe(true);
  expect(input).not.toHaveAttribute('aria-controls');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(navigation.goToStyle).not.toHaveBeenCalled();
});

it('ignora Enter y submit de IME y no bloquea el envío durante el debounce', () => {
  const input = setup();
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: 'sal' } });
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  fireEvent.submit(screen.getByRole('search'));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.compositionEnd(input);
  expect(screen.getByText('Buscando…')).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(abortSignal).not.toHaveBeenCalled();
});

it('anuncia un vacío confirmado fuera de la lista y Ver todos delega al submit', async () => {
  abortSignal.mockResolvedValueOnce({ data: { classes: [], profiles: [] } });
  const input = setup();
  fireEvent.change(input, { target: { value: 'zzz' } });
  expect(screen.queryByText('Sin coincidencias')).toBeNull();
  const status = await screen.findByText('Sin coincidencias');
  expect(status).toHaveAttribute('aria-live', 'polite');
  expect(screen.getByRole('listbox')).not.toContainElement(status);
  fireEvent.click(screen.getByRole('option'));
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(navigation.goToProfile).not.toHaveBeenCalled();
});

it('mantiene la misma región de anuncios desde antes de pegar hasta después de cerrar', () => {
  const input = setup();
  const status = document.querySelector<HTMLElement>('[aria-live="polite"]');
  expect(status).toBeEmptyDOMElement();
  fireEvent.change(input, { target: { value: 'sal' } });
  expect(status).toHaveTextContent(common.searchPredict.searching);
  expect(screen.getByRole('listbox')).not.toContainElement(status);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(status).toBeInTheDocument();
  expect(status).toBeEmptyDOMElement();
});
