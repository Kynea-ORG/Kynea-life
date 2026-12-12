import { describe, it, expect } from 'vitest';
import { getAdsConfig, adsTxtContent, hasAdSpace, AD_PLACEMENTS } from './config';

const CLIENT = 'ca-pub-1234567890123456';

describe('getAdsConfig', () => {
  it('solo se activa en producción con un ID de editor válido', () => {
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT }).enabled).toBe(true);
  });

  it('nunca se activa fuera de producción (dev, sandbox, previews)', () => {
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'development', NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT }).enabled).toBe(false);
    expect(getAdsConfig({ NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT }).enabled).toBe(false);
  });

  it('se desactiva si el ID no existe o tiene un formato inválido', () => {
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'production' }).enabled).toBe(false);
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_ADSENSE_CLIENT: 'pub-123' }).enabled).toBe(false);
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_ADSENSE_CLIENT: 'ca-pub-abc' }).enabled).toBe(false);
  });

  it('expone el ID y solo los espacios con un ID de bloque válido', () => {
    const cfg = getAdsConfig({
      NEXT_PUBLIC_APP_ENV: 'production',
      NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT,
      NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX: '1111111111',
      NEXT_PUBLIC_ADSENSE_SLOT_CLASES_INLINE: 'no-es-un-id',
    });
    expect(cfg.client).toBe(CLIENT);
    expect(cfg.slots.blog_index).toBe('1111111111');
    expect(cfg.slots.clases_inline).toBeNull();
    expect(cfg.slots.blog_post_inline).toBeNull();
  });

  it('desactivado no expone ni el ID ni los espacios', () => {
    const cfg = getAdsConfig({ NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT, NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX: '1111111111' });
    expect(cfg.client).toBeNull();
    expect(cfg.slots.blog_index).toBeNull();
  });
});

describe('modo simulación (preview)', () => {
  it('se activa fuera de producción con NEXT_PUBLIC_ADS_PREVIEW=1', () => {
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'development', NEXT_PUBLIC_ADS_PREVIEW: '1' }).preview).toBe(true);
    expect(getAdsConfig({ NEXT_PUBLIC_ADS_PREVIEW: '1' }).preview).toBe(true);
  });

  it('nunca se activa en producción, aunque la variable esté puesta', () => {
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_ADS_PREVIEW: '1' }).preview).toBe(false);
    expect(getAdsConfig({ VERCEL_ENV: 'production', NEXT_PUBLIC_ADS_PREVIEW: '1' }).preview).toBe(false);
  });

  it('alinea enabled y preview con isProductionDeployment en custom environments de Vercel', () => {
    const sandbox = getAdsConfig({
      NEXT_PUBLIC_APP_ENV: 'production',
      VERCEL_TARGET_ENV: 'sandbox',
      NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT,
      NEXT_PUBLIC_ADS_PREVIEW: '1',
    });
    expect(sandbox.enabled).toBe(false);
    expect(sandbox.preview).toBe(true);
  });

  it('sin la variable está apagado', () => {
    expect(getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'development' }).preview).toBe(false);
  });
});

describe('adsTxtContent', () => {
  it('genera la línea oficial de Google con el ID sin el prefijo ca-', () => {
    expect(adsTxtContent(CLIENT)).toBe('google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
  });
});

describe('espacios del home y del lateral del blog', () => {
  it('incluye home_bottom y blog_index_sidebar', () => {
    expect(AD_PLACEMENTS).toContain('home_bottom');
    expect(AD_PLACEMENTS).toContain('blog_index_sidebar');
  });

  it('lee el ID de bloque de cada uno', () => {
    const cfg = getAdsConfig({
      NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT,
      NEXT_PUBLIC_ADSENSE_SLOT_HOME_BOTTOM: '2222222222', NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX_SIDEBAR: '3333333333',
    });
    expect(cfg.slots.home_bottom).toBe('2222222222');
    expect(cfg.slots.blog_index_sidebar).toBe('3333333333');
  });
});

describe('hasAdSpace', () => {
  it('es verdadero si el espacio tiene ID de bloque o si está la simulación', () => {
    const withSlot = getAdsConfig({ NEXT_PUBLIC_APP_ENV: 'production', NEXT_PUBLIC_ADSENSE_CLIENT: CLIENT, NEXT_PUBLIC_ADSENSE_SLOT_HOME_BOTTOM: '2222222222' });
    expect(hasAdSpace('home_bottom', withSlot)).toBe(true);
    expect(hasAdSpace('blog_index', withSlot)).toBe(false);
    expect(hasAdSpace('blog_index', getAdsConfig({ NEXT_PUBLIC_ADS_PREVIEW: '1' }))).toBe(true);
  });
});
