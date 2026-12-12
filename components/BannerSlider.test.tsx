// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';

vi.mock('@/components/SmartImage', () => ({
  default: ({ src, loading }: { src: string; loading?: string }) => (
    <div data-testid="slide-img" data-src={src} data-loading={loading ?? 'eager'} />
  ),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

import BannerSlider, { type BannerSlide } from './BannerSlider';

const slides: BannerSlide[] = [
  { id: 'a', href: '/clases/a', title: 'Clase A', image: '/a.jpg' },
  { id: 'b', href: 'https://marca.com', title: 'Marca B', sponsored: true, image: '/b.jpg' },
  { id: 'c', href: '/clases/c', title: 'Clase C', image: '/c.jpg' },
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

  it('solo monta la imagen del slide activo al inicio y carga lazy al avanzar', () => {
    render(<BannerSlider slides={slides} ariaLabel="x" autoplayMs={0} priority />);
    const initialImgs = screen.getAllByTestId('slide-img');
    expect(initialImgs).toHaveLength(1);
    expect(initialImgs[0].getAttribute('data-src')).toBe('/a.jpg');

    fireEvent.click(screen.getByLabelText('Siguiente'));
    const nextImgs = screen.getAllByTestId('slide-img');
    expect(nextImgs).toHaveLength(2);
    expect(nextImgs[1].getAttribute('data-src')).toBe('/b.jpg');
    expect(nextImgs[1].getAttribute('data-loading')).toBe('lazy');
  });

  it('acota el índice cuando slides.length se reduce', () => {
    const { rerender } = render(<BannerSlider slides={slides} ariaLabel="x" autoplayMs={0} />);
    fireEvent.click(screen.getByLabelText('Ir al banner 3'));
    expect(visible()[0]).toContain('Clase C');

    rerender(<BannerSlider slides={[slides[0]]} ariaLabel="x" autoplayMs={0} />);
    expect(visible()[0]).toContain('Clase A');
  });

  it('ignora scroll vertical en swipe y responde solo a swipe horizontal', () => {
    render(<BannerSlider slides={slides} ariaLabel="x" autoplayMs={0} />);
    const carousel = screen.getByLabelText('x');

    fireEvent.touchStart(carousel, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 40, clientY: 250 }] });
    expect(visible()[0]).toContain('Clase A');

    fireEvent.touchStart(carousel, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(carousel, { changedTouches: [{ clientX: 100, clientY: 110 }] });
    expect(visible()[0]).toContain('Marca B');
  });
});
