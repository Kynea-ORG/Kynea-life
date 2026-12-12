import { getAdsConfig, type AdsConfig } from './config';

// Configuración de anuncios evaluada en el servidor (lee variables de entorno del despliegue,
// incluidas `VERCEL_ENV`/`VERCEL_TARGET_ENV`). Solo la usan Server Components y route handlers;
// los Client Components la reciben por contexto desde el layout.
export function getServerAdsConfig(env: Record<string, string | undefined> = process.env): AdsConfig {
  return getAdsConfig(env);
}
