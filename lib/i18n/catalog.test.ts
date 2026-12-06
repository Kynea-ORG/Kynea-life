import { describe, expect, it } from 'vitest';
import esCommon from '@/messages/es/common.json';
import enCommon from '@/messages/en/common.json';
import ptCommon from '@/messages/pt/common.json';
import esCatalog from '@/messages/es/catalog.json';
import enCatalog from '@/messages/en/catalog.json';
import ptCatalog from '@/messages/pt/catalog.json';
import {
  buildStyleTranslationsMap,
  formatLocalizedFriendlyDate,
  formatLocalizedPrice,
  formatLocalizedTimeSlots,
  normalizeStyleSlug,
  translateClassType,
  translateDay,
  translateLevel,
  translateModality,
  translatePriceType,
  translateStyleName,
  translateTimeOfDay,
} from './catalog';

const esMessages = { common: esCommon, catalog: esCatalog };
const enMessages = { common: enCommon, catalog: enCatalog };
const ptMessages = { common: ptCommon, catalog: ptCatalog };

describe('lib/i18n/catalog', () => {
  it('normalizes style names into canonical slugs', () => {
    expect(normalizeStyleSlug('Contemporáneo')).toBe('contemporaneo');
    expect(normalizeStyleSlug('Danzas Árabes')).toBe('danzas-arabes');
    expect(normalizeStyleSlug('Jazz Lírico')).toBe('jazz-lirico');
  });

  it('translates closed catalog enums across es, en, pt without altering unknown values', () => {
    expect(translateClassType(esMessages, 'clase-suelta')).toBe('Clase suelta');
    expect(translateClassType(enMessages, 'clase-suelta')).toBe('Drop-in');
    expect(translateClassType(ptMessages, 'clase-suelta')).toBe('Aula avulsa');
    expect(translateClassType(enMessages, 'unknown-type')).toBe('unknown-type');

    expect(translateModality(enMessages, 'Presencial')).toBe('In-person');
    expect(translateModality(ptMessages, 'Presencial')).toBe('Presencial');

    expect(translatePriceType(enMessages, 'Por clase')).toBe('Per class');
    expect(translatePriceType(ptMessages, 'Mensual')).toBe('Mensal');

    expect(translateLevel(enMessages, 'Principiante')).toBe('Beginner');
    expect(translateLevel(ptMessages, 'Intermedio')).toBe('Intermediário');

    expect(translateDay(enMessages, 'Miércoles')).toBe('Wednesday');
    expect(translateDay(enMessages, 'Miércoles', true)).toBe('Wed');
    expect(translateDay(ptMessages, 'Lunes', true)).toBe('Seg');
    expect(translateDay(enMessages, 'Hoy')).toBe('Today');

    expect(translateTimeOfDay(enMessages, 'Noche (18–23)')).toBe('Evening (18–23)');
    expect(translateTimeOfDay(ptMessages, 'Mañana (6–12)')).toBe('Manhã (6–12)');
  });

  it('translates dance styles from DB translations by locale and falls back to style.name', () => {
    const contemporaneo = { name: 'Contemporáneo', translations: { en: 'Contemporary', pt: 'Contemporâneo' } };
    const ballet = { name: 'Ballet', translations: { en: 'Ballet', pt: 'Balé' } };
    const danzasArabes = { name: 'Danzas árabes', translations: { en: 'Belly Dance', pt: 'Dança do Ventre' } };
    const marinera = { name: 'Marinera', translations: {} };

    expect(translateStyleName(contemporaneo, 'es')).toBe('Contemporáneo');
    expect(translateStyleName(contemporaneo, 'en')).toBe('Contemporary');
    expect(translateStyleName(ballet, 'pt')).toBe('Balé');
    expect(translateStyleName(danzasArabes, 'en')).toBe('Belly Dance');
    expect(translateStyleName(danzasArabes, 'pt')).toBe('Dança do Ventre');
    expect(translateStyleName(marinera, 'en')).toBe('Marinera');
    expect(translateStyleName({ name: 'Tondero' }, 'pt')).toBe('Tondero');
    expect(translateStyleName({ name: 'Festejo', translations: { en: '   ', pt: '' } }, 'en')).toBe('Festejo');
    expect(translateStyleName({ name: 'Festejo', translations: { en: '  Festejo Dance  ' } }, 'en')).toBe('Festejo Dance');
  });

  it('builds a compact style translations map excluding empty entries', () => {
    const map = buildStyleTranslationsMap([
      { name: 'Contemporáneo', translations: { en: 'Contemporary', pt: 'Contemporâneo' } },
      { name: 'Marinera', translations: {} },
      { name: 'Tondero' },
    ]);
    expect(map).toEqual({
      'Contemporáneo': { en: 'Contemporary', pt: 'Contemporâneo' },
    });
  });

  it('works with only common messages (e.g. Home SSR payload without catalog)', () => {
    const homeOnly = { common: enCommon };
    expect(translateClassType(homeOnly, 'taller')).toBe('Workshop');
    expect(translateLevel(homeOnly, 'Principiante')).toBe('Beginner');
    expect(translateModality(homeOnly, 'Presencial')).toBe('In-person');
    expect(translateDay(homeOnly, 'Lunes')).toBe('Monday');
  });

  it('formats localized prices, dates and time slots', () => {
    expect(formatLocalizedPrice('Gratis', 0, 'PEN', enMessages)).toBe('Free');
    expect(formatLocalizedPrice('Mensual', 120, 'PEN', esMessages)).toBe('PEN 120/mes');
    expect(formatLocalizedPrice('Mensual', 120, 'PEN', enMessages)).toBe('PEN 120/mo');
    expect(formatLocalizedPrice('Por clase', 35, 'PEN', ptMessages)).toBe('PEN 35/aula');

    expect(formatLocalizedFriendlyDate('2026-08-10', 'en')).toContain('Aug');
    expect(
      formatLocalizedTimeSlots(
        [{ days: ['Lunes', 'Miércoles'], startTime: '19:00:00', endTime: '20:30:00' }],
        enMessages,
      ),
    ).toBe('Monday, Wednesday · 19:00 – 20:30');
  });
});
