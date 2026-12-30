// @vitest-environment jsdom
import { NextIntlClientProvider } from 'next-intl';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import home from '@/messages/es/home.json';
import common from '@/messages/es/common.json';
import { MobileStyleSearchOverlay } from './MobileSearchOverlays';

const abortSignal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: () => ({ abortSignal }) }) }));
const props = {
  initialQuery: '', isAiMode: true, isOpen: true, shouldRender: true, isLoading: false,
  rotatingPlaceholder: '', quickPrompts: ['Probar hoy'], toggleAiMode: vi.fn(),
  danceStylesWithClasses: ['Salsa', 'Afro', 'Ballet', 'Jazz', 'Heels'].map((name, id) => ({ id, name, slug: name, emoji: '' })),
  onClose: vi.fn(), onSearch: vi.fn(), pickStyle: vi.fn(), goToStyle: vi.fn(), goToClass: vi.fn(), goToProfile: vi.fn(),
};
function view(overrides: Partial<typeof props> = {}) {
  return <NextIntlClientProvider locale="es" messages={{ home, common }}>
    <MobileStyleSearchOverlay {...props} {...overrides} />
  </NextIntlClientProvider>;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

it('usa localQuery y la lista móvil al navegar, con un único Ver todos', () => {
  render(view());
  expect(screen.getByText('Probar hoy')).toBeInTheDocument();
  const input = screen.getByRole('combobox');
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: 's' } });
  expect(screen.queryByText('Probar hoy')).toBeNull();
  expect(screen.getAllByText(/Ver todos/)).toHaveLength(1);
  fireEvent.click(screen.getByText('Salsa'));
  expect(props.goToStyle).toHaveBeenCalledExactlyOnceWith(props.danceStylesWithClasses[0], 's', 'home_mobile_autocomplete');
  expect(props.pickStyle).not.toHaveBeenCalled();
});

it('conserva los cuatro estilos iniciales y pickStyle en clásico', () => {
  render(view({ isAiMode: false }));
  expect(screen.queryByText('Heels')).toBeNull();
  expect(screen.getByText('Jazz')).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'h' } });
  fireEvent.click(screen.getByText('Heels'));
  expect(props.pickStyle).toHaveBeenCalledWith('Heels');
  expect(props.goToStyle).not.toHaveBeenCalled();
});

it('pasa el texto editado al elegir un perfil y cancela al salir', async () => {
  abortSignal.mockResolvedValueOnce({ data: { classes: [], profiles: [
    { id: 'p', slug: 'jose', name: 'José', role: 'profesor', photo_url: null },
  ] } }).mockReturnValueOnce(new Promise(() => {}));
  const { rerender } = render(view({ initialQuery: 'otra' }));
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'Jos' } });
  fireEvent.click(await screen.findByText('José'));
  expect(props.goToProfile).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), 'Jos', 'home_mobile_autocomplete');
  fireEvent.change(input, { target: { value: 'José' } });
  await vi.waitFor(() => expect(abortSignal).toHaveBeenCalledTimes(2));
  rerender(view({ isOpen: false }));
  expect(abortSignal.mock.calls[1][0].aborted).toBe(true);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(input).not.toHaveFocus();
});

it('mantiene las sugerencias y la petición al ocultar el teclado móvil', async () => {
  abortSignal.mockResolvedValueOnce({ data: { classes: [], profiles: [
    { id: 'p', slug: 'sara', name: 'Sara', role: 'profesor', photo_url: null },
  ] } });
  render(view());
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'sa' } });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.blur(input);
  expect(input).not.toHaveAttribute('aria-activedescendant');
  expect(screen.getAllByRole('option')[0]).toHaveTextContent(/Ver todos/);
  expect(screen.getByText('Salsa')).toBeInTheDocument();
  fireEvent.click(await screen.findByText('Sara'));
  expect(props.goToProfile).toHaveBeenCalledWith(expect.objectContaining({ id: 'p' }), 'sa', 'home_mobile_autocomplete');
  expect(screen.queryByRole('listbox')).toBeNull();
});

it('abre con texto previo aunque se ignore autoFocus y respeta Escape, limpieza y cierre', () => {
  vi.spyOn(HTMLInputElement.prototype, 'focus').mockImplementation(() => {});
  const { rerender } = render(view({ initialQuery: 's' }));
  const input = screen.getByRole('combobox');
  expect(input).not.toHaveFocus();
  expect(screen.getByText('Salsa')).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  rerender(view({ initialQuery: 's', isOpen: false }));
  expect(screen.queryByRole('listbox')).toBeNull();
  rerender(view({ initialQuery: 's' }));
  expect(screen.getByText('Salsa')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText(home.search.clear));
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(screen.getByText('Probar hoy')).toBeInTheDocument();
});
