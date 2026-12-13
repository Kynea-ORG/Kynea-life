import { describe, it, expect } from 'vitest';
import { shouldLoadGtm } from './GtmScript';
import nextConfig from '../next.config';

describe('shouldLoadGtm', () => {
  it('excluye /reservas/accion en cualquier locale para no fugar el token ?t=', () => {
    expect(shouldLoadGtm('/reservas/accion')).toBe(false);
    expect(shouldLoadGtm('/reservas/accion/extra')).toBe(false);
    expect(shouldLoadGtm('/es/reservas/accion')).toBe(false);
    expect(shouldLoadGtm('/en/reservas/accion')).toBe(false);
    expect(shouldLoadGtm('/pt/reservas/accion')).toBe(false);
    expect(shouldLoadGtm(null)).toBe(false);
  });

  it('mantiene GTM activo en el resto de rutas públicas y de dashboard', () => {
    expect(shouldLoadGtm('/')).toBe(true);
    expect(shouldLoadGtm('/clases')).toBe(true);
    expect(shouldLoadGtm('/dashboard/reservas')).toBe(true);
    expect(shouldLoadGtm('/reservas')).toBe(true);
  });
});

describe('next.config headers para /reservas/accion', () => {
  it('aplica Referrer-Policy: no-referrer y Cache-Control: no-store tras la regla global', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const globalIdx = rules.findIndex(r => r.source === '/(.*)');
    const defaultRuleIdx = rules.findIndex(r => r.source === '/reservas/accion');
    const localizedRuleIdx = rules.findIndex(r => r.source === '/:locale(es|en|pt)/reservas/accion');

    expect(globalIdx).toBeGreaterThanOrEqual(0);
    expect(defaultRuleIdx).toBeGreaterThan(globalIdx);
    expect(localizedRuleIdx).toBeGreaterThan(globalIdx);

    for (const idx of [defaultRuleIdx, localizedRuleIdx]) {
      expect(rules[idx].headers).toEqual(
        expect.arrayContaining([
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
        ]),
      );
    }
  });
});
