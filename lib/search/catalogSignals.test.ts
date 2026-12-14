// lib/search/catalogSignals.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  computeCatalogSignals,
  buildAiSuggestions,
  getTodayLimaDateStr,
  getTodayWeekdayName,
  getTomorrowWeekdayName,
  getTodayLimaHour,
  fetchDailySuggestionsFromDb,
  saveDailySuggestionsToDb,
  generateCatalogAiSuggestions,
  getHomeCatalogAiSuggestions,
  refreshCatalogAiSuggestions,
  buildLocalCatalogAiSuggestions,
  resetCatalogRefreshStateForTesting,
  REFRESH_FAILURE_BACKOFF_MS,
} from './catalogSignals';
import { getValidClassBadges } from '@/lib/ai/badges';
import type { DanceClass } from '@/lib/types';
import type { SupabaseClient } from '@supabase/supabase-js';

const { mockGenerateDaySuggestions, mockCreateAdminClient } = vi.hoisted(() => ({
  mockGenerateDaySuggestions: vi.fn(),
  mockCreateAdminClient: vi.fn(),
}));

vi.mock('@/lib/ai/gateway', () => ({
  generateDynamicDaySuggestions: mockGenerateDaySuggestions,
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: mockCreateAdminClient,
}));

function cls(over: Partial<DanceClass> & { id: string }): DanceClass {
  return {
    title: 'Clase',
    style: 'Salsa',
    level: 'Intermedio',
    shortDescription: '',
    fullDescription: '',
    price: 100,
    modality: 'Presencial',
    district: 'Miraflores',
    city: 'Lima',
    ageGroup: 'Mayor +18 años',
    timeSlots: [{ days: ['Martes'], startTime: '19:30', endTime: '20:30' }],
    ...over,
  } as DanceClass;
}

describe('computeCatalogSignals', () => {
  it('cuenta estilos (principal y secundarios) y distritos, ordenados por frecuencia', () => {
    const s = computeCatalogSignals([
      cls({ id: '1', style: 'Salsa', district: 'Miraflores' }),
      cls({ id: '2', style: 'Salsa', district: 'Lince' }),
      cls({ id: '3', style: 'Bachata', secondaryStyles: [{ name: 'Salsa', slug: 'salsa' }], district: 'Miraflores' }),
    ]);
    expect(s.totalClasses).toBe(3);
    expect(s.styles).toEqual([{ name: 'Salsa', count: 3 }, { name: 'Bachata', count: 1 }]);
    expect(s.districts[0]).toEqual({ name: 'Miraflores', count: 2 });
    expect(s.levels).toEqual(['Intermedio']);
  });

  it('ignora estilos y distritos vacíos', () => {
    const s = computeCatalogSignals([cls({ id: '1', style: '', district: '  ' })]);
    expect(s.styles).toEqual([]);
    expect(s.districts).toEqual([]);
  });

  it('devuelve señales vacías sin clases', () => {
    const s = computeCatalogSignals([]);
    expect(s.totalClasses).toBe(0);
    expect(s.styles).toEqual([]);
    expect(s.beginnerPair).toBeNull();
  });
});

