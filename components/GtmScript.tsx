'use client';

import Script from 'next/script';
import { usePathname } from '@/i18n/navigation';

const GTM_EXCLUDED_PATTERN = /^(?:\/(?:es|en|pt))?\/reservas\/accion(?:\/|$)/;

/**
 * Determina si GTM puede cargarse en la ruta actual.
 * Excluye `/reservas/accion` porque recibe el token 1-tap `?t=` en la URL.
 */
export function shouldLoadGtm(pathname: string | null): boolean {
  if (!pathname) return false;
  return !GTM_EXCLUDED_PATTERN.test(pathname);
}

/** Carga GTM solo en rutas permitidas, evitando fugar URLs con tokens sensibles a analytics. */
export default function GtmScript({ gtmId }: { gtmId: string }) {
  const pathname = usePathname();
  if (!gtmId || !shouldLoadGtm(pathname)) {
    return null;
  }

  return (
    <>
      <noscript>
        <iframe
          src={`https://www.googletagmanager.com/ns.html?id=${gtmId}`}
          height="0"
          width="0"
          style={{ display: 'none', visibility: 'hidden' }}
        />
      </noscript>
      <Script id="gtm-base" strategy="afterInteractive">
        {`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
        new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
        j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
        'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
        })(window,document,'script','dataLayer','${gtmId}');`}
      </Script>
    </>
  );
}
