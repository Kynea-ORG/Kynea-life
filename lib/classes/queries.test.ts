import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockPublicFrom = vi.fn();
const mockRpc = vi.fn();
vi.mock('@/lib/supabase/public', () => ({
  getPublicClient: () => ({ from: mockPublicFrom, rpc: mockRpc }),
}));
vi.mock('@/lib/cache', () => ({
  safeCache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import {
  CLASS_SELECT,
  fetchAllPublishedClassesForSitemap,
  fetchPublishedClasses,
  fetchSimilarActiveClasses,
  mapDbClassToType,
} from './queries';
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
  it('desempata por style_id al faltar el principal, igual que sitemap y M111', async () => {
    const row = makeDbRow();
    row.class_styles = row.class_styles.filter(style => !style.is_main).reverse();
    expect(mapDbClassToType(row).styleSlug).toBe('salsa');
    const chain = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({ data: [row] }),
    };
    mockPublicFrom.mockReturnValueOnce(chain);
    expect((await fetchAllPublishedClassesForSitemap())[0].styleSlug).toBe('salsa');
    expect(chain.select).toHaveBeenCalledWith(expect.stringContaining('class_styles(style_id, is_main'));
  });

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

describe('fetchPublishedClasses — fecha Lima y cruce de medianoche', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('consulta usando yesterdayLima (no UTC today) y conserva eventos nocturnos aún en curso en la madrugada', async () => {
    // 2026-11-22 01:30 Lima = 2026-11-22T06:30:00Z (todayLima = 2026-11-22, yesterdayLima = 2026-11-21)
    vi.setSystemTime(new Date('2026-11-22T06:30:00Z'));

    const orMock = vi.fn().mockReturnThis();
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: orMock,
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({
        data: [
          makeDbRow({
            id: 'overnight-active',
            start_date: '2026-11-21',
            end_date: '2026-11-21',
            class_schedules: [{ id: 'sch-1', day_of_week: 5, start_time: '22:00:00', end_time: '03:00:00' }],
          }),
          makeDbRow({
            id: 'daytime-expired',
            start_date: '2026-11-21',
            end_date: '2026-11-21',
            class_schedules: [{ id: 'sch-2', day_of_week: 5, start_time: '14:00:00', end_time: '16:00:00' }],
          }),
          makeDbRow({
            id: 'ongoing-no-end',
            start_date: '2026-11-01',
            end_date: null,
          }),
        ],
        error: null,
      }),
    };
    mockPublicFrom.mockReturnValue(chain);

    const classes = await fetchPublishedClasses();
    expect(orMock).toHaveBeenCalledWith('end_date.is.null,end_date.gte.2026-11-21');
    expect(classes.map(c => c.id)).toEqual(['overnight-active', 'ongoing-no-end']);
  });
});

describe('fetchAllPublishedClassesForSitemap — paginación >1000', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pagina en lotes de 1000 con .range() hasta recibir una página incompleta', async () => {
    const ranges: Array<[number, number]> = [];
    const makeSitemapRow = (i: number) => ({
      id: `cls-${i}`,
      slug: `clase-${i}`,
      type: 'taller',
      end_date: null,
      updated_at: '2026-11-20T00:00:00Z',
      created_at: '2026-11-01T00:00:00Z',
      class_styles: [{ is_main: true, dance_styles: { name: 'Salsa', slug: 'salsa' } }],
    });

    mockPublicFrom.mockImplementation(() => {
      const chain = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        range: vi.fn(async (from: number, to: number) => {
          ranges.push([from, to]);
          if (from === 0) {
            return { data: Array.from({ length: 1000 }, (_, i) => makeSitemapRow(i)), error: null };
          }
          return { data: Array.from({ length: 120 }, (_, i) => makeSitemapRow(1000 + i)), error: null };
        }),
      };
      return chain;
    });

    const result = await fetchAllPublishedClassesForSitemap();
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(result).toHaveLength(1120);
    expect(result[0].id).toBe('cls-0');
    expect(result[1119].id).toBe('cls-1119');
  });
});

describe('fetchSimilarActiveClasses — filtro score > 0', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('excluye clases sin relación (score === 0) en lugar de rellenar hasta limit', async () => {
    const chain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockResolvedValue({
        data: [
          makeDbRow({
            id: 'match-style',
            class_styles: [{ style_id: 1, is_main: true, dance_styles: { id: 1, name: 'Salsa', slug: 'salsa' } }],
            venue: { name: 'Estudio A', address: null, reference: null, maps_url: null, place_id: null, lat: null, lng: null, city: 'Cusco', district: 'Wanchaq', country_code: 'PE', map_image_url: null },
          }),
          makeDbRow({
            id: 'unrelated',
            class_styles: [{ style_id: 9, is_main: true, dance_styles: { id: 9, name: 'Ballet', slug: 'ballet' } }],
            venue: { name: 'Estudio B', address: null, reference: null, maps_url: null, place_id: null, lat: null, lng: null, city: 'Arequipa', district: 'Yanahuara', country_code: 'PE', map_image_url: null },
          }),
        ],
        error: null,
      }),
    };
    mockPublicFrom.mockReturnValue(chain);

    const similar = await fetchSimilarActiveClasses(
      { id: 'target', style: 'Salsa', secondaryStyles: undefined, city: 'Lima', district: 'Miraflores' },
      4,
    );

    expect(similar.map(c => c.id)).toEqual(['match-style']);
  });
});

describe('índice léxico M112', () => {
  it('limita las columnas públicas', () => {
    expect(CLASS_SELECT).not.toMatch(/\*|embedding|source_locale|access_link/);
    expect(CLASS_SELECT).toContain('to_bring');
  });

  it('hidrata páginas en orden de relevancia sin perder clases después de la primera página', async () => {
    const rows = Array.from({ length: 101 }, (_, n) => makeDbRow({ id: String(n), to_bring: ['Rodilleras'] }));
    mockRpc.mockResolvedValueOnce({ data: rows.slice(0, 100) }).mockResolvedValueOnce({ data: rows.slice(100) });
    for (const data of [rows.slice(0, 100).reverse(), rows.slice(100)]) {
      mockPublicFrom.mockReturnValueOnce({
        select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), eq: vi.fn().mockResolvedValue({ data }),
      });
    }
    const result = await fetchPublishedClasses({ query: 'taller de rodilleras', styles: ['Salsa'], days: ['Lunes'] });
    expect(result.map(c => c.id)).toEqual(rows.map(c => c.id));
    expect(mockRpc).toHaveBeenLastCalledWith('search_published_class_ids', {
      p_query: 'rodilleras', p_filters: expect.objectContaining({ types: ['taller'], styles: ['Salsa'], days: ['0'] }),
      p_limit: 100, p_offset: 100,
    });
  });
});