describe('buildAiSuggestions', () => {
  const beginnerSalsa = cls({
    id: 'b', style: 'Salsa', level: 'Principiante', district: 'Miraflores',
    timeSlots: [{ days: ['Sábado'], startTime: '10:00', endTime: '11:00' }],
  });
  const kidsHeels = cls({
    id: 'k', style: 'Heels', level: 'Principiante', district: 'Lince', title: 'Heels Kids',
    ageGroup: 'Niños', timeSlots: [{ days: ['Sábado'], startTime: '11:00', endTime: '12:00' }],
  });
  const adultsEvening = cls({ id: 'e', style: 'Bachata', district: 'Lince' });

  it('sin clases no inventa nada: sin prompts y solo el placeholder neutro', () => {
    const r = buildAiSuggestions(computeCatalogSignals([]));
    expect(r.quickPrompts).toEqual([]);
    expect(r.placeholders).toEqual(['Cuéntame qué tienes en mente…']);
  });

  it('el primer placeholder siempre es el estático del primer paint', () => {
    const r = buildAiSuggestions(computeCatalogSignals([beginnerSalsa, kidsHeels, adultsEvening]));
    expect(r.placeholders[0]).toBe('Cuéntame qué tienes en mente…');
  });

  it('usa estilos y distritos reales en las sugerencias', () => {
    const r = buildAiSuggestions(computeCatalogSignals([beginnerSalsa]));
    const all = [...r.quickPrompts, ...r.placeholders].join(' | ');
    expect(all).toContain('Salsa');
    expect(all).toContain('Miraflores');
    expect(all).not.toMatch(/Bachata|Heels|Lince/);
  });

  it('no sugiere niños si no hay clases para niños', () => {
    const r = buildAiSuggestions(computeCatalogSignals([beginnerSalsa, adultsEvening]));
    expect([...r.quickPrompts, ...r.placeholders].join(' ').toLowerCase()).not.toContain('niño');
    expect([...r.quickPrompts, ...r.placeholders].join(' ').toLowerCase()).not.toContain('hija');
  });

  it('sugiere niños cuando existen, y fin de semana solo si coincide con una clase infantil de fin de semana', () => {
    const r = buildAiSuggestions(computeCatalogSignals([beginnerSalsa, kidsHeels]));
    const kids = r.quickPrompts.find(p => p.toLowerCase().includes('niño'));
    expect(kids).toBeDefined();
    expect(kids).toContain('fin de semana');

    const weekdayKids = cls({ ...kidsHeels, id: 'k2', timeSlots: [{ days: ['Martes'], startTime: '16:00', endTime: '17:00' }] });
    const r2 = buildAiSuggestions(computeCatalogSignals([weekdayKids]));
    const kids2 = r2.quickPrompts.find(p => p.toLowerCase().includes('niño'));
    expect(kids2).toBeDefined();
    expect(kids2).not.toContain('fin de semana');
  });

  it('no sugiere "después del trabajo" si no hay clases a partir de las 18:00', () => {
    const r = buildAiSuggestions(computeCatalogSignals([beginnerSalsa, kidsHeels]));
    expect([...r.quickPrompts, ...r.placeholders].join(' ').toLowerCase()).not.toContain('trabajo');
  });

  it('sugiere "después del trabajo" si existe al menos una clase nocturna', () => {
    const r = buildAiSuggestions(computeCatalogSignals([adultsEvening]));
    expect([...r.quickPrompts, ...r.placeholders].join(' ').toLowerCase()).toContain('trabajo');
  });

  it('"sábados en la mañana" solo aparece si hay una clase sabatina matutina', () => {
    const withSat = buildAiSuggestions(computeCatalogSignals([beginnerSalsa]));
    expect(withSat.placeholders.join(' ')).toContain('sábados en la mañana');
    const without = buildAiSuggestions(computeCatalogSignals([adultsEvening]));
    expect(without.placeholders.join(' ')).not.toContain('sábados');
  });

  it('principiantes: usa el estilo con clase de nivel inicial, no el más popular', () => {
    const popular = [1, 2, 3].map(i => cls({ id: `p${i}`, style: 'Bachata', level: 'Avanzado' }));
    const r = buildAiSuggestions(computeCatalogSignals([...popular, beginnerSalsa]));
    const begin = r.quickPrompts.find(p => p.toLowerCase().includes('desde cero'));
    expect(begin).toContain('Salsa');
    expect(begin).not.toContain('Bachata');
  });

  it('devuelve como máximo 4 prompts rápidos', () => {
    const r = buildAiSuggestions(computeCatalogSignals([beginnerSalsa, kidsHeels, adultsEvening]));
    expect(r.quickPrompts.length).toBeLessThanOrEqual(4);
    expect(r.quickPrompts.length).toBeGreaterThan(0);
  });

  it('es determinista', () => {
    const classes = [beginnerSalsa, kidsHeels, adultsEvening];
    expect(buildAiSuggestions(computeCatalogSignals(classes)))
      .toEqual(buildAiSuggestions(computeCatalogSignals(classes)));
  });

  it('cada filtro implícito de un prompt está respaldado por una clase real (badges)', () => {
    const classes = [beginnerSalsa, kidsHeels, adultsEvening];
    const r = buildAiSuggestions(computeCatalogSignals(classes));
    const probes: [RegExp, string][] = [
      [/niño/i, 'Para niños'],
      [/desde cero/i, 'Para principiantes'],
      [/trabajo/i, 'Post-trabajo'],
    ];
    for (const prompt of [...r.quickPrompts, ...r.placeholders]) {
      for (const [re, badge] of probes) {
        if (re.test(prompt)) {
          expect(classes.some(c => getValidClassBadges(c, [badge]).length > 0)).toBe(true);
        }
      }
    }
  });
});

