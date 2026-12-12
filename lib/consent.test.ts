import { describe, it, expect } from 'vitest';
import { parseConsent, readConsent, writeConsent, CONSENT_KEY } from './consent';

function fakeStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => { data[k] = v; },
    removeItem: (k: string) => { delete data[k]; },
    data,
  };
}

describe('parseConsent', () => {
  it('acepta solo granted o denied', () => {
    expect(parseConsent('granted')).toBe('granted');
    expect(parseConsent('denied')).toBe('denied');
    expect(parseConsent('yes')).toBeNull();
    expect(parseConsent(null)).toBeNull();
  });
});

describe('readConsent / writeConsent', () => {
  it('sin elección previa devuelve null', () => {
    expect(readConsent(fakeStorage())).toBeNull();
  });

  it('guarda y lee la elección', () => {
    const s = fakeStorage();
    writeConsent('granted', s);
    expect(s.data[CONSENT_KEY]).toBe('granted');
    expect(readConsent(s)).toBe('granted');
  });

  it('null borra la elección para volver a preguntar', () => {
    const s = fakeStorage({ [CONSENT_KEY]: 'denied' });
    writeConsent(null, s);
    expect(readConsent(s)).toBeNull();
  });

  it('si el almacenamiento falla (modo privado) usa fallback en memoria sin lanzar', () => {
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    writeConsent(null, broken);
    expect(readConsent(broken)).toBeNull();
    expect(() => writeConsent('granted', broken)).not.toThrow();
    expect(readConsent(broken)).toBe('granted');
    writeConsent('denied', null);
    expect(readConsent(null)).toBe('denied');
    writeConsent(null, null);
    expect(readConsent(null)).toBeNull();
  });
});
