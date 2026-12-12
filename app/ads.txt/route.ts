import { adsTxtContent } from '@/lib/ads/config';
import { getServerAdsConfig } from '@/lib/ads/server-config';

// /ads.txt: sin esto Google rechaza las solicitudes de anuncios del sitio. Solo existe en
// producción y con un ID de editor configurado; en cualquier otro entorno responde 404.
export function GET() {
  const adsConfig = getServerAdsConfig();
  if (!adsConfig.enabled || !adsConfig.client) return new Response('Not found', { status: 404 });
  return new Response(adsTxtContent(adsConfig.client), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}
