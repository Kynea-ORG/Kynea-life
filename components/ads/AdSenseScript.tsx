'use client';
import Script from 'next/script';
import { useLocale } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { useAdsConfig } from '@/lib/ads/client-context';
import { useAdConsent } from '@/lib/useAdConsent';

/** Rutas públicas que muestran espacios de AdSense (excluye /dashboard, /login, /registro, etc.). */
export function isAdRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === '/' ||
    pathname === '/clases' ||
    pathname === '/blog' ||
    pathname.startsWith('/blog/')
  );
}

/** Además de la ruta, exige contenido: /en/blog y /pt/blog aún no tienen artículos nativos. */
export function shouldLoadAdSense(pathname: string | null, locale: string): boolean {
  if (!isAdRoute(pathname)) return false;
  if (pathname === '/blog' && locale !== 'es') return false;
  return true;
}

/** Carga el script de AdSense solo en producción, en rutas públicas con anuncios y tras aceptar. */
export default function AdSenseScript() {
  const adsConfig = useAdsConfig();
  const consent = useAdConsent();
  const pathname = usePathname();
  const locale = useLocale();
  if (!adsConfig.enabled || !adsConfig.client || consent !== 'granted' || !shouldLoadAdSense(pathname, locale)) {
    return null;
  }
  return (
    <Script
      id="adsense"
      async
      strategy="afterInteractive"
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adsConfig.client}`}
    />
  );
}
