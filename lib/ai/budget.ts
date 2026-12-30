// Limita también promesas que no admiten AbortSignal (auth, caché, SDKs).
export async function within<T>(work: PromiseLike<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise<T>(resolve => { timer = setTimeout(() => resolve(fallback), Math.max(0, ms)); }),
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
