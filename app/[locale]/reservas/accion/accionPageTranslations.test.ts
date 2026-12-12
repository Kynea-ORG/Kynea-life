import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import esBooking from '@/messages/es/booking.json';
import enBooking from '@/messages/en/booking.json';
import ptBooking from '@/messages/pt/booking.json';

const locales = {
  es: esBooking.accionPage,
  en: enBooking.accionPage,
  pt: ptBooking.accionPage,
} as const;

/**
 * Keys consumed by AccionReservaClient through `useTranslations('booking.accionPage')`.
 * The regex only matches the lowercase `t(...)` helper, so `statusT(...)` (booking.status
 * namespace) is intentionally ignored.
 */
function collectUsedKeys(source: string): string[] {
  const keys = new Set<string>();
  for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) {
    keys.add(match[1]);
  }
  return [...keys].sort();
}

describe('booking.accionPage translations', () => {
  const source = readFileSync(join(__dirname, 'AccionReservaClient.tsx'), 'utf8');
  const usedKeys = collectUsedKeys(source);

  it('finds the translation keys used by AccionReservaClient', () => {
    expect(usedKeys.length).toBeGreaterThan(0);
    expect(usedKeys).toEqual(expect.arrayContaining(['confirmCta', 'releaseCta']));
  });

  it.each(Object.entries(locales))('defines every used key in %s', (locale, messages) => {
    const missing = usedKeys.filter((key) => !(key in messages));
    expect({ locale, missing }).toEqual({ locale, missing: [] });
  });

  it('keeps the same accionPage key set across es, en and pt', () => {
    const es = Object.keys(locales.es).sort();
    expect(Object.keys(locales.en).sort()).toEqual(es);
    expect(Object.keys(locales.pt).sort()).toEqual(es);
  });
});
