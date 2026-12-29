// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';

const { cfg, pathnameRef, localeRef } = vi.hoisted(() => ({
  cfg: {
    enabled: true,
    preview: false,
    client: 'ca-pub-1234567890123456',
    slots: {
      home_bottom: null, blog_index: '1111111111', blog_index_sidebar: null,
      blog_post_inline: null, blog_post_sidebar: null, clases_inline: null,
    } as Record<string, string | null>,
  },
  pathnameRef: { current: '/blog' },
  localeRef: { current: 'es' },
}));
vi.mock('next-intl', () => ({ useLocale: () => localeRef.current }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
  usePathname: () => pathnameRef.current,
}));
vi.mock('next/script', () => ({ default: (props: Record<string, unknown>) => <div data-testid="adsense-script" data-src={String(props.src ?? '')} /> }));

import AdsProvider from './AdsProvider';
import AdSlot from './AdSlot';
import ConsentBanner, { isConsentBannerHidden, type ConsentBannerLabels } from './ConsentBanner';
import AdSenseScript, { isAdRoute, shouldLoadAdSense } from './AdSenseScript';
import { CONSENT_COOKIE, CONSENT_KEY, writeConsent } from '@/lib/consent';

const LABELS: ConsentBannerLabels = {
  ariaLabel: 'Cookies publicitarias',
  message: 'Kynea muestra publicidad de Google.',
  policyLabel: 'Política de Cookies',
  accept: 'Aceptar',
  reject: 'Rechazar',
};

function renderAds(ui: React.ReactNode) {
  return render(<AdsProvider config={cfg} initialConsent={undefined}>{ui}</AdsProvider>);
}

let rectSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  cleanup();
  localStorage.clear();
  writeConsent(null);
  cfg.enabled = true;
  cfg.preview = false;
  pathnameRef.current = '/blog';
  localeRef.current = 'es';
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
    const { container } = renderAds(<AdSlot placement="blog_index" />);
    expect(container.firstChild).toBeNull();
  });

  it('con consentimiento dibuja el bloque y lo registra una sola vez', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    const { container } = renderAds(<AdSlot placement="blog_index" />);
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
    renderAds(<AdSlot placement="blog_index" />);
    expect(window.adsbygoogle).toHaveLength(0);
  });

  it('un espacio sin ID de bloque no se muestra', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    const { container } = renderAds(<AdSlot placement="clases_inline" />);
    expect(container.firstChild).toBeNull();
  });

  it('rechazar no carga anuncios', () => {
    localStorage.setItem(CONSENT_KEY, 'denied');
    const { container } = renderAds(<AdSlot placement="blog_index" />);
    expect(container.firstChild).toBeNull();
  });

  it('vuelve a registrar el anuncio tras aceptar → rechazar → aceptar', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    const { container } = renderAds(<AdSlot placement="blog_index" />);
    expect(window.adsbygoogle).toHaveLength(1);

    act(() => writeConsent('denied'));
    expect(container.querySelector('ins.adsbygoogle')).toBeNull();

    act(() => writeConsent('granted'));
    expect(container.querySelector('ins.adsbygoogle')).not.toBeNull();
    expect(window.adsbygoogle).toHaveLength(2);
  });
});

describe('AdSlot en modo simulación', () => {
  it('dibuja una caja de muestra con el nombre del espacio, sin consentimiento ni ID', () => {
    cfg.enabled = false; cfg.preview = true;
    renderAds(<AdSlot placement="clases_inline" />);
    expect(screen.getByText(/espacio publicitario/i)).toBeTruthy();
    expect(screen.getByText(/clases_inline/)).toBeTruthy();
    expect(window.adsbygoogle).toHaveLength(0);
  });
});

describe('ConsentBanner', () => {
  it('no se renderiza en SSR con initialConsent undefined (sin flash antes de hidratar)', () => {
    for (const cookie of ['', `${CONSENT_COOKIE}=granted; path=/`, `${CONSENT_COOKIE}=denied; path=/`]) {
      document.cookie = cookie;
      expect(
        renderToStaticMarkup(
          <AdsProvider config={cfg} initialConsent={undefined}>
            <ConsentBanner labels={LABELS} />
          </AdsProvider>,
        ),
      ).not.toContain('Aceptar');
    }
    document.cookie = `${CONSENT_COOKIE}=; path=/; max-age=0`;
  });

  it('pregunta una vez y guarda la elección', () => {
    renderAds(<ConsentBanner labels={LABELS} />);
    fireEvent.click(screen.getByText('Aceptar'));
    expect(localStorage.getItem(CONSENT_KEY)).toBe('granted');
    expect(screen.queryByText('Aceptar')).toBeNull();
  });

  it('rechazar también cierra el aviso', () => {
    renderAds(<ConsentBanner labels={LABELS} />);
    fireEvent.click(screen.getByText('Rechazar'));
    expect(localStorage.getItem(CONSENT_KEY)).toBe('denied');
  });

  it('con los anuncios desactivados no aparece', () => {
    cfg.enabled = false;
    const { container } = renderAds(<ConsentBanner labels={LABELS} />);
    expect(container.firstChild).toBeNull();
  });

  it('no aparece en /cookies, /login ni /dashboard', () => {
    expect(isConsentBannerHidden('/cookies')).toBe(true);
    expect(isConsentBannerHidden('/login')).toBe(true);
    expect(isConsentBannerHidden('/dashboard')).toBe(true);
    expect(isConsentBannerHidden('/dashboard/mis-clases')).toBe(true);
    expect(isConsentBannerHidden('/es/blog')).toBe(false);

    for (const pathname of ['/cookies', '/login', '/dashboard']) {
      pathnameRef.current = pathname;
      const { container, unmount } = renderAds(<ConsentBanner labels={LABELS} />);
      expect(container.firstChild).toBeNull();
      unmount();
    }
  });
});

