// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import common from '@/messages/es/common.json';
import catalog from '@/messages/es/catalog.json';
import type { DanceClass } from '@/lib/types';
import ResultadosClient from './ResultadosClient';

const { push, progress } = vi.hoisted(() => ({ push: vi.fn(), progress: vi.fn() }));
let params = 'q=sal&city=Lima&r=1';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(params) }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }), Link: 'a' }));
vi.mock('@/lib/navigation/progress', () => ({ startRouteProgress: progress }));
vi.mock('@/components/Header', () => ({ default: () => null }));
vi.mock('@/components/Footer', () => ({ default: () => null }));
vi.mock('@/components/ClassCard', () => ({ default: () => null }));

function view(count = 1) {
  const classes = Array.from({ length: count }, (_, i) => ({ id: String(i) }) as DanceClass);
  return <NextIntlClientProvider locale="es" messages={{ catalog, common }}>
    <ResultadosClient query="sal" city={new URLSearchParams(params).get('city') ?? undefined} searchStyles={[]}
      interpretedFilters={null} interpretedTags={[]} classes={classes} otherClasses={classes} profesores={[]} academias={[]} />
  </NextIntlClientProvider>;
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  params = 'q=sal&city=Lima&r=1';
  window.dataLayer = [];
  localStorage.clear();
});

it('no duplica historial al cambiar el total y resetea la barra al cambiar solo city o r', () => {
  const { rerender } = render(view(0));
  expect(localStorage.getItem('kynea_recent_searches')).toBeNull();
  rerender(view());
  rerender(view(2));
  expect(window.dataLayer).toHaveLength(1);
  for (const next of ['q=sal&city=Cusco&r=1', 'q=sal&city=Cusco']) {
    fireEvent.click(screen.getByText(catalog.results.searchAgain));
    expect(screen.getByRole('combobox')).toHaveFocus();
    params = next;
    rerender(view(2));
    expect(screen.queryByRole('combobox')).toBeNull();
  }
  expect(window.dataLayer).toHaveLength(3);
});

it('envía una sola búsqueda nueva sin r y conserva city', () => {
  render(view());
  fireEvent.click(screen.getByText(catalog.results.searchAgain));
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: 'salsa' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(push).toHaveBeenCalledExactlyOnceWith('/resultados?q=salsa&city=Lima');
  expect(progress).toHaveBeenCalledOnce();
  expect(window.dataLayer?.filter(e => e.event === 'search')).toHaveLength(1);
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('sincroniza tab con defaultTab al cambiar href para no quedar atrapado en una pestaña vacía anterior', () => {
  const { rerender } = render(view(0));
  // El usuario cambia manualmente a la pestaña "Academias" (vacía)
  const academiesTab = screen.getByRole('button', { name: new RegExp(catalog.results.tabs.academies) });
  fireEvent.click(academiesTab);
  expect(screen.getByText(catalog.results.empty.academiesTitle.replace('{query}', 'sal'))).toBeTruthy();

  // Al cambiar la búsqueda (nuevo href) con resultados de clases, tab vuelve a "Clases"
  params = 'q=zapatillas&city=Lima';
  rerender(
    <NextIntlClientProvider locale="es" messages={{ catalog, common }}>
      <ResultadosClient
        query="zapatillas"
        city="Lima"
        searchStyles={[]}
        interpretedFilters={null}
        interpretedTags={[]}
        classes={[{ id: 'c1' } as DanceClass]}
        otherClasses={[{ id: 'c1' } as DanceClass]}
        profesores={[]}
        academias={[]}
      />
    </NextIntlClientProvider>,
  );
  expect(screen.queryByText(catalog.results.empty.academiesTitle.replace('{query}', 'zapatillas'))).toBeNull();
});
