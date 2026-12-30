// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSearchSuggestions } from './useSearchSuggestions';

const abortSignal = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: () => ({ abortSignal }) }) }));
const styles = [{ id: 1, name: 'Salsa', slug: 'salsa' }];
const response = { data: { classes: [], profiles: [{ id: 'p', name: 'Sal', slug: 'sal', role: 'profesor', photo_url: null }] } };
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(220); });

beforeEach(() => { vi.useFakeTimers(); abortSignal.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('muestra estilos desde una letra y respeta debounce y StrictMode', async () => {
  abortSignal.mockResolvedValue(response);
  const { result, rerender } = renderHook((query: string) => useSearchSuggestions({ query, styles }),
    { wrapper: StrictMode, initialProps: 's' });
  expect(result.current).toMatchObject({ styles, status: 'idle' });
  await tick();
  expect(abortSignal).not.toHaveBeenCalled();
  rerender('sa');
  expect(result.current.status).toBe('loading');
  rerender('sal');
  await tick();
  expect(abortSignal).toHaveBeenCalledOnce();
  expect(result.current.profiles[0].name).toBe('Sal');
  rerender('ba');
  expect(result.current).toMatchObject({ profiles: [], styles: [], status: 'loading' });
  rerender('sal');
  expect(result.current.profiles).toEqual([]);
  await tick();
  expect(result.current.status).toBe('success');
  expect(abortSignal).toHaveBeenCalledTimes(2);
});

it('aborta al ocultar o desmontar y protege A→B→A frente a respuestas tardías', async () => {
  const pending = Promise.withResolvers<typeof response>();
  abortSignal.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ data: { classes: [], profiles: [] } })
    .mockReturnValue(new Promise(() => {}));
  const { result, rerender, unmount } = renderHook(({ query, enabled }) => useSearchSuggestions({ query, styles, enabled }),
    { initialProps: { query: 'sa', enabled: true } });
  await tick();
  rerender({ query: 'ba', enabled: true });
  expect(abortSignal.mock.calls[0][0].aborted).toBe(true);
  rerender({ query: 'sa', enabled: true });
  await tick();
  pending.resolve(response);
  await tick();
  expect(result.current).toMatchObject({ status: 'success', profiles: [] });
  rerender({ query: 'sal', enabled: true });
  await tick();
  rerender({ query: 'sal', enabled: false });
  expect(result.current).toMatchObject({ status: 'idle', styles: [] });
  expect(abortSignal.mock.calls[2][0].aborted).toBe(true);
  rerender({ query: 'sal', enabled: true });
  await tick();
  unmount();
  expect(abortSignal.mock.calls[3][0].aborted).toBe(true);
});

it('mantiene el resultado local al fallar la RPC', async () => {
  abortSignal.mockRejectedValue(new Error('offline'));
  const { result } = renderHook(() => useSearchSuggestions({ query: 'sa', styles }));
  await tick();
  expect(result.current).toMatchObject({ styles, status: 'error', profiles: [], classes: [] });
});
