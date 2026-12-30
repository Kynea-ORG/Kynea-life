import { describe, it, expect, vi } from 'vitest';
import { checkRateLimit } from './ratelimit';

describe('checkRateLimit', () => {
  it('returns success: true when limiter is null (fail-open when credentials are not configured)', async () => {
    const res = await checkRateLimit(null, 'test-id');
    expect(res.success).toBe(true);
  });

  it('handles errors from Upstash Redis gracefully (fail-open policy)', async () => {
    const mockLimiter = {
      limit: vi.fn().mockRejectedValue(new Error('Connection timeout')),
    } as unknown as Parameters<typeof checkRateLimit>[0];

    const res = await checkRateLimit(mockLimiter, 'test-id');
    expect(res.success).toBe(true);
  });

  it('returns result correctly when limiter succeeds', async () => {
    const mockLimiter = {
      limit: vi.fn().mockResolvedValue({
        success: false,
        limit: 10,
        remaining: 0,
        reset: 123456789,
      }),
    } as unknown as Parameters<typeof checkRateLimit>[0];

    const res = await checkRateLimit(mockLimiter, 'test-id');
    expect(res.success).toBe(false);
    expect(res.remaining).toBe(0);
  });

  it('configura el cliente Redis con retry: false para fallar rápido si el host cae', async () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    const redisCtor = vi.fn();

    vi.resetModules();
    vi.doMock('@upstash/redis', () => ({
      Redis: class MockRedis {
        constructor(config: unknown) {
          redisCtor(config);
        }
      },
    }));
    process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io';
    process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';

    try {
      await import('./ratelimit');
      expect(redisCtor).toHaveBeenCalledWith(expect.objectContaining({
        url: 'https://example.upstash.io',
        token: 'test-token',
        retry: false,
      }));
    } finally {
      vi.doUnmock('@upstash/redis');
      vi.resetModules();
      if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
      else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
      else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    }
  });
});
