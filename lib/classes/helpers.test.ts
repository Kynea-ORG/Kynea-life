import { describe, it, expect, vi } from 'vitest';
import {
  buildClassColumns, venueNeedsUpdate, findOrCreateVenue, isClassExpired, isClassActive, getTodayLima,
  parseTimeSlots, parseJsonStringArray, buildScheduleRows,
} from './helpers';
import type { SupabaseClient } from '@supabase/supabase-js';

// findOrCreateVenue calls this (fetch + Storage upload) whenever lat/lng are
// set — stubbed so these tests stay deterministic/offline regardless of
// whether a Static Maps key happens to be present in the test environment.
vi.mock('@/lib/maps/staticMap', () => ({
  generateAndCacheVenueMapImage: vi.fn(async () => null),
}));

// Approval tests for buildClassColumns' contact_mode handling.
// PR1 (class-publish-wizard) widens the contact_mode union from
// 'whatsapp' | 'instagram' | 'web' to 'whatsapp' | 'instagram' | 'both'.
// This is a type-only change (the underlying cast was already a raw
// FormData passthrough), so these tests capture the RUNTIME behavior
// the migration + type edits must preserve/enable.

function fdWith(contactMode: string | null): FormData {
  const fd = new FormData();
  fd.set('type', 'taller');
  fd.set('title', 'Salsa para principiantes');
  fd.set('priceType', 'Gratis');
  fd.set('price', '0');
  fd.set('modality', 'Presencial');
  fd.set('status', 'draft');
  if (contactMode !== null) fd.set('contactMode', contactMode);
  return fd;
}

describe('buildClassColumns — contact_mode', () => {
  it('defaults to "whatsapp" when contactMode is absent from FormData', () => {
    const cols = buildClassColumns(fdWith(null), { levelId: null, venueId: null });
    expect(cols.contact_mode).toBe('whatsapp');
  });

  it('passes through "instagram" unchanged', () => {
    const cols = buildClassColumns(fdWith('instagram'), { levelId: null, venueId: null });
    expect(cols.contact_mode).toBe('instagram');
  });

  it('passes through the new "both" value (replaces the removed "web" option)', () => {
    const cols = buildClassColumns(fdWith('both'), { levelId: null, venueId: null });
    expect(cols.contact_mode).toBe('both');
  });
});

describe('buildClassColumns — slug', () => {
  it('omits slug when absent from FormData (does not trigger slug update)', () => {
    const cols = buildClassColumns(fdWith(null), { levelId: null, venueId: null });
    expect(cols.slug).toBeUndefined();
    expect('slug' in cols).toBe(false);
  });

  it('includes trimmed slug when present in FormData', () => {
    const fd = fdWith(null);
    fd.set('slug', '  salsa-cubana-avanzada  ');
    const cols = buildClassColumns(fd, { levelId: null, venueId: null });
    expect(cols.slug).toBe('salsa-cubana-avanzada');
  });

  it('includes empty string when slug is empty (requests trigger regeneration from title)', () => {
    const fd = fdWith(null);
    fd.set('slug', '   ');
    const cols = buildClassColumns(fd, { levelId: null, venueId: null });
    expect(cols.slug).toBe('');
  });
});

describe('parseTimeSlots, parseJsonStringArray & buildScheduleRows', () => {
  it('parseTimeSlots returns empty array for null/empty and parses valid slots', () => {
    expect(parseTimeSlots(null)).toEqual({ ok: true, slots: [] });
    expect(parseTimeSlots('   ')).toEqual({ ok: true, slots: [] });
    expect(
      parseTimeSlots(JSON.stringify([{ days: ['Lunes'], startTime: '19:00', endTime: '20:30' }])),
    ).toEqual({ ok: true, slots: [{ days: ['Lunes'], startTime: '19:00', endTime: '20:30' }] });
  });

  it('parseTimeSlots rejects malformed JSON, non-arrays, and invalid times', () => {
    expect(parseTimeSlots('{bad')).toEqual({ ok: false });
    expect(parseTimeSlots('{}')).toEqual({ ok: false });
    expect(parseTimeSlots('[{"days":"Lunes","startTime":"19:00","endTime":"20:00"}]')).toEqual({ ok: false });
    expect(parseTimeSlots('[{"days":["Lunes"],"startTime":"99:00","endTime":"20:00"}]')).toEqual({ ok: false });
  });

  it('parseJsonStringArray validates string arrays safely', () => {
    expect(parseJsonStringArray(null)).toEqual({ ok: true, values: [] });
    expect(parseJsonStringArray('["Zapatillas","Agua"]')).toEqual({ ok: true, values: ['Zapatillas', 'Agua'] });
    expect(parseJsonStringArray('{bad')).toEqual({ ok: false });
    expect(parseJsonStringArray('[1,2]')).toEqual({ ok: false });
  });

  it('buildScheduleRows derives fallback day from startDate and deduplicates rows', () => {
    expect(
      buildScheduleRows(
        [
          { days: ['Lunes', 'Lunes'], startTime: '19:00', endTime: '20:00' },
          { days: [], startTime: '10:00', endTime: '11:00' },
        ],
        '2026-09-07', // Lunes (day_of_week = 0)
      ),
    ).toEqual([
      { day_of_week: 0, start_time: '19:00', end_time: '20:00' },
      { day_of_week: 0, start_time: '10:00', end_time: '11:00' },
    ]);
  });
});

