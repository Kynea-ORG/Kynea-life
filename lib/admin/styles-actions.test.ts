import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetUser,
  mockFetchIsAdmin,
  mockCreateAdminClient,
  mockSafeRevalidateTag,
  mockRevalidateLocalizedPath,
  mockClearAiCache,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockFetchIsAdmin: vi.fn(),
  mockCreateAdminClient: vi.fn(),
  mockSafeRevalidateTag: vi.fn(),
  mockRevalidateLocalizedPath: vi.fn(),
  mockClearAiCache: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

vi.mock('@/lib/admin/queries', () => ({
  fetchIsAdmin: mockFetchIsAdmin,
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: mockCreateAdminClient,
}));

vi.mock('@/lib/cache', () => ({
  safeRevalidateTag: mockSafeRevalidateTag,
  revalidateLocalizedPath: mockRevalidateLocalizedPath,
}));

vi.mock('@/lib/ai/gateway', () => ({
  clearAiCache: mockClearAiCache,
}));

import {
  listAdminDanceStyles,
  createDanceStyle,
  updateDanceStyle,
  softDeleteDanceStyle,
  restoreDanceStyle,
  uploadDanceStyleImage,
} from './styles-actions';

const ADMIN_USER = { id: 'admin-1' };
const SAMPLE_STORAGE_URL =
  'https://example.supabase.co/storage/v1/object/public/style-images/ballet.webp';
const OLD_STORAGE_URL =
  'https://example.supabase.co/storage/v1/object/public/style-images/ballet-old.webp';

// Minimal valid WebP header (RIFF....WEBP)
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46,
  0x24, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50,
  0x56, 0x50, 0x38, 0x20,
]);

function makeChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select',
    'insert',
    'update',
    'eq',
    'neq',
    'ilike',
    'is',
    'order',
    'limit',
    'single',
    'maybeSingle',
  ];
  for (const method of methods) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

