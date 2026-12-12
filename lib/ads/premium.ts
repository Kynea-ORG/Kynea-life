// Publicidad Premium: espacios que Kynea vende directo a marcas (zapatillas, ropa de baile,
// academias…). Por ahora se administran en este archivo — agregar un anuncio = una entrada en
// PREMIUM_ADS y desplegar. La imagen va en /public/ads/ o en una URL https permitida.
// Más adelante pueden pasar a una tabla con panel de administración.

export type PremiumPlacement = 'blog_slider' | 'home_slider';

export interface PremiumAd {
  id: string;
  /** Nombre de la marca (se muestra como "Publicidad · Marca"). */
  brand: string;
  title: string;
  description?: string;
  /** Ruta (/ads/mi-marca.jpg) o URL https de la imagen del banner. */
  image: string;
  /** Destino al hacer clic: debe ser https. */
  href: string;
  placements: PremiumPlacement[];
  /** YYYY-MM-DD, inclusive. Sin fecha = sin límite. */
  startsAt?: string;
  endsAt?: string;
  /** Menor número = sale primero. Por defecto 100. */
  priority?: number;
  /** false = pausado sin borrar el anuncio. */
  active?: boolean;
}

/** Anuncios Premium contratados. Vacío hasta cerrar la primera marca. */
export const PREMIUM_ADS: PremiumAd[] = [];

function isValidHttpsUrl(href: string): boolean {
  try {
    return new URL(href).protocol === 'https:';
  } catch {
    return false;
  }
}

export function activePremiumAds(ads: PremiumAd[], placement: PremiumPlacement, today: string): PremiumAd[] {
  return ads
    .map((ad, index) => ({ ad, index }))
    .filter(({ ad }) =>
      ad.active !== false &&
      ad.placements.includes(placement) &&
      isValidHttpsUrl(ad.href) &&
      (!ad.startsAt || ad.startsAt <= today) &&
      (!ad.endsAt || ad.endsAt >= today))
    .sort((a, b) => (a.ad.priority ?? 100) - (b.ad.priority ?? 100) || a.index - b.index)
    .map(({ ad }) => ad);
}

/** Ejemplos solo para la simulación local (NEXT_PUBLIC_ADS_PREVIEW=1): nunca salen en producción. */
const PREVIEW_ADS: PremiumAd[] = [
  { id: 'preview-1', brand: 'Tu marca', title: 'Aquí va tu anuncio Premium', description: 'Banner a todo el ancho en el blog de Kynea.', image: '', href: 'https://kynea.dance', placements: ['blog_slider', 'home_slider'] },
  { id: 'preview-2', brand: 'Otra marca', title: 'Llega a quienes aman bailar', description: 'Espacio exclusivo para marcas de danza.', image: '', href: 'https://kynea.dance', placements: ['blog_slider', 'home_slider'] },
];

/** Anuncios Premium vigentes de un espacio; en simulación, sin contratos, muestra ejemplos. */
export function premiumAdsFor(placement: PremiumPlacement, today: string, preview: boolean): PremiumAd[] {
  const real = activePremiumAds(PREMIUM_ADS, placement, today);
  return real.length === 0 && preview ? activePremiumAds(PREVIEW_ADS, placement, today) : real;
}

/** Mezcla anuncios entre el contenido: uno cada `every` slides; los que sobran van al final. */
export function interleaveSponsored<T>(content: T[], sponsored: T[], every = 2): T[] {
  const out: T[] = [];
  let next = 0;
  content.forEach((item, i) => {
    out.push(item);
    if ((i + 1) % every === 0 && next < sponsored.length) out.push(sponsored[next++]);
  });
  return [...out, ...sponsored.slice(next)];
}
