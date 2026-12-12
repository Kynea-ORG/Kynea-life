'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import NextLink from 'next/link';
import { Link as IntlLink } from '@/i18n/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import SmartImage from '@/components/SmartImage';

export interface BannerSlide {
  id: string;
  href: string;
  title: string;
  subtitle?: string;
  /** Etiqueta sobre el título (ej. "Clase destacada" o el nombre de la marca). */
  badge?: string;
  image?: string;
  imagePosition?: string;
  /** Enlace externo de pago: se abre en pestaña nueva con rel="sponsored". */
  sponsored?: boolean;
  /** Rótulo fijo arriba a la izquierda de esta página, ej. "Publicidad". */
  tag?: string;
}

interface Props {
  slides: BannerSlide[];
  ariaLabel: string;
  /** Clases de alto del slider (el ancho siempre es el del contenedor). */
  heightClass?: string;
  autoplayMs?: number;
  priority?: boolean;
}

const SWIPE_PX = 40;

/** Slider de banners con fundido, flechas, puntos, deslizar con el dedo y pausa al pasar el mouse. */
export default function BannerSlider({ slides, ariaLabel, heightClass = 'h-[220px] sm:h-[320px]', autoplayMs = 6000, priority }: Props) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loadedIds, setLoadedIds] = useState<Record<string, true>>(() => (slides[0] ? { [slides[0].id]: true } : {}));
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const count = slides.length;
  const safeIndex = count > 0 ? Math.min(index, count - 1) : 0;

  const markLoaded = useCallback((slideId: string | undefined) => {
    if (!slideId) return;
    setLoadedIds(prev => (prev[slideId] ? prev : { ...prev, [slideId]: true }));
  }, []);

  const go = useCallback((next: number) => {
    if (count === 0) return;
    const target = ((next % count) + count) % count;
    setIndex(target);
  }, [count]);

  // Marca el slide visible después del render (no dentro de `setIndex`).
  useEffect(() => {
    const slideId = slides[safeIndex]?.id;
    if (!slideId) return;
    queueMicrotask(() => markLoaded(slideId));
  }, [safeIndex, slides, markLoaded]);

  useEffect(() => {
    if (count < 2 || paused || autoplayMs <= 0) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => {
      setIndex(i => {
        const current = Math.min(i, count - 1);
        return (current + 1) % count;
      });
    }, autoplayMs);
    return () => clearInterval(t);
  }, [count, paused, autoplayMs]);

  if (count === 0) return null;

  return (
    <section
      aria-roledescription="carrusel"
      aria-label={ariaLabel}
      className={`group relative w-full overflow-hidden rounded-2xl bg-neutral-900 ${heightClass}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={e => {
        const t = e.touches[0];
        if (t) touchStart.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={e => {
        if (!touchStart.current) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - touchStart.current.x;
        const dy = t.clientY - touchStart.current.y;
        touchStart.current = null;
        if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
          go(safeIndex + (dx < 0 ? 1 : -1));
        }
      }}
    >
      {slides.map((s, i) => {
        const active = i === safeIndex;
        const shouldLoadImage = active || !!loadedIds[s.id];
        const external = !!s.sponsored;
        const linkProps = external ? { target: '_blank', rel: 'sponsored noopener noreferrer' } : {};
        // Los anuncios Premium son enlaces externos; las clases usan la ruta con prefijo de idioma.
        const Link = external ? NextLink : IntlLink;
        return (
          <Link
            key={s.id}
            href={s.href}
            prefetch={false}
            {...linkProps}
            aria-hidden={!active}
            tabIndex={active ? 0 : -1}
            className={`absolute inset-0 transition-opacity duration-500 ${active ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
          >
            {s.image && shouldLoadImage ? (
              <SmartImage
                src={s.image}
                alt=""
                fill
                sizes="(min-width: 1200px) 1200px, 100vw"
                priority={priority && i === 0}
                loading={priority && i === 0 ? undefined : 'lazy'}
                className="object-cover"
                style={{ objectPosition: s.imagePosition }}
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-primary to-neutral-900" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            {s.tag && <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">{s.tag}</span>}
            <div className="absolute inset-x-0 bottom-0 p-5 pb-9 sm:p-8 sm:pb-10 text-white">
              {s.badge && <span className="mb-2 inline-block rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-neutral-900">{s.badge}</span>}
              <h3 className="max-w-[28ch] text-[20px] font-black leading-tight tracking-tight sm:text-[30px]">{s.title}</h3>
              {s.subtitle && <p className="mt-1 max-w-[60ch] text-[13px] text-white/85 sm:text-[15px]">{s.subtitle}</p>}
            </div>
          </Link>
        );
      })}

      {count > 1 && (
        <>
          <button type="button" aria-label="Anterior" onClick={() => go(safeIndex - 1)} className="absolute left-2 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white/85 p-2 text-neutral-900 shadow transition hover:bg-white sm:group-hover:block">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button type="button" aria-label="Siguiente" onClick={() => go(safeIndex + 1)} className="absolute right-2 top-1/2 z-10 hidden -translate-y-1/2 rounded-full bg-white/85 p-2 text-neutral-900 shadow transition hover:bg-white sm:group-hover:block">
            <ChevronRight className="h-5 w-5" />
          </button>
          <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center gap-1.5">
            {slides.map((s, i) => (
              <button key={s.id} type="button" aria-label={`Ir al banner ${i + 1}`} aria-current={i === safeIndex} onClick={() => go(i)}
                className={`h-1.5 rounded-full transition-all ${i === safeIndex ? 'w-6 bg-white' : 'w-1.5 bg-white/50'}`} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
