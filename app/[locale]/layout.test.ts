import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const layoutSource = readFileSync(join(__dirname, 'layout.tsx'), 'utf8');

describe('app/[locale]/layout.tsx consentimiento de anuncios', () => {
  it('no usa cookies() ni next/headers para no forzar render dinámico', () => {
    expect(layoutSource).not.toMatch(/from\s+["']next\/headers["']/);
    expect(layoutSource).not.toMatch(/\bcookies\s*\(/);
    expect(layoutSource).not.toMatch(/\bCONSENT_COOKIE\b|\bparseConsent\b/);
  });

  it('pasa initialConsent undefined al AdsProvider para no pintar el banner en SSR', () => {
    expect(layoutSource).toMatch(/<AdsProvider\b[^>]*\bconfig=\{adsConfig\}[^>]*\binitialConsent=\{undefined\}/);
    expect(layoutSource).not.toMatch(/<AdsProvider\b[^>]*\binitialConsent=\{null\}/);
  });
});
