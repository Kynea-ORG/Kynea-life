'use client';
import { useSyncExternalStore } from 'react';
import { CONSENT_EVENT, readConsent, type ConsentChoice } from './consent';

function subscribe(cb: () => void) {
  window.addEventListener(CONSENT_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(CONSENT_EVENT, cb); window.removeEventListener('storage', cb); };
}

/**
 * Elección del visitante sobre cookies publicitarias.
 * `undefined` = en SSR (antes de hidratar), `null` = aún no eligió en cliente.
 */
export function useAdConsent(): ConsentChoice | null | undefined {
  return useSyncExternalStore(subscribe, () => readConsent(), () => undefined);
}
