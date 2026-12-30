// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen, fireEvent } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import common from '@/messages/es/common.json';
import homeMessages from '@/messages/es/home.json';
import HomeCompactSearch from './HomeCompactSearch';

function render(ui: React.ReactElement) {
  const result = rtlRender(
    <NextIntlClientProvider locale="es" messages={{ common, home: homeMessages }}>
      {ui}
    </NextIntlClientProvider>,
  );
  return {
    ...result,
    rerender: (nextUi: React.ReactElement) =>
      result.rerender(
        <NextIntlClientProvider locale="es" messages={{ common, home: homeMessages }}>
          {nextUi}
        </NextIntlClientProvider>,
      ),
  };
}

afterEach(cleanup);

const base = {
  isCompactVisible: true, styles: [{ id: 1, name: 'Salsa', slug: 'salsa' }],
  navigation: { goToStyle: vi.fn(), goToClass: vi.fn(), goToProfile: vi.fn() },
  value: '', onChange: () => {}, onSubmit: () => {}, isAiMode: true, isLoading: false, placeholder: '¿Qué tienes ganas de bailar?' };

describe('HomeCompactSearch', () => {
  it('muestra el placeholder y refleja el valor', () => {
    render(<HomeCompactSearch {...base} value="salsa" />);
    expect(screen.getByRole('combobox')).toHaveValue('salsa');
    expect(screen.getByPlaceholderText('¿Qué tienes ganas de bailar?')).toBeInTheDocument();
  });

  it('avisa los cambios de texto', () => {
    const onChange = vi.fn();
    render(<HomeCompactSearch {...base} onChange={onChange} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'heels' } });
    expect(onChange).toHaveBeenCalledWith('heels');
  });

  it('enviar el formulario llama onSubmit con el texto actual', () => {
    const onSubmit = vi.fn();
    render(<HomeCompactSearch {...base} value="bachata" onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByRole('search'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('no envía mientras está buscando ni con el campo vacío', () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<HomeCompactSearch {...base} value="x" isLoading onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByRole('search'));
    rerender(<HomeCompactSearch {...base} value="   " onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByRole('search'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('permite limpiar el texto con el botón de limpiar', () => {
    const onChange = vi.fn();
    render(<HomeCompactSearch {...base} value="salsa" onChange={onChange} />);
    const clearBtn = screen.getByLabelText('Limpiar búsqueda');
    expect(clearBtn).toBeInTheDocument();
    fireEvent.click(clearBtn);
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('aplica las clases de gradiente de IA cuando isAiMode es true y borde neutral cuando es false', () => {
    const { container, rerender } = render(<HomeCompactSearch {...base} isAiMode={true} />);
    expect(container.querySelector('.ai-border-gradient')).toBeInTheDocument();
    rerender(<HomeCompactSearch {...base} isAiMode={false} />);
    expect(container.querySelector('.ai-border-gradient')).not.toBeInTheDocument();
  });

  it('muestra el texto de buscando cuando isLoading es true', () => {
    render(<HomeCompactSearch {...base} value="salsa" isLoading={true} />);
    expect(screen.getByText('Buscando…')).toBeInTheDocument();
  });
});

it('usa type text y oculta la lista inmediatamente durante la salida del header', () => {
  const { rerender } = render(<HomeCompactSearch {...base} value="s" />);
  const input = screen.getByRole('combobox');
  expect(input).toHaveAttribute('type', 'text');
  fireEvent.focus(input);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input).toHaveAttribute('aria-activedescendant', 'compact-opt-style-1');
  expect(screen.getByLabelText(homeMessages.search.clear)).toBeInTheDocument();
  rerender(<HomeCompactSearch {...base} value="s" isCompactVisible={false} />);
  expect(screen.queryByLabelText(homeMessages.search.clear)).toBeNull();
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(input).not.toHaveAttribute('aria-activedescendant');
  rerender(<HomeCompactSearch {...base} value="s" />);
  expect(input).toHaveAttribute('aria-expanded', 'false');
  fireEvent.focus(input);
  fireEvent.click(screen.getByText('Salsa'));
  expect(base.navigation.goToStyle).toHaveBeenCalledWith(base.styles[0], 's', 'home_compact_autocomplete');
});