// ─── venueNeedsUpdate ───────────────────────────────────────────────────────
// Pure function, no mocks. Determines whether updateClassFromForm must
// re-run findOrCreateVenue (dedup lookup / insert) or keep the existing
// venue_id untouched (orphan-on-edit fix).

describe('venueNeedsUpdate', () => {
  it('returns true when current venue is null (no venue linked yet)', () => {
    expect(venueNeedsUpdate(null, { placeId: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' })).toBe(true);
  });

  it('returns true when both place_id/placeId are non-null and differ', () => {
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' },
      { placeId: 'place-2', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' }
    )).toBe(true);
  });

  it('returns false when both place_id/placeId are non-null and equal', () => {
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' },
      { placeId: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' }
    )).toBe(false);
  });

  it('returns true when incoming placeId is null and address differs from current', () => {
    expect(venueNeedsUpdate(
      { place_id: null, address: 'Av. Old 111', name: '', city: 'Lima', district: 'Miraflores' },
      { placeId: null, address: 'Av. New 222', name: '', city: 'Lima', district: 'Miraflores' }
    )).toBe(true);
  });

  it('returns false when incoming placeId is null and address equals current', () => {
    expect(venueNeedsUpdate(
      { place_id: null, address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' },
      { placeId: null, address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' }
    )).toBe(false);
  });

  it('returns true when only the name differs (place_id and address unchanged)', () => {
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: 'Old Studio', city: 'Lima', district: 'Miraflores' },
      { placeId: 'place-1', address: 'Av. Test 123', name: 'New Studio', city: 'Lima', district: 'Miraflores' }
    )).toBe(true);
  });

  // Regression: findOrCreateVenue is the only place that writes city/district
  // (extracted from Google's addressComponents) — if this comparison ignores
  // them, editing only the district on an unchanged address silently drops
  // the new value, since findOrCreateVenue never gets called.
  it('returns true when only city or district differs (place_id/address/name unchanged)', () => {
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' },
      { placeId: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Barranco' }
    )).toBe(true);
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' },
      { placeId: 'place-1', address: 'Av. Test 123', name: '', city: 'Callao', district: 'Miraflores' }
    )).toBe(true);
  });

  // Country is inferred from the class's own address (migration 48), not the
  // teacher's nationality — a class moved across a border needs the same
  // re-run findOrCreateVenue gets for a changed city/district.
  it('returns true when only country differs (place_id/address/name/city/district unchanged)', () => {
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores', country_code: 'PE' },
      { placeId: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores', country: 'VE' }
    )).toBe(true);
  });

  it('ignores country when incoming.country is not provided (manual-fallback edit, no Google data)', () => {
    expect(venueNeedsUpdate(
      { place_id: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores', country_code: 'PE' },
      { placeId: 'place-1', address: 'Av. Test 123', name: '', city: 'Lima', district: 'Miraflores' }
    )).toBe(false);
  });
});

// ─── findOrCreateVenue ──────────────────────────────────────────────────────
// Local chainable Supabase mock (no reusable helper exists yet in this repo's
// test suite). Mirrors the query shapes findOrCreateVenue is expected to use:
//   .from('venues').select('id').eq('owner_id', x).eq('place_id', y).maybeSingle()
//   .from('venues').insert({...}).select('id').single()

type MockCall = { table: string; op: 'select' | 'insert' | 'update'; args: unknown[] };

