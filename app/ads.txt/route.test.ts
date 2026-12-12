import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GET } from './route';

const CLIENT = 'ca-pub-1234567890123456';
const KEYS = [
  'NEXT_PUBLIC_APP_ENV',
  'VERCEL_ENV',
  'VERCEL_TARGET_ENV',
  'NEXT_PUBLIC_ADSENSE_CLIENT',
  'NEXT_PUBLIC_ADSENSE_SLOT_BLOG_INDEX',
] as const;

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

describe('GET /ads.txt', () => {
  it('responde 200 con la línea de Google cuando hay cliente válido en producción', async () => {
    process.env.NEXT_PUBLIC_APP_ENV = 'production';
    process.env.NEXT_PUBLIC_ADSENSE_CLIENT = CLIENT;

    const res = GET();

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(await res.text()).toBe('google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
  });

  it('responde 404 sin cliente válido o fuera de producción', async () => {
    expect(GET().status).toBe(404);

    process.env.NEXT_PUBLIC_APP_ENV = 'production';
    expect(GET().status).toBe(404);

    process.env.NEXT_PUBLIC_ADSENSE_CLIENT = 'pub-invalido';
    expect(GET().status).toBe(404);

    process.env.NEXT_PUBLIC_ADSENSE_CLIENT = CLIENT;
    process.env.NEXT_PUBLIC_APP_ENV = 'development';
    expect(GET().status).toBe(404);
  });
});
