import { describe, it, expect, vi } from 'vitest';
import { safeCache, safeRevalidateTag, revalidateLocalizedPath } from './index';

const mockRevalidatePath = vi.fn();
vi.mock('next/cache', async importOriginal => {
  const actual = await importOriginal<typeof import('next/cache')>();
  return {
    ...actual,
    revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
  };
});

describe('safeCache', () => {
  it('executes callback directly in test environment without throwing', async () => {
    const fn = vi.fn(async (x: number) => x * 2);
    const cached = safeCache(fn, ['test-key'], { revalidate: 60, tags: ['test'] });

    const result = await cached(21);
    expect(result).toBe(42);
    expect(fn).toHaveBeenCalledWith(21);
  });
});

describe('safeRevalidateTag', () => {
  it('does not throw when called outside Next.js request context', () => {
    expect(() => {
      safeRevalidateTag('classes', 'max');
    }).not.toThrow();
  });
});

describe('revalidateLocalizedPath', () => {
  it('revalidates default and all localized paths for root and nested routes', () => {
    mockRevalidatePath.mockReset();
    revalidateLocalizedPath('/');
    expect(mockRevalidatePath.mock.calls.map(c => c[0])).toEqual(['/', '/en', '/pt', '/es']);

    mockRevalidatePath.mockReset();
    revalidateLocalizedPath('/dashboard', 'layout');
    expect(mockRevalidatePath.mock.calls).toEqual([
      ['/dashboard', 'layout'],
      ['/en/dashboard', 'layout'],
      ['/pt/dashboard', 'layout'],
      ['/es/dashboard', 'layout'],
    ]);
  });
});
