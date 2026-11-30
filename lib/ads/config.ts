import { isProductionDeployment } from '@/lib/env';

// Configuración de Google AdSense. Los anuncios solo existen en Producción: dev, sandbox y
// previews nunca cargan nada de Google (mismo criterio que GTM en app/layout.tsx).
//
// Las variables NEXT_PUBLIC_* solo se incrustan en el navegador si se leen con el nombre
// literal (`process.env.NEXT_PUBLIC_X`), por eso `RAW_ENV` las lista una por una.

export type AdPlacement =
  | 'home_bottom'
  | 'blog_index'
  | 'blog_index_sidebar'
  | 'blog_post_inline'
  | 'blog_post_sidebar'
  | 'clases_inline';

export const AD_PLACEMENTS: AdPlacement[] = [
  'home_bottom', 'blog_index', 'blog_index_sidebar', 'blog_post_inline', 'blog_post_sidebar', 'clases_inline',
];

export interface AdsConfig {
  enabled: boolean;
  /** Solo desarrollo: muestra cajas de muestra donde irán los anuncios (nunca en producción). */
  preview: boolean;
  /** ID de editor (`ca-pub-…`); null si los anuncios están desactivados. */
  client: string | null;
  /** ID de bloque de anuncio de cada espacio; null = ese espacio no se muestra. */
  slots: Record<AdPlacement, string | null>;
}

type Env = Record<string, string | undefined>;

const CLIENT_RE = /^ca-pub-\d{10,20}$/;
const SLOT_RE = /^\d{6,20}$/;

const SLOT_ENV: Record<AdPlacement, string> = {
  home_bottom: 'NEXT_PUBLIC_ADSENSE_SLOT_HOME_BOTTOM',
  blog_index_sidebar: 'NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX_SIDEBAR',
  blog_index: 'NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX',
  blog_post_inline: 'NEXT_PUBLIC_ADSENSE_SLOT_BLOG_POST_INLINE',
  blog_post_sidebar: 'NEXT_PUBLIC_ADSENSE_SLOT_BLOG_POST_SIDEBAR',
  clases_inline: 'NEXT_PUBLIC_ADSENSE_SLOT_CLASES_INLINE',
};

export function getAdsConfig(env: Env): AdsConfig {
  const isProd = isProductionDeployment(env);
  const client = env.NEXT_PUBLIC_ADSENSE_CLIENT?.trim() ?? '';
  const enabled = isProd && CLIENT_RE.test(client);
  const slots = {} as Record<AdPlacement, string | null>;
  for (const placement of AD_PLACEMENTS) {
    const id = env[SLOT_ENV[placement]]?.trim() ?? '';
    slots[placement] = enabled && SLOT_RE.test(id) ? id : null;
  }
  const preview = !isProd && env.NEXT_PUBLIC_ADS_PREVIEW === '1';
  return { enabled, preview, client: enabled ? client : null, slots };
}

const RAW_ENV: Env = {
  NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
  VERCEL_ENV: process.env.VERCEL_ENV,
  VERCEL_TARGET_ENV: process.env.VERCEL_TARGET_ENV,
  NEXT_PUBLIC_ADS_PREVIEW: process.env.NEXT_PUBLIC_ADS_PREVIEW,
  NEXT_PUBLIC_ADSENSE_CLIENT: process.env.NEXT_PUBLIC_ADSENSE_CLIENT,
  NEXT_PUBLIC_ADSENSE_SLOT_HOME_BOTTOM: process.env.NEXT_PUBLIC_ADSENSE_SLOT_HOME_BOTTOM,
  NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX_SIDEBAR: process.env.NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX_SIDEBAR,
  NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX: process.env.NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX,
  NEXT_PUBLIC_ADSENSE_SLOT_BLOG_POST_INLINE: process.env.NEXT_PUBLIC_ADSENSE_SLOT_BLOG_POST_INLINE,
  NEXT_PUBLIC_ADSENSE_SLOT_BLOG_POST_SIDEBAR: process.env.NEXT_PUBLIC_ADSENSE_SLOT_BLOG_POST_SIDEBAR,
  NEXT_PUBLIC_ADSENSE_SLOT_CLASES_INLINE: process.env.NEXT_PUBLIC_ADSENSE_SLOT_CLASES_INLINE,
};

export const adsConfig: AdsConfig = getAdsConfig(RAW_ENV);

/** ¿Este espacio se va a dibujar (tiene ID de bloque o está la simulación)? Sirve para decidir el layout. */
export function hasAdSpace(placement: AdPlacement, cfg: AdsConfig = adsConfig): boolean {
  return cfg.preview || cfg.slots[placement] !== null;
}

/** Contenido de /ads.txt: autoriza a Google a vender el inventario del sitio (ID sin el `ca-`). */
export function adsTxtContent(client: string): string {
  return `google.com, ${client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`;
}
