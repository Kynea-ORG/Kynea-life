'use client';
import { createContext, useContext } from 'react';
import { DISABLED_ADS_CONFIG, type AdsConfig } from './config';
import type { ConsentChoice } from '../consent';

// Configuración de anuncios calculada en el servidor. El consentimiento inicial es `null`
// en SSR y se sincroniza en cliente para no volver dinámico el layout raíz.

export const AdsConfigContext = createContext<AdsConfig>(DISABLED_ADS_CONFIG);
export const AdsConsentContext = createContext<ConsentChoice | null>(null);

export function useAdsConfig(): AdsConfig {
  return useContext(AdsConfigContext);
}