function buildSupabaseMock(opts: {
  maybeSingleResult?: { data: { id: string } | null; error: unknown };
  singleResult?: { data: { id: string } | null; error: unknown };
  updateResult?: { error: unknown };
}) {
  const calls: MockCall[] = [];
  const insertMock = vi.fn();
  const updateMock = vi.fn();

  const from = vi.fn((table: string) => {
    const chain = {
      select: vi.fn((...selectArgs: unknown[]) => {
        calls.push({ table, op: 'select', args: selectArgs });
        return {
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () =>
                opts.maybeSingleResult ?? { data: null, error: null }
              ),
            })),
          })),
          single: vi.fn(async () => opts.singleResult ?? { data: null, error: null }),
        };
      }),
      insert: vi.fn((...insertArgs: unknown[]) => {
        insertMock(...insertArgs);
        calls.push({ table, op: 'insert', args: insertArgs });
        return {
          select: vi.fn(() => ({
            single: vi.fn(async () => opts.singleResult ?? { data: null, error: null }),
          })),
        };
      }),
      update: vi.fn((...updateArgs: unknown[]) => {
        updateMock(...updateArgs);
        calls.push({ table, op: 'update', args: updateArgs });
        return {
          eq: vi.fn(async () => opts.updateResult ?? { error: null }),
        };
      }),
    };
    return chain;
  });

  return { from, calls, insertMock, updateMock } as unknown as SupabaseClient & {
    calls: MockCall[];
    insertMock: typeof insertMock;
    updateMock: typeof updateMock;
  };
}

describe('findOrCreateVenue', () => {
  const baseOpts = {
    name: 'Estudio Test',
    address: 'Av. Test 123',
    reference: 'Frente al parque',
    city: 'Lima',
    district: 'Miraflores',
  };

  it('returns the existing venue id when placeId matches an owner-scoped row (no insert, but refreshes name/reference)', async () => {
    const supabase = buildSupabaseMock({
      maybeSingleResult: { data: { id: 'venue-existing' }, error: null },
    });

    const id = await findOrCreateVenue(supabase, 'owner-1', {
      ...baseOpts, placeId: 'place-1', lat: -12.1, lng: -77.02,
    });

    expect(id).toBe('venue-existing');
    expect(supabase.insertMock).not.toHaveBeenCalled();
    expect(supabase.updateMock).toHaveBeenCalledTimes(1);
    expect(supabase.updateMock.mock.calls[0][0]).toMatchObject({ name: 'Estudio Test', reference: 'Frente al parque' });
  });

  it('inserts a new venue (with place_id/lat/lng) when placeId is provided but no match is found', async () => {
    const supabase = buildSupabaseMock({
      maybeSingleResult: { data: null, error: null },
      singleResult: { data: { id: 'venue-new' }, error: null },
    });

    const id = await findOrCreateVenue(supabase, 'owner-1', {
      ...baseOpts, placeId: 'place-2', lat: -12.2, lng: -77.03,
    });

    expect(id).toBe('venue-new');
    expect(supabase.insertMock).toHaveBeenCalledTimes(1);
    const insertedRow = supabase.insertMock.mock.calls[0][0];
    expect(insertedRow).toMatchObject({ place_id: 'place-2', lat: -12.2, lng: -77.03 });
  });

  it('always inserts (no lookup short-circuit) when placeId is null', async () => {
    const supabase = buildSupabaseMock({
      singleResult: { data: { id: 'venue-manual' }, error: null },
    });

    const id = await findOrCreateVenue(supabase, 'owner-1', {
      ...baseOpts, placeId: null, lat: null, lng: null,
    });

    expect(id).toBe('venue-manual');
    expect(supabase.insertMock).toHaveBeenCalledTimes(1);
  });

  it('includes country_code in the insert when a country is provided (Google Places extraction)', async () => {
    const supabase = buildSupabaseMock({
      maybeSingleResult: { data: null, error: null },
      singleResult: { data: { id: 'venue-new' }, error: null },
    });

    await findOrCreateVenue(supabase, 'owner-1', {
      ...baseOpts, country: 'VE', placeId: 'place-2', lat: -12.2, lng: -77.03,
    });

    expect(supabase.insertMock.mock.calls[0][0]).toMatchObject({ country_code: 'VE' });
  });

  it('omits country_code from the insert when no country was resolved (manual-fallback address, no API key)', async () => {
    const supabase = buildSupabaseMock({
      singleResult: { data: { id: 'venue-manual' }, error: null },
    });

    await findOrCreateVenue(supabase, 'owner-1', {
      ...baseOpts, placeId: null, lat: null, lng: null,
    });

    expect(supabase.insertMock.mock.calls[0][0]).not.toHaveProperty('country_code');
  });

  it('includes country_code in the update when reusing an existing venue and a country is provided', async () => {
    const supabase = buildSupabaseMock({
      maybeSingleResult: { data: { id: 'venue-existing' }, error: null },
    });

    await findOrCreateVenue(supabase, 'owner-1', {
      ...baseOpts, country: 'VE', placeId: 'place-1', lat: -12.1, lng: -77.02,
    });

    expect(supabase.updateMock.mock.calls[0][0]).toMatchObject({ country_code: 'VE' });
  });
});