describe('lib/admin/styles-actions', () => {
  beforeEach(() => {
    mockGetUser.mockReset();
    mockFetchIsAdmin.mockReset();
    mockCreateAdminClient.mockReset();
    mockSafeRevalidateTag.mockReset();
    mockRevalidateLocalizedPath.mockReset();
    mockClearAiCache.mockReset();
  });

  describe('authorization guards', () => {
    it('throws when unauthenticated before checking admin or creating admin client', async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } });

      await expect(listAdminDanceStyles()).rejects.toThrow('No autenticado');
      await expect(createDanceStyle({ name: 'Salsa' })).rejects.toThrow('No autenticado');
      await expect(updateDanceStyle(1, { name: 'Salsa' })).rejects.toThrow('No autenticado');
      await expect(softDeleteDanceStyle(1)).rejects.toThrow('No autenticado');
      await expect(restoreDanceStyle(1)).rejects.toThrow('No autenticado');
      await expect(uploadDanceStyleImage(new FormData())).rejects.toThrow('No autenticado');

      expect(mockFetchIsAdmin).not.toHaveBeenCalled();
      expect(mockCreateAdminClient).not.toHaveBeenCalled();
    });

    it('throws when user is not admin before instantiating createAdminClient', async () => {
      mockGetUser.mockResolvedValue({ data: { user: ADMIN_USER } });
      mockFetchIsAdmin.mockResolvedValue(false);

      await expect(listAdminDanceStyles()).rejects.toThrow('No autorizado');
      await expect(createDanceStyle({ name: 'Salsa' })).rejects.toThrow('No autorizado');
      await expect(updateDanceStyle(1, { name: 'Salsa' })).rejects.toThrow('No autorizado');
      await expect(softDeleteDanceStyle(1)).rejects.toThrow('No autorizado');
      await expect(restoreDanceStyle(1)).rejects.toThrow('No autorizado');
      await expect(uploadDanceStyleImage(new FormData())).rejects.toThrow('No autorizado');

      expect(mockCreateAdminClient).not.toHaveBeenCalled();
    });
  });

  describe('listAdminDanceStyles', () => {
    it('returns active and deleted styles ordered by name with class/profile counts', async () => {
      mockGetUser.mockResolvedValue({ data: { user: ADMIN_USER } });
      mockFetchIsAdmin.mockResolvedValue(true);

      const stylesChain = makeChain({
        data: [
          {
            id: 1,
            name: 'Bachata',
            slug: 'bachata',
            emoji: null,
            translations: { en: 'Bachata', pt: 'Bachata' },
            is_featured: true,
            image_url: '/categorias/bachata.webp',
            deleted_at: null,
          },
          {
            id: 2,
            name: 'Vals',
            slug: 'vals',
            emoji: null,
            translations: { en: 'Waltz', pt: 'Valsa' },
            is_featured: false,
            image_url: null,
            deleted_at: '2026-12-06T12:00:00.000Z',
          },
        ],
        error: null,
      });
      const classStylesChain = makeChain({
        data: [{ style_id: 1 }, { style_id: 1 }, { style_id: 2 }],
        error: null,
      });
      const profileStylesChain = makeChain({
        data: [{ style_id: 1 }],
        error: null,
      });

      mockCreateAdminClient.mockReturnValue({
        from: vi.fn((table: string) => {
          if (table === 'dance_styles') return stylesChain;
          if (table === 'class_styles') return classStylesChain;
          if (table === 'profile_styles') return profileStylesChain;
          throw new Error(`Unexpected table ${table}`);
        }),
      });

      const result = await listAdminDanceStyles();

      expect(stylesChain.order).toHaveBeenCalledWith('name', { ascending: true });
      expect(result).toEqual([
        {
          id: 1,
          name: 'Bachata',
          slug: 'bachata',
          emoji: null,
          translations: { en: 'Bachata', pt: 'Bachata' },
          is_featured: true,
          image_url: '/categorias/bachata.webp',
          deleted_at: null,
          classCount: 2,
          profileCount: 1,
        },
        {
          id: 2,
          name: 'Vals',
          slug: 'vals',
          emoji: null,
          translations: { en: 'Waltz', pt: 'Valsa' },
          is_featured: false,
          image_url: null,
          deleted_at: '2026-12-06T12:00:00.000Z',
          classCount: 1,
          profileCount: 0,
        },
      ]);
    });
  });

  describe('createDanceStyle', () => {
    beforeEach(() => {
      mockGetUser.mockResolvedValue({ data: { user: ADMIN_USER } });
      mockFetchIsAdmin.mockResolvedValue(true);
    });

    it('rejects empty name, invalid slug, and invalid image_url without hitting DB', async () => {
      const emptyRes = await createDanceStyle({ name: '   ' });
      expect(emptyRes).toMatchObject({ ok: false, code: 'INVALID_NAME' });

      const badSlugRes = await createDanceStyle({ name: 'Salsa', slug: 'Salsa Con Espacio!' });
      expect(badSlugRes).toMatchObject({ ok: false, code: 'INVALID_SLUG' });

      const badImageRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        image_url: 'javascript:alert(1)',
      });
      expect(badImageRes).toMatchObject({ ok: false, code: 'INVALID_IMAGE_URL' });

      const protoRelativeRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        image_url: '//evil.example/img.webp',
      });
      expect(protoRelativeRes).toMatchObject({ ok: false, code: 'INVALID_IMAGE_URL' });

      const externalHostRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        image_url: 'https://cdn.example.com/salsa.webp',
      });
      expect(externalHostRes).toMatchObject({ ok: false, code: 'INVALID_IMAGE_URL' });

      const insecureHttpRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        image_url: 'http://example.supabase.co/storage/v1/object/public/style-images/salsa.webp',
      });
      expect(insecureHttpRes).toMatchObject({ ok: false, code: 'INVALID_IMAGE_URL' });

      const nonStoragePathRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        image_url: 'https://example.supabase.co/rest/v1/dance_styles',
      });
      expect(nonStoragePathRes).toMatchObject({ ok: false, code: 'INVALID_IMAGE_URL' });

      const prevEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
      try {
        const wrongSupabaseProjectRes = await createDanceStyle({
          name: 'Salsa',
          slug: 'salsa',
          image_url: 'https://other-project.supabase.co/storage/v1/object/public/style-images/salsa.webp',
        });
        expect(wrongSupabaseProjectRes).toMatchObject({ ok: false, code: 'INVALID_IMAGE_URL' });
      } finally {
        if (prevEnv === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
        else process.env.NEXT_PUBLIC_SUPABASE_URL = prevEnv;
      }

      const longEnRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        translations: { en: 'A'.repeat(81) },
      });
      expect(longEnRes).toMatchObject({ ok: false, code: 'INVALID_NAME' });

      const longPtRes = await createDanceStyle({
        name: 'Salsa',
        slug: 'salsa',
        translations: { pt: 'B'.repeat(81) },
      });
      expect(longPtRes).toMatchObject({ ok: false, code: 'INVALID_NAME' });

      expect(mockCreateAdminClient).not.toHaveBeenCalled();
    });

    it('escapes % and _ wildcards when checking duplicate names via ilike', async () => {
      const noDupName = makeChain({ data: [], error: null });
      const noDupSlug = makeChain({ data: [], error: null });
      const insertChain = makeChain({
        data: {
          id: 43,
          name: '100% Funk_Style',
          slug: '100-funk-style',
          emoji: null,
          translations: {},
          is_featured: false,
          image_url: null,
          deleted_at: null,
        },
        error: null,
      });

      let callIdx = 0;
      mockCreateAdminClient.mockReturnValue({
        from: vi.fn(() => {
          callIdx += 1;
          if (callIdx === 1) return noDupName;
          if (callIdx === 2) return noDupSlug;
          return insertChain;
        }),
      });

      const res = await createDanceStyle({ name: '100% Funk_Style', slug: '100-funk-style' });
      expect(res.ok).toBe(true);
      expect(noDupName.ilike).toHaveBeenCalledWith('name', '100\\% Funk\\_Style');
    });

    it('rejects duplicate name or slug', async () => {
      const dupNameChain = makeChain({ data: [{ id: 9 }], error: null });
      const noDupSlugChain = makeChain({ data: [], error: null });
      let callIdx = 0;
      mockCreateAdminClient.mockReturnValue({
        from: vi.fn(() => (callIdx++ === 0 ? dupNameChain : noDupSlugChain)),
      });

      const res = await createDanceStyle({ name: 'Salsa', slug: 'salsa-nueva' });
      expect(res).toMatchObject({ ok: false, code: 'DUPLICATE_NAME' });
      expect(mockSafeRevalidateTag).not.toHaveBeenCalled();
    });

    it('auto-generates slug, inserts style, and invalidates catalog/stats/path caches', async () => {
      const noDupName = makeChain({ data: [], error: null });
      const noDupSlug = makeChain({ data: [], error: null });
      const insertChain = makeChain({
        data: {
          id: 42,
          name: 'Salsa Caleña',
          slug: 'salsa-calena',
          emoji: null,
          translations: { en: 'Cali Salsa', pt: 'Salsa Calenha' },
          is_featured: true,
          image_url: '/categorias/salsa-calena.webp',
          deleted_at: null,
        },
        error: null,
      });

      let callIdx = 0;
      mockCreateAdminClient.mockReturnValue({
        from: vi.fn(() => {
          callIdx += 1;
          if (callIdx === 1) return noDupName;
          if (callIdx === 2) return noDupSlug;
          return insertChain;
        }),
      });

      const res = await createDanceStyle({
        name: '  Salsa Caleña  ',
        translations: { en: ' Cali Salsa ', pt: 'Salsa Calenha' },
        emoji: '',
        is_featured: true,
        image_url: '  /categorias/salsa-calena.webp  ',
      });

      expect(res).toEqual({
        ok: true,
        style: {
          id: 42,
          name: 'Salsa Caleña',
          slug: 'salsa-calena',
          emoji: null,
          translations: { en: 'Cali Salsa', pt: 'Salsa Calenha' },
          is_featured: true,
          image_url: '/categorias/salsa-calena.webp',
          deleted_at: null,
          classCount: 0,
          profileCount: 0,
        },
      });
      expect(insertChain.insert).toHaveBeenCalledWith({
        name: 'Salsa Caleña',
        slug: 'salsa-calena',
        translations: { en: 'Cali Salsa', pt: 'Salsa Calenha' },
        emoji: null,
        is_featured: true,
        image_url: '/categorias/salsa-calena.webp',
      });
      expect(mockClearAiCache).toHaveBeenCalledTimes(1);
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('stats', 'max');
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('classes', 'max');
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('profiles', 'max');
      expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/');
      expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/categorias');
      expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/clases');
      expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/dashboard/admin/categorias');
    });
  });

  describe('updateDanceStyle', () => {
    beforeEach(() => {
      mockGetUser.mockResolvedValue({ data: { user: ADMIN_USER } });
      mockFetchIsAdmin.mockResolvedValue(true);
    });

    it('updates style excluding self from duplicate checks, removes previous storage image, and invalidates caches', async () => {
      const noDupName = makeChain({ data: [], error: null });
      const noDupSlug = makeChain({ data: [], error: null });
      const currentStyle = makeChain({ data: { image_url: OLD_STORAGE_URL }, error: null });
      const updateChain = makeChain({
        data: {
          id: 5,
          name: 'Ballet Clásico',
          slug: 'ballet',
          emoji: null,
          translations: { en: 'Classical Ballet', pt: 'Balé Clássico' },
          is_featured: true,
          image_url: SAMPLE_STORAGE_URL,
          deleted_at: null,
        },
        error: null,
      });
      const mockRemove = vi.fn().mockResolvedValue({ data: [], error: null });
      const mockStorageFrom = vi.fn().mockReturnValue({ remove: mockRemove });

      let callIdx = 0;
      mockCreateAdminClient.mockReturnValue({
        from: vi.fn(() => {
          callIdx += 1;
          if (callIdx === 1) return noDupName;
          if (callIdx === 2) return noDupSlug;
          if (callIdx === 3) return currentStyle;
          return updateChain;
        }),
        storage: { from: mockStorageFrom },
      });

      const prevEnv = process.env.NEXT_PUBLIC_SUPABASE_URL;
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
      try {
        const res = await updateDanceStyle(5, {
          name: 'Ballet Clásico',
          slug: 'ballet',
          translations: { en: 'Classical Ballet', pt: 'Balé Clássico' },
          is_featured: true,
          image_url: SAMPLE_STORAGE_URL,
        });

        expect(updateChain.update).toHaveBeenCalledWith({
          name: 'Ballet Clásico',
          slug: 'ballet',
          translations: { en: 'Classical Ballet', pt: 'Balé Clássico' },
          emoji: null,
          is_featured: true,
          image_url: SAMPLE_STORAGE_URL,
        });

        expect(noDupName.neq).toHaveBeenCalledWith('id', 5);
        expect(noDupSlug.neq).toHaveBeenCalledWith('id', 5);
        expect(mockStorageFrom).toHaveBeenCalledWith('style-images');
        expect(mockRemove).toHaveBeenCalledWith(['ballet-old.webp']);
        expect(res).toMatchObject({
          ok: true,
          style: { id: 5, name: 'Ballet Clásico', slug: 'ballet' },
        });
        expect(mockClearAiCache).toHaveBeenCalledTimes(1);
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
        expect(mockSafeRevalidateTag).toHaveBeenCalledWith('stats', 'max');
        expect(mockSafeRevalidateTag).toHaveBeenCalledWith('classes', 'max');
        expect(mockSafeRevalidateTag).toHaveBeenCalledWith('profiles', 'max');
        expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/');
        expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/categorias');
        expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/clases');
        expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/dashboard/admin/categorias');
      } finally {
        if (prevEnv === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
        else process.env.NEXT_PUBLIC_SUPABASE_URL = prevEnv;
      }
    });

    it('returns NOT_FOUND when style does not exist', async () => {
      const noDupName = makeChain({ data: [], error: null });
      const noDupSlug = makeChain({ data: [], error: null });
      const currentStyle = makeChain({ data: null, error: null });
      const updateChain = makeChain({ data: null, error: null });

      let callIdx = 0;
      mockCreateAdminClient.mockReturnValue({
        from: vi.fn(() => {
          callIdx += 1;
          if (callIdx === 1) return noDupName;
          if (callIdx === 2) return noDupSlug;
          if (callIdx === 3) return currentStyle;
          return updateChain;
        }),
      });

      const res = await updateDanceStyle(999, { name: 'Inexistente', slug: 'inexistente' });
      expect(res).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(mockSafeRevalidateTag).not.toHaveBeenCalled();
    });
  });

  describe('softDeleteDanceStyle & restoreDanceStyle', () => {
    beforeEach(() => {
      mockGetUser.mockResolvedValue({ data: { user: ADMIN_USER } });
      mockFetchIsAdmin.mockResolvedValue(true);
    });

    it('soft-deletes by setting deleted_at and invalidates caches', async () => {
      const deletedAt = '2026-12-06T17:00:00.000Z';
      const updateChain = makeChain({
        data: {
          id: 7,
          name: 'Tango',
          slug: 'tango',
          emoji: null,
          translations: {},
          deleted_at: deletedAt,
        },
        error: null,
      });

      mockCreateAdminClient.mockReturnValue({ from: vi.fn(() => updateChain) });

      const res = await softDeleteDanceStyle(7);
      expect(res).toMatchObject({ ok: true, style: { id: 7, deleted_at: deletedAt } });
      expect(updateChain.update).toHaveBeenCalledWith(
        expect.objectContaining({ deleted_at: expect.any(String) }),
      );
      expect(updateChain.eq).toHaveBeenCalledWith('id', 7);
      expect(mockClearAiCache).toHaveBeenCalledTimes(1);
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('stats', 'max');
      expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/dashboard/admin/categorias');
    });

    it('restores by setting deleted_at to null and invalidates caches', async () => {
      const updateChain = makeChain({
        data: {
          id: 7,
          name: 'Tango',
          slug: 'tango',
          emoji: null,
          translations: {},
          deleted_at: null,
        },
        error: null,
      });

      mockCreateAdminClient.mockReturnValue({ from: vi.fn(() => updateChain) });

      const res = await restoreDanceStyle(7);
      expect(res).toMatchObject({ ok: true, style: { id: 7, deleted_at: null } });
      expect(updateChain.update).toHaveBeenCalledWith({ deleted_at: null });
      expect(updateChain.eq).toHaveBeenCalledWith('id', 7);
      expect(mockClearAiCache).toHaveBeenCalledTimes(1);
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('catalog', 'max');
      expect(mockSafeRevalidateTag).toHaveBeenCalledWith('stats', 'max');
      expect(mockRevalidateLocalizedPath).toHaveBeenCalledWith('/dashboard/admin/categorias');
    });

    it('rejects invalid id on softDelete and restore', async () => {
      expect(await softDeleteDanceStyle(0)).toMatchObject({ ok: false, code: 'INVALID_ID' });
      expect(await restoreDanceStyle(-3)).toMatchObject({ ok: false, code: 'INVALID_ID' });
      expect(mockCreateAdminClient).not.toHaveBeenCalled();
    });
  });

  describe('uploadDanceStyleImage', () => {
    beforeEach(() => {
      mockGetUser.mockResolvedValue({ data: { user: ADMIN_USER } });
      mockFetchIsAdmin.mockResolvedValue(true);
    });

    it('rejects missing, empty, oversized, or spoofed files before touching storage', async () => {
      const noFileRes = await uploadDanceStyleImage(new FormData());
      expect(noFileRes).toMatchObject({ ok: false, code: 'NO_FILE' });

      const emptyFd = new FormData();
      emptyFd.set('file', new File([], 'empty.webp', { type: 'image/webp' }));
      expect(await uploadDanceStyleImage(emptyFd)).toMatchObject({
        ok: false,
        code: 'EMPTY_FILE',
      });

      const bigFd = new FormData();
      const bigBytes = new Uint8Array(5 * 1024 * 1024 + 1);
      bigFd.set('file', new File([bigBytes], 'big.webp', { type: 'image/webp' }));
      expect(await uploadDanceStyleImage(bigFd)).toMatchObject({
        ok: false,
        code: 'IMAGE_TOO_LARGE',
      });

      const spoofedFd = new FormData();
      spoofedFd.set(
        'file',
        new File([new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e])], 'evil.webp', {
          type: 'image/webp',
        }),
      );
      expect(await uploadDanceStyleImage(spoofedFd)).toMatchObject({
        ok: false,
        code: 'INVALID_IMAGE_TYPE',
      });

      const wrongMimeFd = new FormData();
      wrongMimeFd.set('file', new File([VALID_WEBP_BYTES], 'file.gif', { type: 'image/gif' }));
      expect(await uploadDanceStyleImage(wrongMimeFd)).toMatchObject({
        ok: false,
        code: 'INVALID_IMAGE_TYPE',
      });

      expect(mockCreateAdminClient).not.toHaveBeenCalled();
    });

    it('uploads a valid image to style-images via admin client and returns publicUrl', async () => {
      const mockUpload = vi.fn().mockResolvedValue({ error: null });
      const mockGetPublicUrl = vi.fn().mockReturnValue({
        data: { publicUrl: SAMPLE_STORAGE_URL },
      });
      const mockFrom = vi.fn().mockReturnValue({
        upload: mockUpload,
        getPublicUrl: mockGetPublicUrl,
      });

      mockCreateAdminClient.mockReturnValue({
        storage: { from: mockFrom },
      });

      const fd = new FormData();
      fd.set('file', new File([VALID_WEBP_BYTES], 'ballet.webp', { type: 'image/webp' }));
      fd.set('slug', 'Ballet Clásico');

      const res = await uploadDanceStyleImage(fd);

      expect(res).toEqual({ ok: true, url: SAMPLE_STORAGE_URL });
      expect(mockFrom).toHaveBeenCalledWith('style-images');
      expect(mockUpload).toHaveBeenCalledWith(
        expect.stringMatching(/^ballet-clasico-\d+\.webp$/),
        expect.any(Uint8Array),
        expect.objectContaining({
          cacheControl: '31536000',
          contentType: 'image/webp',
          upsert: false,
        }),
      );
    });

    it('returns UPLOAD_ERROR when Supabase storage upload fails', async () => {
      const mockUpload = vi.fn().mockResolvedValue({
        error: { message: 'Storage unavailable' },
      });
      mockCreateAdminClient.mockReturnValue({
        storage: {
          from: vi.fn().mockReturnValue({ upload: mockUpload, getPublicUrl: vi.fn() }),
        },
      });

      const fd = new FormData();
      fd.set('file', new File([VALID_WEBP_BYTES], 'salsa.webp', { type: 'image/webp' }));
      fd.set('slug', 'salsa');

      const res = await uploadDanceStyleImage(fd);
      expect(res).toEqual({
        ok: false,
        error: 'Storage unavailable',
        code: 'UPLOAD_ERROR',
      });
    });
  });
});
