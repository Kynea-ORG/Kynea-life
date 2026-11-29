import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  aggregateActiveClassCounts,
  filterAndRankByActiveClasses,
  sanitizePostgrestIlike,
  buildProfileSearchOrFilter,
  rankProfileMatches,
  searchProfilesByName,
} from './queries';
import * as publicClient from '@/lib/supabase/public';
import type { Teacher } from '@/lib/types';

// Notion task: "Home: ordenar/filtrar profesores destacados (solo con
// clases)" — acceptance criteria explicitly calls out 0 clases, 1+ clases,
// and clases no publicadas/archivadas as the cases to cover. The last one is
// exercised at the query level (getFeaturedProfiles only ever selects
// status='published' rows in the first place), so these pure functions cover
// grouping/ranking on whatever active-class rows the query already resolved.

function teacher(id: string, overrides: Partial<Teacher> = {}): Teacher {
  return {
    id, slug: id, name: id, type: 'profesor', photo: '', photoPosition: '50% 50%', photoZoom: 1,
    bio: '', experience: 0, styles: [], whatsapp: '', showSpots: true, email: '',
    ...overrides,
  };
}

describe('aggregateActiveClassCounts', () => {
  it('returns an empty map for no rows (teacher with 0 clases)', () => {
    expect(aggregateActiveClassCounts([]).size).toBe(0);
  });

  it('counts multiple rows for the same teacher and tracks the latest published_at', () => {
    const map = aggregateActiveClassCounts([
      { teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't1', published_at: '2026-09-01T00:00:00Z' },
      { teacher_id: 't1', published_at: '2026-08-15T00:00:00Z' },
    ]);
    expect(map.get('t1')).toEqual({ count: 3, lastPublishedAt: '2026-09-01T00:00:00Z' });
  });

  it('keeps separate counts per teacher', () => {
    const map = aggregateActiveClassCounts([
      { teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-02T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-03T00:00:00Z' },
    ]);
    expect(map.get('t1')?.count).toBe(1);
    expect(map.get('t2')?.count).toBe(2);
  });

  it('handles a null published_at without crashing or counting it as "latest"', () => {
    const map = aggregateActiveClassCounts([
      { teacher_id: 't1', published_at: null },
      { teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' },
    ]);
    expect(map.get('t1')).toEqual({ count: 2, lastPublishedAt: '2026-08-01T00:00:00Z' });
  });
});

describe('filterAndRankByActiveClasses', () => {
  it('excludes a teacher with 0 clases (not present in the activity map)', () => {
    const teachers = [teacher('t1'), teacher('t2')];
    const activity = aggregateActiveClassCounts([{ teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' }]);
    const result = filterAndRankByActiveClasses(teachers, activity, 10);
    expect(result.map(t => t.id)).toEqual(['t1']);
  });

  it('ranks teachers with more active clases first', () => {
    const teachers = [teacher('t1'), teacher('t2'), teacher('t3')];
    const activity = aggregateActiveClassCounts([
      { teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-02T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-03T00:00:00Z' },
      { teacher_id: 't3', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't3', published_at: '2026-08-02T00:00:00Z' },
    ]);
    const result = filterAndRankByActiveClasses(teachers, activity, 10);
    expect(result.map(t => t.id)).toEqual(['t2', 't3', 't1']);
  });

  it('breaks a tie in class count by most recently published', () => {
    const teachers = [teacher('t1'), teacher('t2')];
    const activity = aggregateActiveClassCounts([
      { teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-09-01T00:00:00Z' },
    ]);
    const result = filterAndRankByActiveClasses(teachers, activity, 10);
    expect(result.map(t => t.id)).toEqual(['t2', 't1']);
  });

  it('respects the limit after ranking, not before', () => {
    const teachers = [teacher('t1'), teacher('t2'), teacher('t3')];
    const activity = aggregateActiveClassCounts([
      { teacher_id: 't1', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't2', published_at: '2026-08-02T00:00:00Z' },
      { teacher_id: 't3', published_at: '2026-08-01T00:00:00Z' },
      { teacher_id: 't3', published_at: '2026-08-02T00:00:00Z' },
      { teacher_id: 't3', published_at: '2026-08-03T00:00:00Z' },
    ]);
    const result = filterAndRankByActiveClasses(teachers, activity, 2);
    expect(result.map(t => t.id)).toEqual(['t3', 't2']);
  });

  it('returns an empty array when no teacher has any active clases', () => {
    const teachers = [teacher('t1'), teacher('t2')];
    const activity = aggregateActiveClassCounts([]);
    expect(filterAndRankByActiveClasses(teachers, activity, 10)).toEqual([]);
  });
});

describe('sanitizePostgrestIlike', () => {
  it('elimina caracteres reservados de PostgREST y colapsa espacios', () => {
    expect(sanitizePostgrestIlike('ari,paitan%(test)"*\'\\')).toBe('ari paitan test');
  });
});

describe('buildProfileSearchOrFilter', () => {
  it('incluye tokens significativos de 3 letras como "ari" en búsquedas de una o varias palabras', () => {
    const single = buildProfileSearchOrFilter('ari');
    expect(single.keywords).toEqual(['ari']);
    expect(single.orFilter).toContain('name.ilike.%ari%');

    const multi = buildProfileSearchOrFilter('ari paitan');
    expect(multi.keywords).toEqual(['ari', 'paitan']);
    expect(multi.orFilter).toContain('name.ilike.%ari paitan%');
    expect(multi.orFilter).toContain('and(name.ilike.%ari%,name.ilike.%paitan%)');
    expect(multi.orFilter).toContain('name.ilike.%ari%');
    expect(multi.orFilter).toContain('name.ilike.%paitan%');
  });

  it('filtra stopwords de rol y conectores antes de armar las condiciones', () => {
    const res = buildProfileSearchOrFilter('profesor ari de baile');
    expect(res.keywords).toEqual(['ari']);
    expect(res.orFilter).toContain('name.ilike.%ari%');
    expect(res.orFilter).not.toContain('name.ilike.%profesor%');
    expect(res.orFilter).not.toContain('name.ilike.%de%');
  });
});

describe('rankProfileMatches', () => {
  it('ordena: exacto > frase completa > más tokens > prefijo de palabra', () => {
    const candidates = [
      teacher('mid', { name: 'Mariana Flores' }),             // contiene "ari" en medio
      teacher('prefix', { name: 'Aridancestudio / Bellydance' }), // prefijo "ari"
      teacher('two-tokens', { name: 'Paitan & Ari Studio' }), // ambos tokens, sin frase continua
      teacher('phrase', { name: 'Estudio Ari Paitan Lima' }), // frase completa contenida
      teacher('exact', { name: 'Ari Paitan' }),               // exacto normalizado
    ];

    const ranked = rankProfileMatches(candidates, 'ari paitan');
    expect(ranked.map(t => t.id)).toEqual(['exact', 'phrase', 'two-tokens', 'prefix', 'mid']);
  });
});

describe('searchProfilesByName', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('consulta con .limit(24), rankea y recorta al top 6 por rol incluyendo "Aridancestudio / Bellydance" para "ari paitan"', async () => {
    const profRows = [
      { id: 'p1', slug: 'mariana-1', name: 'Mariana 1', role: 'profesor' },
      { id: 'p2', slug: 'mariana-2', name: 'Mariana 2', role: 'profesor' },
      { id: 'p3', slug: 'mariana-3', name: 'Mariana 3', role: 'profesor' },
      { id: 'p4', slug: 'mariana-4', name: 'Mariana 4', role: 'profesor' },
      { id: 'p5', slug: 'mariana-5', name: 'Mariana 5', role: 'profesor' },
      { id: 'p6', slug: 'mariana-6', name: 'Mariana 6', role: 'profesor' },
      { id: 'p7', slug: 'aridancestudio', name: 'Aridancestudio / Bellydance', role: 'profesor' },
    ];

    const limitSpy = vi.fn().mockImplementation(() => Promise.resolve({ data: profRows }));
    const orSpy = vi.fn().mockReturnValue({ limit: limitSpy });

    const makeChain = (rows: typeof profRows) => {
      const chainLimit = vi.fn().mockResolvedValue({ data: rows });
      const chainOr = vi.fn().mockReturnValue({ limit: chainLimit });
      return {
        eq: vi.fn().mockImplementation((_col: string, val: string) => {
          if (val === 'profesor') {
            return { or: orSpy };
          }
          return { not: vi.fn().mockReturnValue({ or: chainOr }) };
        }),
      };
    };

    const chain = makeChain([]);
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
      from: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue(chain) }),
    } as unknown as ReturnType<typeof publicClient.getPublicClient>);

    const result = await searchProfilesByName('ari paitan');

    expect(orSpy).toHaveBeenCalledWith(expect.stringContaining('name.ilike.%ari%'));
    expect(limitSpy).toHaveBeenCalledWith(24);
    expect(result).toHaveLength(6);
    expect(result[0].name).toBe('Aridancestudio / Bellydance');
  });
});