describe('getTodayLima', () => {
  it('returns an ISO date string in YYYY-MM-DD format', () => {
    const today = getTodayLima();
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('isClassExpired', () => {
  it('returns false when endDate is absent or null', () => {
    expect(isClassExpired({ endDate: null }, '2026-09-06')).toBe(false);
    expect(isClassExpired({}, '2026-09-06')).toBe(false);
  });

  it('returns false when endDate is today or in the future', () => {
    expect(isClassExpired({ endDate: '2026-09-06' }, '2026-09-06')).toBe(false);
    expect(isClassExpired({ endDate: '2026-09-07' }, '2026-09-06')).toBe(false);
    expect(isClassExpired({ endDate: '2026-12-31' }, '2026-09-06')).toBe(false);
  });

  it('returns true when endDate is in the past', () => {
    expect(isClassExpired({ endDate: '2026-09-05' }, '2026-09-06')).toBe(true);
    expect(isClassExpired({ endDate: '2026-01-01' }, '2026-09-06')).toBe(true);
  });

  it('keeps overnight classes active during early hours of endDate + 1 in Lima', () => {
    // 2026-11-21 es Sábado (day_of_week = 5); evento 22:00-03:00 termina domingo 2026-11-22 03:00 Lima
    const overnightWithTimeSlots = {
      endDate: '2026-11-21',
      timeSlots: [{ days: ['Sábado'], startTime: '22:00', endTime: '03:00' }],
    };
    // Domingo 01:00 Lima = 2026-11-22T06:00:00Z
    expect(isClassExpired(overnightWithTimeSlots, '2026-11-22', new Date('2026-11-22T06:00:00Z'))).toBe(false);
    // Domingo 02:59 Lima = 2026-11-22T07:59:00Z
    expect(isClassExpired(overnightWithTimeSlots, '2026-11-22', new Date('2026-11-22T07:59:00Z'))).toBe(false);
    // Domingo 03:00 Lima = 2026-11-22T08:00:00Z
    expect(isClassExpired(overnightWithTimeSlots, '2026-11-22', new Date('2026-11-22T08:00:00Z'))).toBe(true);
    // Lunes 00:00 Lima (endDate < yesterday)
    expect(isClassExpired(overnightWithTimeSlots, '2026-11-23', new Date('2026-11-23T05:00:00Z'))).toBe(true);

    // También soporta shape class_schedules
    const overnightWithSchedules = {
      endDate: '2026-11-21',
      class_schedules: [{ day_of_week: 5, start_time: '22:00:00', end_time: '03:00:00' }],
    };
    expect(isClassExpired(overnightWithSchedules, '2026-11-22', new Date('2026-11-22T06:00:00Z'))).toBe(false);
    expect(isClassExpired(overnightWithSchedules, '2026-11-22', new Date('2026-11-22T08:00:00Z'))).toBe(true);

    // Un horario normal del mismo día sí expira al cambiar de fecha
    const daytimeClass = {
      endDate: '2026-11-21',
      timeSlots: [{ days: ['Sábado'], startTime: '14:00', endTime: '16:00' }],
    };
    expect(isClassExpired(daytimeClass, '2026-11-22', new Date('2026-11-22T06:00:00Z'))).toBe(true);
  });
});

describe('isClassActive', () => {
  it('returns false if status is not published', () => {
    expect(isClassActive({ status: 'draft', endDate: '2026-09-10' }, '2026-09-06')).toBe(false);
    expect(isClassActive({ status: 'archived', endDate: '2026-09-10' }, '2026-09-06')).toBe(false);
    expect(isClassActive({ status: 'finished', endDate: null }, '2026-09-06')).toBe(false);
  });

  it('returns true if published and has no endDate (ongoing class)', () => {
    expect(isClassActive({ status: 'published', endDate: null }, '2026-09-06')).toBe(true);
    expect(isClassActive({ status: 'published' }, '2026-09-06')).toBe(true);
  });

  it('returns true if published and endDate is today or later', () => {
    expect(isClassActive({ status: 'published', endDate: '2026-09-06' }, '2026-09-06')).toBe(true);
    expect(isClassActive({ status: 'published', endDate: '2026-09-20' }, '2026-09-06')).toBe(true);
  });

  it('returns false if published but endDate has already passed', () => {
    expect(isClassActive({ status: 'published', endDate: '2026-09-05' }, '2026-09-06')).toBe(false);
    expect(isClassActive({ status: 'published', endDate: '2026-08-15' }, '2026-09-06')).toBe(false);
  });
});

