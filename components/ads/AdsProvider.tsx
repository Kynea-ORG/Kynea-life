'use client';
import type { ReactNode } from 'react';
import { AdsConfigContext, AdsConsentContext } from '@/lib/ads/client-context';
import type { AdsConfig } from '@/lib/ads/config';
import type { ConsentChoice } from '@/lib/consent';

/** Entrega al árbol de cliente la configuración de anuncios; el consentimiento se hidrata desde cookie/localStorage. */
export default function AdsProvider({
  config,
  initialConsent,
  children,
}: {
  config: AdsConfig;
  initialConsent?: ConsentChoice | null;
  children: ReactNode;
}) {
  return (
    <AdsConfigContext.Provider value={config}>
      <AdsConsentContext.Provider value={initialConsent}>{children}</AdsConsentContext.Provider>
    </AdsConfigContext.Provider>
  );
}
