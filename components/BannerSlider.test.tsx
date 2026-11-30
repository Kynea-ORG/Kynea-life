// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

vi.mock('@/components/SmartImage', () => ({ default: () => null }));

import BannerSlider, { type BannerSlide } from './BannerSlider';

const slides: BannerSlide[] = [
  { id: 'a', href: '/clases/a', title: 'Clase A' },
  { id: 'b', href: 'https://marca.com', title: 'Marca B', sponsored: true },
  { id: 'c', href: '/clases/c', title: 'Clase C' },
];
const visible = () => screen.getAllByRole('link').filter(l => l.getAttribute('aria-hidden') === 'false').map(l => l.textContent);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('BannerSlider', () => {
  it('sin banners no dibuja nada', () => {
    const { container } = render(<BannerSlider slides={[]} ariaLabel="x" />);
    expect(container.firstChild).toBeNull();
  });

  it('muestra el primero y avanza solo cada N ms', () => {
    render(<BannerSlider slides={slides} ariaLabel="x" autoplayMs={1000} />);
    expect(visible()[0]).toContain('Clase A');
    act(() => { vi.advanceTimersByTime(1000); });
    expect(visible()[0]).toContain('Marca B');
  });

  it('las flechas y los puntos navegan, con vuelta al inicio y al final', () => {
    render(<BannerSlider slides={slides} ariaLabel="x" autoplayMs={0} />);
    fireEvent.click(screen.getByLabelText('Anterior'));
    expect(visible()[0]).toContain('Clase C');
    fireEvent.click(screen.getByLabelText('Siguiente'));
    expect(visible()[0]).toContain('Clase A');
    fireEvent.click(screen.getByLabelText('Ir al banner 2'));
    expect(visible()[0]).toContain('Marca B');
  });

  it('un banner patrocinado abre en pestaña nueva con rel="sponsored"', () => {
    render(<BannerSlider slides={slides} ariaLabel="x" autoplayMs={0} />);
    const link = screen.getAllByRole('link', { hidden: true }).find(l => l.textContent?.includes('Marca B'))!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('sponsored');
  });

  it('la etiqueta "Publicidad" solo sale en las páginas que la llevan', () => {
    render(<BannerSlider slides={[slides[0], { ...slides[1], tag: 'Publicidad' }]} ariaLabel="x" autoplayMs={0} />);
    expect(screen.getAllByText('Publicidad', { exact: true, ignore: 'aside' })).toHaveLength(1);
  });

  it('con un solo banner no muestra flechas ni puntos', () => {
    render(<BannerSlider slides={[slides[0]]} ariaLabel="x" />);
    expect(screen.queryByLabelText('Siguiente')).toBeNull();
  });
});
