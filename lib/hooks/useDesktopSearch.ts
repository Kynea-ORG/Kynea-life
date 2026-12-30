'use client';
import { useSyncExternalStore } from 'react';

const breakpoint = '(min-width: 768px)';

function subscribe(notify: () => void) {
  const media = window.matchMedia?.(breakpoint);
  media?.addEventListener?.('change', notify);
  return () => media?.removeEventListener?.('change', notify);
}

export function useDesktopSearch() {
  return useSyncExternalStore(subscribe,
    () => window.matchMedia?.(breakpoint).matches ?? window.innerWidth >= 768,
    () => false);
}
