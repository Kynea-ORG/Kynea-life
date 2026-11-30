'use client';
import { useSyncExternalStore } from 'react';
import { CONSENT_EVENT, readConsent, type ConsentChoice } from './consent';

function subscribe(cb: () => void) {
  window.addEventListener(CONSENT_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(CONSENT_EVENT, cb); window.removeEventListener('storage', cb); };
}

/** Elección del visitante sobre cookies publicitarias. `null` = aún no eligió (o en el servidor). */
export function useAdConsent(): ConsentChoice | null {
  return useSyncExternalStore(subscribe, () => readConsent(), () => null);
}
