import { describe, expect, it } from 'vitest';
import { mapDbClassToType } from './queries';
import type { DbClassRow } from './types';

function makeDbRow(overrides: Partial<DbClassRow> = {}): DbClassRow {
  return {
    id: 'cls-1',
    type: 'taller',
    title: 'Salsa & Bachata Fusión',
    slug: 'salsa-bachata-fusion',
    status: 'published',
    teacher_id: null,
    level_id: 1,
    venue_id: null,
    short_description: 'Fusión latina',
    full_description: 'Descripción completa',
    what_you_learn: [],
    for_whom: null,
    requirements: null,
    start_date: '2099-05-01',
    end_date: null,
    recurrence: 'mensual',
    price_type: 'Mensual',
    price: 150,
    offer_price: null,
    currency: 'PEN',
    max_spots: 20,
    available_spots: 10,
    is_trial_free: false,
    modality: 'Presencial',
    platform: null,
    access_link: null,
    cover_image: 'https://cdn.example/cover.jpg',
    cover_image_position: '50% 50%',
    cover_image_zoom: 1,
    gallery: null,
    video_url: null,
    footwear: null,
    clothing: null,
    age_group: null,
    to_bring: [],
    contact_mode: 'whatsapp',
    views_count: 0,
    contacts_count: 0,
    saved_count: 0,
    created_at: null,
    updated_at: null,
    published_at: null,
    level: { id: 1, name: 'Básico' },
    class_styles: [
      {
        style_id: 1,
        is_main: false,
        dance_styles: { id: 1, name: 'Salsa', slug: 'salsa', translations: { en: 'Salsa' } },
      },
      {
        style_id: 2,
        is_main: true,
        dance_styles: { id: 2, name: 'Bachata', slug: 'bachata', translations: { en: 'Bachata', pt: 'Bachata' } },
      },
      {
        style_id: 3,
        is_main: false,
        dance_styles: { id: 3, name: 'Danza Contemporánea', slug: 'danza-contemporanea', translations: { en: 'Contemporary Dance' } },
      },
    ],
    class_schedules: [],
    venue: null,
    teacher: null,
    ...overrides,
  };
}

describe('mapDbClassToType — DanceStyleRef', () => {
  it('toma style/styleSlug/styleTranslations del estilo con is_main=true y arma secondaryStyles con slug y translations', () => {
    const mapped = mapDbClassToType(makeDbRow());
    expect(mapped.style).toBe('Bachata');
    expect(mapped.styleSlug).toBe('bachata');
    expect(mapped.styleTranslations).toEqual({ en: 'Bachata', pt: 'Bachata' });
    expect(mapped.secondaryStyles).toEqual([
      { name: 'Salsa', slug: 'salsa', translations: { en: 'Salsa' } },
      { name: 'Danza Contemporánea', slug: 'danza-contemporanea', translations: { en: 'Contemporary Dance' } },
    ]);
  });

  it('omite secondaryStyles cuando solo hay un estilo principal', () => {
    const mapped = mapDbClassToType(
      makeDbRow({
        class_styles: [
          { style_id: 1, is_main: true, dance_styles: { id: 1, name: 'Salsa', slug: 'salsa' } },
        ],
      }),
    );
    expect(mapped.style).toBe('Salsa');
    expect(mapped.styleSlug).toBe('salsa');
    expect(mapped.secondaryStyles).toBeUndefined();
  });
});
