import { describe, it, expect, vi } from 'vitest';
import { within, searchBudget } from './budget';

describe('within & searchBudget', () => {
  it('resuelve el valor si la promesa termina antes del timeout', async () => {
    const res = await within(Promise.resolve('ok'), 100, 'fallback');
    expect(res).toBe('ok');
  });

  it('aborta el AbortSignal y devuelve fallback cuando vence el timeout sin unhandledRejection', async () => {
    vi.useFakeTimers();
    try {
      let capturedSignal: AbortSignal | undefined;
      const promise = within(
        signal => {
          capturedSignal = signal;
          return new Promise<string>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        },
        200,
        'fallback',
      );

      await vi.advanceTimersByTimeAsync(200);
      const res = await promise;
      expect(res).toBe('fallback');
      expect(capturedSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('no aborta el AbortSignal si la función resuelve a tiempo', async () => {
    let capturedSignal: AbortSignal | undefined;
    const res = await within(
      signal => {
        capturedSignal = signal;
        return Promise.resolve('fast');
      },
      200,
      'fallback',
    );
    expect(res).toBe('fast');
    expect(capturedSignal?.aborted).toBe(false);
  });

  it('searchBudget nunca devuelve valores negativos', () => {
    vi.useFakeTimers();
    try {
      const remaining = searchBudget(500);
      expect(remaining()).toBe(500);
      vi.advanceTimersByTime(700);
      expect(remaining()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
