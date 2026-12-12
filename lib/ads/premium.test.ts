import { describe, it, expect } from 'vitest';
import { activePremiumAds, premiumAdsFor, interleaveSponsored, type PremiumAd } from './premium';

const ad = (over: Partial<PremiumAd> = {}): PremiumAd => ({
  id: 'a1', brand: 'Marca', title: 'Zapatillas de baile', image: '/ads/a1.jpg', href: 'https://marca.com',
  placements: ['blog_slider'], ...over,
});

describe('activePremiumAds', () => {
  const today = '2026-11-20';

  it('devuelve solo los anuncios del espacio pedido', () => {
    const ads = [ad(), ad({ id: 'a2', placements: ['home_slider'] })];
    expect(activePremiumAds(ads, 'blog_slider', today).map(a => a.id)).toEqual(['a1']);
  });

  it('respeta las fechas de inicio y fin (inclusive)', () => {
    const ads = [
      ad({ id: 'futuro', startsAt: '2026-11-21' }),
      ad({ id: 'vencido', endsAt: '2026-11-19' }),
      ad({ id: 'ultimo-dia', endsAt: '2026-11-20' }),
      ad({ id: 'primer-dia', startsAt: '2026-11-20' }),
      ad({ id: 'sin-fechas' }),
    ];
    expect(activePremiumAds(ads, 'blog_slider', today).map(a => a.id)).toEqual(['ultimo-dia', 'primer-dia', 'sin-fechas']);
  });

  it('ignora los anuncios apagados o con enlace inválido / que no es https', () => {
    const ads = [
      ad({ id: 'off', active: false }),
      ad({ id: 'js', href: 'javascript:alert(1)' }),
      ad({ id: 'http', href: 'http://x.com' }),
      ad({ id: 'malformed', href: 'https://' }),
      ad({ id: 'spaces', href: 'https://marca invalida' }),
      ad({ id: 'ok' }),
    ];
    expect(activePremiumAds(ads, 'blog_slider', today).map(a => a.id)).toEqual(['ok']);
  });

  it('respeta el orden de prioridad (menor primero) y luego el de la lista', () => {
    const ads = [ad({ id: 'c', priority: 2 }), ad({ id: 'a' }), ad({ id: 'b', priority: 1 })];
    expect(activePremiumAds(ads, 'blog_slider', today).map(a => a.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('premiumAdsFor', () => {
  it('sin anuncios contratados y sin simulación no hay nada', () => {
    expect(premiumAdsFor('blog_slider', '2026-11-20', false)).toEqual([]);
  });

  it('en simulación muestra anuncios de ejemplo para ver el diseño', () => {
    const ads = premiumAdsFor('blog_slider', '2026-11-20', true);
    expect(ads.length).toBeGreaterThan(0);
    expect(ads.every(a => a.href.startsWith('https://'))).toBe(true);
  });
});

describe('interleaveSponsored', () => {
  it('mete un anuncio cada N slides de contenido', () => {
    expect(interleaveSponsored(['c1', 'c2', 'c3', 'c4', 'c5'], ['A', 'B'], 2)).toEqual(['c1', 'c2', 'A', 'c3', 'c4', 'B', 'c5']);
  });

  it('sin anuncios devuelve el contenido igual', () => {
    expect(interleaveSponsored(['c1', 'c2'], [], 2)).toEqual(['c1', 'c2']);
  });

  it('si hay pocas slides de contenido, los anuncios restantes van al final', () => {
    expect(interleaveSponsored(['c1'], ['A', 'B'], 2)).toEqual(['c1', 'A', 'B']);
  });

  it('sin contenido solo salen los anuncios', () => {
    expect(interleaveSponsored([], ['A'], 2)).toEqual(['A']);
  });
});

