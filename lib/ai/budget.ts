// Limita promesas con soporte opcional de AbortSignal para cancelar trabajo vencido (RPCs, fetch).
export async function within<T>(
  work: PromiseLike<T> | ((signal: AbortSignal) => PromiseLike<T>),
  ms: number,
  fallback: T,
): Promise<T> {
  const timeoutMs = Math.max(0, ms);
  const controller = typeof work === 'function' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const promise = Promise.resolve(
      typeof work === 'function' ? work(controller!.signal) : work,
    );
    // Evitar unhandledRejection si la promesa rechaza tras vencer el timeout/abort.
    promise.catch(() => {});
    return await Promise.race([
      promise,
      new Promise<T>(resolve => {
        timer = setTimeout(() => {
          controller?.abort();
          resolve(fallback);
        }, timeoutMs);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

export function searchBudget(ms: number) {
  const deadline = Date.now() + ms;
  return () => Math.max(0, deadline - Date.now());
}
