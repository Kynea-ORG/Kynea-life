// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const { cfg } = vi.hoisted(() => ({
  cfg: { enabled: true, preview: false, client: 'ca-pub-1234567890123456', slots: { blog_index: '1111111111', blog_post_inline: null, blog_post_sidebar: null, clases_inline: null } as Record<string, string | null> },
}));
vi.mock('@/lib/ads/config', () => ({ adsConfig: cfg }));

import AdSlot from './AdSlot';
import ConsentBanner from './ConsentBanner';
import { CONSENT_KEY } from '@/lib/consent';

beforeEach(() => { cleanup(); localStorage.clear(); cfg.enabled = true; cfg.preview = false; window.adsbygoogle = []; });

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
