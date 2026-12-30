'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  canSuggestRemotely, fetchRemoteSuggestions, matchStylesLocally, normalizeQuery,
  type RemoteSuggestions, type SearchStyleOption,
} from '@/lib/search/suggest';

type State = RemoteSuggestions & {
  key: string;
  status: 'idle' | 'loading' | 'success' | 'error';
};

function initialState(key: string): State {
  return { key, status: key ? 'loading' : 'idle', classes: [], profiles: [] };
}

export function useSearchSuggestions({ query, styles, enabled = true, debounceMs = 220 }: {
  query: string;
  styles: SearchStyleOption[];
  enabled?: boolean;
  debounceMs?: number;
}) {
  const normalized = enabled ? normalizeQuery(query) : '';
  const key = canSuggestRemotely(normalized) ? normalized : '';
  const [state, setState] = useState(() => initialState(key));
  // Invalidar durante el render, incluso al desactivar y reabrir la misma consulta.
  if (state.key !== key) setState(initialState(key));
  const matches = useMemo(() => matchStylesLocally(normalized, styles), [normalized, styles]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const data = await fetchRemoteSuggestions(key, signal);
        if (!signal.aborted) setState({ key, status: 'success', ...data });
      } catch {
        if (!signal.aborted) setState({ key, status: 'error', classes: [], profiles: [] });
      }
    }, debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, debounceMs]);

  return { styles: matches, classes: state.classes, profiles: state.profiles, status: state.status };
}