describe('daily_search_suggestions db integration', () => {
  it('getTodayLimaDateStr formatea correctamente YYYY-MM-DD en hora de Lima', () => {
    // 2026-10-12T15:00:00Z en Lima (UTC-5) es 2026-10-12
    const d = new Date('2026-10-12T15:00:00Z');
    expect(getTodayLimaDateStr(d)).toBe('2026-10-12');
  });

  it('getTodayWeekdayName devuelve el día de la semana capitalizado en español', () => {
    const d = new Date('2026-10-12T15:00:00Z');
    expect(getTodayWeekdayName(d)).toBe('Lunes');
  });

  it('getTomorrowWeekdayName devuelve el día siguiente capitalizado en español', () => {
    // 2026-10-12T15:00:00Z es Lunes en Lima, mañana es Martes
    const d = new Date('2026-10-12T15:00:00Z');
    expect(getTomorrowWeekdayName(d)).toBe('Martes');
  });

  it('getTodayLimaHour devuelve la hora actual en zona de Lima (UTC-5)', () => {
    // 2026-10-12T15:00:00Z es 10:00 AM en Lima
    const d = new Date('2026-10-12T15:00:00Z');
    expect(getTodayLimaHour(d)).toBe(10);
  });

  it('fetchDailySuggestionsFromDb devuelve null si no hay fila o hay error', async () => {
    const queryObj = {
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    };
    queryObj.eq.mockReturnValue(queryObj);

    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(queryObj),
      }),
    } as unknown as SupabaseClient;

    const res = await fetchDailySuggestionsFromDb(mockClient, '2026-10-12', 'Lima', 10);
    expect(res).toBeNull();
  });

  it('fetchDailySuggestionsFromDb devuelve prompts y placeholders cuando existen', async () => {
    const queryObj = {
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          quick_prompts: ['🕺 Salsa este fin de semana', '💃 Bachata en Miraflores'],
          placeholders: ['¿Qué quieres bailar hoy?'],
        },
        error: null,
      }),
    };
    queryObj.eq.mockReturnValue(queryObj);

    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(queryObj),
      }),
    } as unknown as SupabaseClient;

    const res = await fetchDailySuggestionsFromDb(mockClient, '2026-10-12', 'Lima', 10);
    expect(res).not.toBeNull();
    expect(res?.quickPrompts).toEqual(['🕺 Salsa este fin de semana', '💃 Bachata en Miraflores']);
    expect(res?.placeholders).toEqual(['¿Qué quieres bailar hoy?']);
  });

  it('saveDailySuggestionsToDb invoca la RPC save_daily_search_suggestions con ciudad y hora', async () => {
    const rpcMock = vi.fn().mockResolvedValue({ data: null, error: null });
    const mockClient = {
      rpc: rpcMock,
    } as unknown as SupabaseClient;

    const result = await saveDailySuggestionsToDb(
      { quickPrompts: ['🕺 Salsa'], placeholders: ['Buscar salsa…'] },
      mockClient,
      '2026-10-12',
      'Lunes',
      'Lima',
      14
    );

    expect(result).toEqual({ ok: true });
    expect(rpcMock).toHaveBeenCalledWith('save_daily_search_suggestions', {
      p_date: '2026-10-12',
      p_weekday: 'Lunes',
      p_quick_prompts: ['🕺 Salsa'],
      p_placeholders: ['Buscar salsa…'],
      p_city: 'Lima',
      p_hour: 14,
    });
  });

  it('saveDailySuggestionsToDb reporta { ok: false, error } cuando la RPC devuelve error', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpcMock = vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    const mockClient = { rpc: rpcMock } as unknown as SupabaseClient;

    const result = await saveDailySuggestionsToDb(
      { quickPrompts: ['🕺 Salsa'], placeholders: ['Buscar salsa…'] },
      mockClient,
      '2026-10-12',
      'Lunes',
      'Lima',
      14,
      'en'
    );

    expect(result).toEqual({ ok: false, error: 'permission denied' });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('generateCatalogAiSuggestions utiliza la caché de BD si está presente', async () => {
    const queryObj = {
      eq: vi.fn(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          quick_prompts: ['🌟 Salsa desde la BD'],
          placeholders: ['Placeholder BD'],
        },
        error: null,
      }),
    };
    queryObj.eq.mockReturnValue(queryObj);

    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(queryObj),
      }),
      rpc: vi.fn(),
    } as unknown as SupabaseClient;

    const res = await generateCatalogAiSuggestions([], mockClient);
    expect(res.quickPrompts).toEqual(['🌟 Salsa desde la BD']);
    expect(res.placeholders).toEqual(['Placeholder BD']);
    expect(mockClient.rpc).not.toHaveBeenCalled();
  });

  it('buildAiSuggestions genera prompts y placeholders localizados en en y pt', () => {
    const signals = computeCatalogSignals([
      cls({ id: 'b', style: 'Salsa', level: 'Principiante', district: 'Miraflores' }),
    ]);

    const en = buildAiSuggestions(signals, false, undefined, 'en');
    expect(en.placeholders[0]).toBe('Tell me what you have in mind…');
    expect(en.quickPrompts.join(' ')).toContain('Learn Salsa from scratch');

    const pt = buildAiSuggestions(signals, false, undefined, 'pt');
    expect(pt.placeholders[0]).toBe('Me conta o que você tem em mente…');
    expect(pt.quickPrompts.join(' ')).toContain('Aprender Salsa do zero');
  });

  it('fetchDailySuggestionsFromDb degrada con seguridad cuando falta la columna locale en BD', async () => {
    const maybeSingleMock = vi.fn()
      .mockResolvedValueOnce({
        data: null,
        error: { code: '42703', message: 'column daily_search_suggestions.locale does not exist' },
      })
      .mockResolvedValueOnce({
        data: {
          quick_prompts: ['🕺 Salsa fallback ES'],
          placeholders: ['Placeholder ES'],
        },
        error: null,
      });

    const queryObj = {
      eq: vi.fn(),
      maybeSingle: maybeSingleMock,
    };
    queryObj.eq.mockReturnValue(queryObj);

    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(queryObj),
      }),
    } as unknown as SupabaseClient;

    // Para 'es', reintenta sin filtro de locale y retorna la fila legacy
    const esRes = await fetchDailySuggestionsFromDb(mockClient, '2026-10-12', 'Lima', 10, 'es');
    expect(esRes?.quickPrompts).toEqual(['🕺 Salsa fallback ES']);

    // Para 'en', cuando falta la columna locale, retorna null sin romper ni servir filas en español
    maybeSingleMock.mockResolvedValueOnce({
      data: null,
      error: { code: '42703', message: 'column daily_search_suggestions.locale does not exist' },
    });
    const enRes = await fetchDailySuggestionsFromDb(mockClient, '2026-10-12', 'Lima', 10, 'en');
    expect(enRes).toBeNull();
  });
});

