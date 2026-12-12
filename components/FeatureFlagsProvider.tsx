'use client';

import { createContext, useContext, useMemo } from 'react';
import type { FeatureFlagKey } from '@/lib/flags/registry';

const EMPTY_SET: ReadonlySet<FeatureFlagKey> = new Set();

const FeatureFlagsContext = createContext<ReadonlySet<FeatureFlagKey>>(EMPTY_SET);

export function FeatureFlagsProvider({
  activeFlags,
  children,
}: {
  activeFlags: readonly FeatureFlagKey[];
  children: React.ReactNode;
}) {
  // Estabiliza la referencia del Set según el contenido para evitar re-renders innecesarios.
  const key = activeFlags.join(',');
  const set = useMemo<ReadonlySet<FeatureFlagKey>>(
    () => new Set(activeFlags),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  return (
    <FeatureFlagsContext.Provider value={set}>
      {children}
    </FeatureFlagsContext.Provider>
  );
}

export function useFeatureFlags(): ReadonlySet<FeatureFlagKey> {
  return useContext(FeatureFlagsContext);
}

export function useFeatureFlag(flag: FeatureFlagKey): boolean {
  return useContext(FeatureFlagsContext).has(flag);
}
