'use client';
import { useEffect, useRef } from 'react';
import type { AdPlacement } from '@/lib/ads/config';
import { useAdsConfig } from '@/lib/ads/client-context';
import { useAdConsent } from '@/lib/useAdConsent';

declare global {
  interface Window { adsbygoogle?: unknown[] }
}

// Altura reservada por espacio: evita que la página salte cuando llega el anuncio.
const MIN_HEIGHT: Record<AdPlacement, number> = {
  home_bottom: 120, blog_index: 120, blog_index_sidebar: 600, blog_post_inline: 250, blog_post_sidebar: 250, clases_inline: 120,
};

/**
 * Espacio de Google AdSense. No dibuja nada (ni siquiera un hueco) si los anuncios están
 * desactivados, si este espacio aún no tiene ID de bloque o si el visitante no aceptó las cookies.
 */
export default function AdSlot({ placement, className = '' }: { placement: AdPlacement; className?: string }) {
  const adsConfig = useAdsConfig();
  const consent = useAdConsent();
  const slot = adsConfig.slots[placement];
  const containerRef = useRef<HTMLElement | null>(null);
  const pushed = useRef(false);
  const show = adsConfig.enabled && !!slot && consent === 'granted';

  useEffect(() => {
    if (!show) {
      pushed.current = false;
      return;
    }
    if (pushed.current) return;
    const el = containerRef.current;
    if (!el) return;

    const tryPush = () => {
      if (pushed.current) return;
      const width = el.getBoundingClientRect().width || el.offsetWidth;
      if (width <= 0) return;
      pushed.current = true;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (err) {
        console.error('[AdSlot]', err);
      }
    };

    tryPush();
    if (pushed.current || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      tryPush();
      if (pushed.current) observer.disconnect();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [show]);

  if (adsConfig.preview) {
    return (
      <aside aria-label="Publicidad (simulación)" className={className}>
        <div
          className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-amber-400 bg-amber-50 text-center text-amber-800"
          style={{ minHeight: MIN_HEIGHT[placement] }}
        >
          <p className="text-[13px] font-bold">Espacio publicitario (simulación)</p>
          <p className="text-[12px]">{placement} · altura mínima {MIN_HEIGHT[placement]}px</p>
        </div>
      </aside>
    );
  }
  if (!show) return null;
  return (
    <aside ref={containerRef} aria-label="Publicidad" className={className}>
      <p className="text-[10.5px] font-semibold text-neutral-400 mb-1">Publicidad</p>
      <div
        className="w-full overflow-hidden"
        style={{ minHeight: MIN_HEIGHT[placement], contain: 'layout style' }}
      >
        <ins
          className="adsbygoogle"
          style={{ display: 'block', minHeight: MIN_HEIGHT[placement] }}
          data-ad-client={adsConfig.client ?? undefined}
          data-ad-slot={slot ?? undefined}
          data-ad-format="auto"
          data-full-width-responsive={placement === 'blog_index_sidebar' ? 'false' : 'true'}
        />
      </div>
    </aside>
  );
}