describe('Home sin bloquear el SSR esperando al LLM (KYN-6)', () => {
  const homeClasses = [
    cls({ id: 'h1', style: 'Salsa', level: 'Principiante', district: 'Miraflores', timeSlots: [] }),
    cls({ id: 'h2', style: 'Bachata', level: 'Intermedio', district: 'Lince', timeSlots: [] }),
  ];
  const options = { city: 'Lima', hour: 10, locale: 'es' as const };

  function mockSupabase(
    row: { quick_prompts: string[]; placeholders: string[] } | null,
    saveError: { message: string } | null = null,
  ) {
    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const queryObj = { eq: vi.fn(), maybeSingle };
    queryObj.eq.mockReturnValue(queryObj);
    const from = vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue(queryObj) });
    const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    // El guardado en background usa service_role porque la RPC está restringida.
    const adminRpc = vi.fn().mockResolvedValue({ data: null, error: saveError });
    mockCreateAdminClient.mockReturnValue({ rpc: adminRpc });

    return { client: { from, rpc } as unknown as SupabaseClient, rpc, adminRpc };
  }

  beforeEach(() => {
    mockGenerateDaySuggestions.mockReset();
    mockCreateAdminClient.mockReset();
    resetCatalogRefreshStateForTesting();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetCatalogRefreshStateForTesting();
  });

  it('cache hit: sirve la fila del día sin llamar al LLM ni escribir', async () => {
    const { client, rpc, adminRpc } = mockSupabase({
      quick_prompts: ['🕺 Salsa desde caché'],
      placeholders: ['Placeholder caché'],
    });

    const res = await getHomeCatalogAiSuggestions(homeClasses, client, options);

    expect(res.source).toBe('cache');
    expect(res.suggestions.quickPrompts).toEqual(['🕺 Salsa desde caché']);
    expect(mockGenerateDaySuggestions).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it('cache miss: responde de inmediato con fallback local, sin LLM ni escritura', async () => {
    const { client, rpc, adminRpc } = mockSupabase(null);

    const res = await getHomeCatalogAiSuggestions(homeClasses, client, options);

    expect(res.source).toBe('local');
    expect(res.suggestions.quickPrompts.length).toBeGreaterThan(0);
    expect(res.suggestions.quickPrompts.join(' ')).toContain('Salsa');
    expect(mockGenerateDaySuggestions).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it('fallback local es determinista para el mismo catálogo y contexto', () => {
    const a = buildLocalCatalogAiSuggestions(homeClasses, options);
    const b = buildLocalCatalogAiSuggestions([...homeClasses], options);
    expect(a).toEqual(b);
    expect(a.placeholders[0]).toBe('Cuéntame qué tienes en mente…');
  });

  it('refresh en background genera con IA y persiste la fila del día', async () => {
    mockGenerateDaySuggestions.mockResolvedValue(['🔥 Prompt IA 1', '🔥 Prompt IA 2', '🔥 Prompt IA 3']);
    const { client, adminRpc } = mockSupabase(null);

    await refreshCatalogAiSuggestions(homeClasses, client, options);

    expect(mockGenerateDaySuggestions).toHaveBeenCalledTimes(1);
    expect(adminRpc).toHaveBeenCalledWith(
      'save_daily_search_suggestions',
      expect.objectContaining({ p_city: 'Lima', p_hour: 10, p_quick_prompts: ['🔥 Prompt IA 1', '🔥 Prompt IA 2', '🔥 Prompt IA 3'] }),
    );
  });

  it('deduplica refrescos concurrentes de la misma combinación fecha/ciudad/hora/idioma', async () => {
    mockGenerateDaySuggestions.mockResolvedValue(['🔥 A', '🔥 B', '🔥 C']);
    const { client, adminRpc } = mockSupabase(null);

    const first = refreshCatalogAiSuggestions(homeClasses, client, options);
    const second = refreshCatalogAiSuggestions(homeClasses, client, options);
    expect(second).toBe(first);
    await Promise.all([first, second]);

    expect(mockGenerateDaySuggestions).toHaveBeenCalledTimes(1);
    expect(adminRpc).toHaveBeenCalledTimes(1);
  });

  it('dos misses con persistencia rota llaman al LLM una sola vez (backoff)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-12T15:00:00Z')); // 10:00 en Lima
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockGenerateDaySuggestions.mockResolvedValue(['🔥 A', '🔥 B', '🔥 C']);
    const { client } = mockSupabase(null, { message: 'column daily_search_suggestions.locale does not exist' });

    await refreshCatalogAiSuggestions(homeClasses, client, options);
    await refreshCatalogAiSuggestions(homeClasses, client, options);

    expect(mockGenerateDaySuggestions).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('reintenta el refresco pasado el TTL del backoff', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-12T15:00:00Z')); // 10:00 en Lima
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockGenerateDaySuggestions.mockResolvedValue(['🔥 A', '🔥 B', '🔥 C']);
    const { client } = mockSupabase(null, { message: 'column daily_search_suggestions.locale does not exist' });

    await refreshCatalogAiSuggestions(homeClasses, client, options);
    expect(mockGenerateDaySuggestions).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(REFRESH_FAILURE_BACKOFF_MS + 1000);
    await refreshCatalogAiSuggestions(homeClasses, client, options);

    expect(mockGenerateDaySuggestions).toHaveBeenCalledTimes(2);
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });
});
