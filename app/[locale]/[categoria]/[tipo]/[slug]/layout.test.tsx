import { describe, expect, it, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  notFound: vi.fn<() => never>(() => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  }),
  fetchClassBySlugOrId: vi.fn(),
}));

vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('@/lib/classes/queries', () => ({
  fetchClassBySlugOrId: mocks.fetchClassBySlugOrId,
}));

const { default: ClaseDetailLayout } = await import('./layout');

const params = Promise.resolve({ slug: 'slug-que-no-existe' });

beforeEach(() => {
  mocks.notFound.mockClear();
  mocks.fetchClassBySlugOrId.mockReset();
});

describe('ClaseDetailLayout · status 404 antes de streaming', () => {
  it('llama a notFound() cuando el slug no existe', async () => {
    mocks.fetchClassBySlugOrId.mockResolvedValue(null);

    await expect(ClaseDetailLayout({ children: null, params })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
  });

  it('llama a notFound() cuando la clase existe pero no está publicada', async () => {
    mocks.fetchClassBySlugOrId.mockResolvedValue({ status: 'archived' });

    await expect(ClaseDetailLayout({ children: null, params })).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
  });

  it('deja renderizar la ficha de una clase publicada', async () => {
    mocks.fetchClassBySlugOrId.mockResolvedValue({ status: 'published' });
    const children = 'ficha';

    await expect(ClaseDetailLayout({ children, params })).resolves.toBe(children);
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
