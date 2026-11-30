'use client';
import Script from 'next/script';
import { adsConfig } from '@/lib/ads/config';
import { useAdConsent } from '@/lib/useAdConsent';

/** Carga el script de AdSense solo en producción y después de que el visitante acepte. */
export default function AdSenseScript() {
  const consent = useAdConsent();
  if (!adsConfig.enabled || !adsConfig.client || consent !== 'granted') return null;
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
