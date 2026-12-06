'use client';

import { createContext, useContext } from 'react';
import type { StyleTranslations } from '@/lib/types';

export interface FooterDanceStyle {
  name: string;
  slug: string;
  translations?: StyleTranslations;
}

const FeaturedStylesContext = createContext<FooterDanceStyle[]>([]);

export function FeaturedStylesProvider({
  styles,
  children,
}: {
  styles: FooterDanceStyle[];
  children: React.ReactNode;
}) {
  return (
    <FeaturedStylesContext.Provider value={styles}>
      {children}
    </FeaturedStylesContext.Provider>
  );
}

export function useFeaturedStyles(): FooterDanceStyle[] {
  return useContext(FeaturedStylesContext);
}