describe('Consentimiento con initialConsent undefined', () => {
  it('tras hidratar sin elección muestra el banner y los anuncios siguen ocultos', async () => {
    const tree = (
      <AdsProvider config={cfg} initialConsent={undefined}>
        <ConsentBanner labels={LABELS} />
        <AdSlot placement="blog_index" />
      </AdsProvider>
    );
    const html = renderToString(tree);
    expect(html).not.toContain('Aceptar');

    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, tree);
      });
      expect(container.textContent).toContain('Aceptar');
      expect(container.querySelector('ins.adsbygoogle')).toBeNull();
    } finally {
      act(() => root?.unmount());
      container.remove();
    }
  });

  it('con cookie aceptada oculta el banner y muestra anuncios tras montar', () => {
    document.cookie = `${CONSENT_COOKIE}=granted; path=/`;
    const { container } = renderAds(
      <>
        <ConsentBanner labels={LABELS} />
        <AdSlot placement="blog_index" />
      </>,
    );
    expect(screen.queryByText('Aceptar')).toBeNull();
    expect(container.querySelector('ins.adsbygoogle')).not.toBeNull();
  });

  it('con cookie rechazada oculta el banner y no carga anuncios', () => {
    document.cookie = `${CONSENT_COOKIE}=denied; path=/`;
    const { container } = renderAds(
      <>
        <ConsentBanner labels={LABELS} />
        <AdSlot placement="blog_index" />
      </>,
    );
    expect(screen.queryByText('Aceptar')).toBeNull();
    expect(container.querySelector('ins.adsbygoogle')).toBeNull();
  });

  it('hidrata el HTML SSR con initialConsent undefined y sincroniza la cookie sin mismatch', async () => {
    const tree = (
      <AdsProvider config={cfg} initialConsent={undefined}>
        <ConsentBanner labels={LABELS} />
        <AdSlot placement="blog_index" />
      </AdsProvider>
    );
    const html = renderToString(tree);
    expect(html).not.toContain('Aceptar');

    document.cookie = `${CONSENT_COOKIE}=granted; path=/`;
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recoverableErrors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => {
        root = hydrateRoot(container, tree, {
          onRecoverableError: (error) => recoverableErrors.push(error),
        });
      });
      expect(consoleError).not.toHaveBeenCalled();
      expect(recoverableErrors).toEqual([]);
      expect(container.textContent).not.toContain('Aceptar');
      expect(container.querySelector('ins.adsbygoogle')).not.toBeNull();
    } finally {
      act(() => root?.unmount());
      container.remove();
      consoleError.mockRestore();
    }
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

  it('no carga en /en/blog ni /pt/blog, que aún no tienen artículos', () => {
    expect(shouldLoadAdSense('/blog', 'es')).toBe(true);
    expect(shouldLoadAdSense('/blog', 'en')).toBe(false);
    expect(shouldLoadAdSense('/blog', 'pt')).toBe(false);
    expect(shouldLoadAdSense('/clases', 'en')).toBe(true);
  });

  it('carga el script en rutas con anuncios y lo omite en rutas privadas/auth', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    pathnameRef.current = '/blog/post-1';
    const { unmount } = renderAds(<AdSenseScript />);
    expect(screen.getByTestId('adsense-script')).toBeTruthy();
    unmount();

    pathnameRef.current = '/dashboard';
    const { container } = renderAds(<AdSenseScript />);
    expect(container.firstChild).toBeNull();
  });

  it('en /en/blog no monta el script', () => {
    localStorage.setItem(CONSENT_KEY, 'granted');
    pathnameRef.current = '/blog';
    localeRef.current = 'en';
    const { container } = renderAds(<AdSenseScript />);
    expect(container.firstChild).toBeNull();
  });
});
