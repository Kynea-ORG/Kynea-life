// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';

const { cfg, pathnameRef } = vi.hoisted(() => ({
  cfg: { enabled: true, preview: false, client: 'ca-pub-1234567890123456', slots: { blog_index: '1111111111', blog_post_inline: null, blog_post_sidebar: null, clases_inline: null } as Record<string, string | null> },
  pathnameRef: { current: '/blog' },
}));
vi.mock('@/lib/ads/config', () => ({ adsConfig: cfg }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
  usePathname: () => pathnameRef.current,
}));
vi.mock('next/script', () => ({ default: (props: Record<string, unknown>) => <div data-testid="adsense-script" data-src={String(props.src ?? '')} /> }));

import AdSlot from './AdSlot';
import ConsentBanner from './ConsentBanner';
import AdSenseScript, { isAdRoute } from './AdSenseScript';
import { CONSENT_KEY, writeConsent } from '@/lib/consent';

let rectSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  cleanup();
  localStorage.clear();
  writeConsent(null);
  cfg.enabled = true;
  cfg.preview = false;
  pathnameRef.current = '/blog';
  window.adsbygoogle = [];
  rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 320, height: 120, top: 0, left: 0, bottom: 120, right: 320, x: 0, y: 0, toJSON: () => ({}),
  });
});

afterEach(() => {
  rectSpy.mockRestore();
});

describe('AdSlot', () => {
  it('no dibuja nada hasta que el visitante acepta', () => {
    const { container } = render(<AdSlot placement="blog_index" />);
    expect(container.firstChild).toBeNull();
  });

  it('con consentimiento dibuja el bloque y lo registra una sola vez', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    const { container } = render(<AdSlot placement="blog_index" />);
    const ins = container.querySelector('ins.adsbygoogle');
    expect(ins?.getAttribute('data-ad-slot')).toBe('1111111111');
    expect(screen.getByText('Publicidad')).toBeTruthy();
    expect(window.adsbygoogle).toHaveLength(1);
  });

  it('no ejecuta adsbygoogle.push cuando el contenedor está oculto por CSS (width=0)', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    rectSpy.mockReturnValue({
      width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0, x: 0, y: 0, toJSON: () => ({}),
    });
    render(<AdSlot placement="blog_index" />);
    expect(window.adsbygoogle).toHaveLength(0);
  });

  it('un espacio sin ID de bloque no se muestra', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    const { container } = render(<AdSlot placement="clases_inline" />);
    expect(container.firstChild).toBeNull();
  });

  it('rechazar no carga anuncios', () => {
    localStorage.setItem(CONSENT_KEY, 'denied');
    const { container } = render(<AdSlot placement="blog_index" />);
    expect(container.firstChild).toBeNull();
  });
});

describe('AdSlot en modo simulación', () => {
  it('dibuja una caja de muestra con el nombre del espacio, sin consentimiento ni ID', () => {
    cfg.enabled = false; cfg.preview = true;
    render(<AdSlot placement="clases_inline" />);
    expect(screen.getByText(/espacio publicitario/i)).toBeTruthy();
    expect(screen.getByText(/clases_inline/)).toBeTruthy();
    expect(window.adsbygoogle).toHaveLength(0);
  });
});

describe('ConsentBanner', () => {
  it('no se renderiza en SSR para evitar flash antes de hidratar', () => {
    expect(renderToStaticMarkup(<ConsentBanner />)).toBe('');
  });

  it('pregunta una vez y guarda la elección', () => {
    render(<ConsentBanner />);
    fireEvent.click(screen.getByText('Aceptar'));
    expect(localStorage.getItem(CONSENT_KEY)).toBe('granted');
    expect(screen.queryByText('Aceptar')).toBeNull();
  });

  it('rechazar también cierra el aviso', () => {
    render(<ConsentBanner />);
    fireEvent.click(screen.getByText('Rechazar'));
    expect(localStorage.getItem(CONSENT_KEY)).toBe('denied');
  });

  it('con los anuncios desactivados no aparece', () => {
    cfg.enabled = false;
    const { container } = render(<ConsentBanner />);
    expect(container.firstChild).toBeNull();
  });
});

describe('AdSenseScript', () => {
  it('identifica solo las rutas públicas con anuncios', () => {
    expect(isAdRoute('/')).toBe(true);
    expect(isAdRoute('/clases')).toBe(true);
    expect(isAdRoute('/blog')).toBe(true);
    expect(isAdRoute('/blog/guia-salsa')).toBe(true);
    expect(isAdRoute('/dashboard')).toBe(false);
    expect(isAdRoute('/dashboard/mis-clases')).toBe(false);
    expect(isAdRoute('/login')).toBe(false);
    expect(isAdRoute('/registro')).toBe(false);
    expect(isAdRoute('/cookies')).toBe(false);
  });

  it('carga el script en rutas con anuncios y lo omite en rutas privadas/auth', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    pathnameRef.current = '/blog/post-1';
    const { unmount } = render(<AdSenseScript />);
    expect(screen.getByTestId('adsense-script')).toBeTruthy();
    unmount();

    pathnameRef.current = '/dashboard';
    const { container } = render(<AdSenseScript />);
    expect(container.firstChild).toBeNull();
  });
});
