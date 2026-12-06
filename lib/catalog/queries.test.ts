import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockGetPublicClient } = vi.hoisted(() => ({
  mockGetPublicClient: vi.fn(),
}));

vi.mock('@/lib/supabase/public', () => ({
  getPublicClient: mockGetPublicClient,
}));

import { fetchDanceStyles } from './queries';
import { lookupStyleId } from './lookups';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('fetchDanceStyles (deleted_at filter)', () => {
  beforeEach(() => {
    mockGetPublicClient.mockReset();
  });

  it('filters out soft-deleted dance styles using .is("deleted_at", null)', async () => {
    const mockOrder = vi.fn().mockResolvedValue({
      data: [
        {
          id: 1,
          name: 'Salsa',
          slug: 'salsa',
          emoji: '',
          translations: { en: 'Salsa', pt: 'Salsa' },
          is_featured: true,
          image_url: '/categorias/salsa.webp',
        },
      ],
      error: null,
    });
    const mockIs = vi.fn().mockReturnValue({ order: mockOrder });
    const mockSelect = vi.fn().mockReturnValue({ is: mockIs });
    const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });

    mockGetPublicClient.mockReturnValue({ from: mockFrom });

    const styles = await fetchDanceStyles();

    expect(mockFrom).toHaveBeenCalledWith('dance_styles');
    expect(mockSelect).toHaveBeenCalledWith('id, name, slug, emoji, translations, is_featured, image_url');
    expect(mockIs).toHaveBeenCalledWith('deleted_at', null);
    expect(mockOrder).toHaveBeenCalledWith('name', { ascending: true });
    expect(styles).toHaveLength(1);
    expect(styles[0].name).toBe('Salsa');
    expect(styles[0].is_featured).toBe(true);
    expect(styles[0].image_url).toBe('/categorias/salsa.webp');
  });

  it('returns an empty array when Supabase returns an error', async () => {
    const mockOrder = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'db error' },
    });
    const mockIs = vi.fn().mockReturnValue({ order: mockOrder });
    const mockSelect = vi.fn().mockReturnValue({ is: mockIs });
    const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });

    mockGetPublicClient.mockReturnValue({ from: mockFrom });

    const styles = await fetchDanceStyles();
    expect(styles).toEqual([]);
  });
});

describe('lookupStyleId (deleted_at filter)', () => {
  it('filters active styles using .is("deleted_at", null)', async () => {
    const mockSingle = vi.fn().mockResolvedValue({ data: { id: 12 }, error: null });
    const mockIs = vi.fn().mockReturnValue({ single: mockSingle });
    const mockEq = vi.fn().mockReturnValue({ is: mockIs });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });

    const id = await lookupStyleId({ from: mockFrom } as unknown as SupabaseClient, 'Bachata');

    expect(mockFrom).toHaveBeenCalledWith('dance_styles');
    expect(mockEq).toHaveBeenCalledWith('name', 'Bachata');
    expect(mockIs).toHaveBeenCalledWith('deleted_at', null);
    expect(id).toBe(12);
  });

  it('allows looking up a soft-deleted style when includeDeleted is true', async () => {
    const mockSingle = vi.fn().mockResolvedValue({ data: { id: 99 }, error: null });
    const mockIs = vi.fn().mockReturnValue({ single: mockSingle });
    const mockEq = vi.fn().mockReturnValue({ is: mockIs, single: mockSingle });
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });

    const id = await lookupStyleId(
      { from: mockFrom } as unknown as SupabaseClient,
      'Vals',
      { includeDeleted: true },
    );

    expect(mockEq).toHaveBeenCalledWith('name', 'Vals');
    expect(mockIs).not.toHaveBeenCalled();
    expect(id).toBe(99);
  });
});
