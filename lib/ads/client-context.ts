'use client';
import { createContext, useContext } from 'react';
import { DISABLED_ADS_CONFIG, type AdsConfig } from './config';
import type { ConsentChoice } from '../consent';

// Configuración de anuncios calculada en el servidor y consentimiento inicial leído de la
// cookie (legible en SSR) para que el primer render coincida con la hidratación.

export const AdsConfigContext = createContext<AdsConfig>(DISABLED_ADS_CONFIG);
export const AdsConsentContext = createContext<ConsentChoice | null>(null);

export function useAdsConfig(): AdsConfig {
  return useContext(AdsConfigContext);
}
