'use client';
import { useEffect, useRef } from 'react';
import { adsConfig, type AdPlacement } from '@/lib/ads/config';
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
  const consent = useAdConsent();
  const slot = adsConfig.slots[placement];
  const pushed = useRef(false);
  const show = adsConfig.enabled && !!slot && consent === 'granted';

  useEffect(() => {
    if (!show || pushed.current) return;
    pushed.current = true;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch (err) {
      console.error('[AdSlot]', err);
    }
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
    <aside aria-label="Publicidad" className={className}>
      <p className="text-[10.5px] font-semibold text-neutral-400 mb-1">Publicidad</p>
      <ins
        className="adsbygoogle"
        style={{ display: 'block', minHeight: MIN_HEIGHT[placement] }}
        data-ad-client={adsConfig.client ?? undefined}
        data-ad-slot={slot ?? undefined}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
}
