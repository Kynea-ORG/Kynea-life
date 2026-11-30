// Elección del visitante sobre cookies publicitarias (Google AdSense). Se guarda en el navegador
// (localStorage) y solo afecta a los anuncios: sin "granted" no se carga nada de Google AdSense.

export type ConsentChoice = 'granted' | 'denied';

export const CONSENT_KEY = 'kynea_ad_consent';
export const CONSENT_EVENT = 'kynea:consent-change';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function parseConsent(raw: string | null): ConsentChoice | null {
  return raw === 'granted' || raw === 'denied' ? raw : null;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readConsent(storage: StorageLike | null = defaultStorage()): ConsentChoice | null {
  try {
    return storage ? parseConsent(storage.getItem(CONSENT_KEY)) : null;
  } catch {
    return null;
  }
}

/** `null` borra la elección (la próxima visita vuelve a preguntar). */
export function writeConsent(choice: ConsentChoice | null, storage: StorageLike | null = defaultStorage()): void {
  try {
    if (!storage) return;
    if (choice === null) storage.removeItem(CONSENT_KEY);
    else storage.setItem(CONSENT_KEY, choice);
  } catch {
    // Almacenamiento bloqueado: la elección solo vale para esta página.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CONSENT_EVENT));
}
