'use client';
import { useContext, useSyncExternalStore } from 'react';
import { AdsConsentContext } from './ads/client-context';
import { CONSENT_EVENT, readConsent, readConsentCookie, type ConsentChoice } from './consent';

function subscribe(cb: () => void) {
  window.addEventListener(CONSENT_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(CONSENT_EVENT, cb); window.removeEventListener('storage', cb); };
}

function getSnapshot(): ConsentChoice | null {
  // localStorage es la fuente principal; la cookie mantiene el SSR alineado.
  return readConsent() ?? readConsentCookie();
}

/**
 * Elección del visitante sobre cookies publicitarias.
 * En SSR devuelve `initialConsent` (`null` por defecto); tras montar sincroniza localStorage/cookie.
 */
export function useAdConsent(): ConsentChoice | null | undefined {
  const initial = useContext(AdsConsentContext);
  return useSyncExternalStore(subscribe, getSnapshot, () => initial);
}
