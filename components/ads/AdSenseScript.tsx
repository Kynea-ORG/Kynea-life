'use client';
import Script from 'next/script';
import { usePathname } from '@/i18n/navigation';
import { adsConfig } from '@/lib/ads/config';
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

/** Carga el script de AdSense solo en producción, en rutas públicas con anuncios y tras aceptar. */
export default function AdSenseScript() {
  const consent = useAdConsent();
  const pathname = usePathname();
  if (!adsConfig.enabled || !adsConfig.client || consent !== 'granted' || !isAdRoute(pathname)) {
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
