import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockCreateClient,
  mockCreateAdminClient,
  mockAssertRole,
  mockFetchIsAdmin,
  mockCheckRateLimit,
  mockUserUpload,
  mockAdminUpload,
  mockAdminGetPublicUrl,
  mockAdminStorageFrom,
} = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockCreateAdminClient: vi.fn(),
  mockAssertRole: vi.fn(),
  mockFetchIsAdmin: vi.fn(),
  mockCheckRateLimit: vi.fn(),
  mockUserUpload: vi.fn(),
  mockAdminUpload: vi.fn(),
  mockAdminGetPublicUrl: vi.fn(),
  mockAdminStorageFrom: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({ createClient: mockCreateClient }));
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: mockCreateAdminClient }));
vi.mock('@/lib/auth/assertRole', () => ({ assertRole: mockAssertRole }));
vi.mock('@/lib/admin/queries', () => ({ fetchIsAdmin: mockFetchIsAdmin }));
vi.mock('@/lib/ratelimit', () => ({
  imageUploadRateLimiter: {},
  checkRateLimit: mockCheckRateLimit,
}));
vi.mock('@/lib/i18n/actionLocale', () => ({ getActionLocale: vi.fn(async () => 'es') }));

import { uploadClassImage } from './imageActions';
import { uploadBlogImage } from '@/lib/blog/imageActions';
import { uploadProfileImage } from '@/lib/profiles/imageActions';

function makeValidPngFile(name = 'photo.png'): File {
  // 24-byte PNG header with 800x600 dimensions in IHDR (bytes 16..23)
  const buf = new Uint8Array(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(16, 800);
  view.setUint32(20, 600);
  return new File([buf], name, { type: 'image/png' });
}

function makeFormData(file: File): FormData {
  const fd = new FormData();
  fd.set('file', file);
  return fd;
}

describe('storage image upload actions use createAdminClient after validation (KYN-16)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockResolvedValue({ success: true });
    mockAssertRole.mockResolvedValue(undefined);
    mockFetchIsAdmin.mockResolvedValue(true);
    mockAdminUpload.mockResolvedValue({ error: null });
    mockAdminGetPublicUrl.mockImplementation((path: string) => ({
      data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/${path}` },
    }));
    mockAdminStorageFrom.mockReturnValue({
      upload: mockAdminUpload,
      getPublicUrl: mockAdminGetPublicUrl,
    });
    mockCreateAdminClient.mockReturnValue({
      storage: { from: mockAdminStorageFrom },
    });
    mockCreateClient.mockResolvedValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-123' } } }) },
      storage: { from: vi.fn(() => ({ upload: mockUserUpload })) },
    });
  });

  it('uploadClassImage uploads to class-images via admin client and not user client', async () => {
    const res = await uploadClassImage(makeFormData(makeValidPngFile()));

    expect(res.error).toBeUndefined();
    expect(res.url).toContain('user-123/');
    expect(mockCreateAdminClient).toHaveBeenCalledTimes(1);
    expect(mockAdminStorageFrom).toHaveBeenCalledWith('class-images');
    expect(mockAdminUpload).toHaveBeenCalledTimes(1);
    expect(mockUserUpload).not.toHaveBeenCalled();
  });

  it('uploadClassImage rejects SVG before instantiating createAdminClient', async () => {
    const svg = new File(['<svg><script>alert(1)</script></svg>'], 'x.svg', { type: 'image/svg+xml' });
    const res = await uploadClassImage(makeFormData(svg));

    expect(res.error).toBeTruthy();
    expect(mockCreateAdminClient).not.toHaveBeenCalled();
  });

  it('uploadBlogImage uploads to blog-images via admin client after admin check', async () => {
    const res = await uploadBlogImage(makeFormData(makeValidPngFile()));

    expect(res.error).toBeUndefined();
    expect(res.url).toContain('user-123/');
    expect(mockCreateAdminClient).toHaveBeenCalledTimes(1);
    expect(mockAdminStorageFrom).toHaveBeenCalledWith('blog-images');
    expect(mockUserUpload).not.toHaveBeenCalled();
  });

  it('uploadBlogImage rejects non-admin before instantiating createAdminClient', async () => {
    mockFetchIsAdmin.mockResolvedValueOnce(false);
    const res = await uploadBlogImage(makeFormData(makeValidPngFile()));

    expect(res.error).toBeTruthy();
    expect(mockCreateAdminClient).not.toHaveBeenCalled();
  });

  it('uploadProfileImage uploads to class-images via admin client', async () => {
    const res = await uploadProfileImage(makeFormData(makeValidPngFile()), 'photo');

    expect(res.url).toContain('user-123/');
    expect(res.url).toContain('-photo.png');
    expect(mockCreateAdminClient).toHaveBeenCalledTimes(1);
    expect(mockAdminStorageFrom).toHaveBeenCalledWith('class-images');
    expect(mockUserUpload).not.toHaveBeenCalled();
  });
});
