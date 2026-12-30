// lib/ai/searchService.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as geminiModule from './gemini';
import * as classesQueries from '@/lib/classes/queries';
import * as publicClient from '@/lib/supabase/public';
import * as ratelimitModule from '@/lib/ratelimit';
import * as authUser from '@/lib/auth/getUser';
import { HYBRID_MATCH_THRESHOLD, searchClassesWithAi } from './searchService';
import type { DanceClass } from '@/lib/types';

describe('searchClassesWithAi', () => {
  const mockAdultClass: DanceClass = {
    id: 'cls-adult',
    title: 'Clases de Salsa Adultos',
    slug: 'clases-de-salsa',
    style: 'Salsa',
    styleSlug: 'salsa',
    level: 'Principiante',
    shortDescription: 'Salsa para adultos',
    fullDescription: 'Clase nocturna',
    forWhom: 'Para mayores de edad',
    ageGroup: 'Mayor +18 años',
    startDate: '2026-09-01',
    recurrence: 'mensual',
    priceType: 'Mensual',
    price: 110,
    currency: 'PEN',
    modality: 'Presencial',
    city: 'Lima',
    district: 'San Juan de Miraflores',
    coverImage: '',
    coverImagePosition: '50% 50%',
    coverImageZoom: 1,
    type: 'taller',
    status: 'published',
    createdAt: '2026-09-01T00:00:00Z',
    metrics: { views: 0, contacts: 0, saved: 0 },
    timeSlots: [
      { days: ['Martes', 'Viernes'], startTime: '20:00', endTime: '21:00' },
    ],
    teacher: {
      id: 't-1',
      slug: 'tumbao',
      name: 'Tumbao',
      type: 'academia',
      photo: '',
      photoPosition: '50% 50%',
      photoZoom: 1,
      bio: '',
      experience: 5,
      styles: ['Salsa'],
      whatsapp: '999999999',
      showSpots: true,
      email: 'tumbao@test.com',
    },
  };

  const mockWeekendClass: DanceClass = {
    ...mockAdultClass,
    id: 'cls-weekend',
    title: 'Salsa Fin de Semana',
    timeSlots: [
      { days: ['Sábado'], startTime: '10:00', endTime: '11:30' },
    ],
  };

  const mockAfternoonClass: DanceClass = {
    ...mockAdultClass,
    id: 'cls-afternoon',
    title: 'Flamenco en la Tarde',
    timeSlots: [
      { days: ['Sábado'], startTime: '15:00', endTime: '16:30' },
    ],
  };

  const mockMorningClass: DanceClass = {
    ...mockAdultClass,
    id: 'cls-morning',
    title: 'Flamenco en la Mañana',
    timeSlots: [
      { days: ['Jueves'], startTime: '07:00', endTime: '09:00' },
    ],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('degrada a búsqueda estándar sin IA cuando se agota el límite por sesión (defensa en profundidad)', async () => {
    vi.spyOn(authUser, 'getUser').mockResolvedValue({ id: 'user-1' } as unknown as Awaited<ReturnType<typeof authUser.getUser>>);
    const checkSpy = vi.spyOn(ratelimitModule, 'checkRateLimit').mockResolvedValue({
      success: false,
      limit: 20,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const parseSpy = vi.spyOn(geminiModule, 'parseSearchQuery');
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([mockAdultClass]);

    const result = await searchClassesWithAi('salsa', { clientIp: '203.0.113.9' });

    expect(checkSpy).toHaveBeenCalledWith(ratelimitModule.searchAiSessionRateLimiter, 'user:user-1');
    expect(parseSpy).not.toHaveBeenCalled();
    expect(result.interpretation).toBeNull();
    expect(result.classes).toHaveLength(1);
  });

  it('usa la IP como identificador del límite interno en visitantes anónimos', async () => {
    vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
    const checkSpy = vi.spyOn(ratelimitModule, 'checkRateLimit').mockResolvedValue({
      success: true,
      limit: 20,
      remaining: 19,
      reset: Date.now() + 60_000,
    });
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue(null);
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({} as unknown as ReturnType<typeof publicClient.getPublicClient>);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([mockAdultClass]);

    await searchClassesWithAi('salsa', { clientIp: '203.0.113.20' });

    expect(checkSpy).toHaveBeenCalledWith(ratelimitModule.searchAiSessionRateLimiter, 'ip:203.0.113.20');
  });

  it('descarta clases que coinciden en 0 tags cuando la búsqueda solicitó tags específicos', async () => {
    // Simular que Gemini interpretó la query con tags específicos
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
      filters: { style: 'Salsa', district: 'Lince', ageGroup: 'Niños' },
      semanticQuery: 'salsa niños fin de semana',
      aiSummary: 'Buscando salsa para niños el finde',
      matchBadges: ['Para niños', 'Fin de semana', 'Económico'],
      isDirectProfileSearch: false,
    });

    vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

    // Simular Supabase RPC que devolvió la clase de adultos en Nivel 3 relajado
    const mockSupabase = {
      rpc: vi.fn().mockResolvedValue({ data: [{ id: 'cls-adult' }], error: null }),
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: [] }),
        in: vi.fn().mockResolvedValue({ data: [] }),
        ilike: vi.fn().mockResolvedValue({ data: [] }),
        or: vi.fn().mockResolvedValue({ data: [] }),
      }),
    };
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof publicClient.getPublicClient>
    );

    // Simular hidratación de clases
    vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass]);

    const result = await searchClassesWithAi('Salsita en Lince pa chibolos este finde baratito');

    // Como cls-adult no coincide en NINGUNA tag (ni niños, ni finde, ni económico), debe descartarse
    expect(result.classes).toHaveLength(0);
    expect(result.matchBadges).toHaveLength(0);
    expect(result.aiSummary).toContain('No encontramos clases de Salsa');
  });

  it('conserva clases que coinciden en al menos 1 tag y mantiene solo tags activas en el banner', async () => {
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
      filters: { style: 'Salsa', district: 'Lince' },
      semanticQuery: 'salsa fin de semana',
      aiSummary: 'Buscando salsa en fin de semana',
      matchBadges: ['Fin de semana', 'Económico'],
      isDirectProfileSearch: false,
    });

    vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

    const mockSupabase = {
      rpc: vi.fn().mockResolvedValue({ data: [{ id: 'cls-weekend' }], error: null }),
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: [] }),
        in: vi.fn().mockResolvedValue({ data: [] }),
        ilike: vi.fn().mockResolvedValue({ data: [] }),
        or: vi.fn().mockResolvedValue({ data: [] }),
      }),
    };
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof publicClient.getPublicClient>
    );

    vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockWeekendClass]);

    const result = await searchClassesWithAi('Salsa este finde');

    // cls-weekend coincide en Fin de semana (1 tag), aunque no es económica (S/ 110)
    expect(result.classes).toHaveLength(1);
    expect(result.classes[0].id).toBe('cls-weekend');
    // Solo 'Fin de semana' está activa; 'Económico' se descarta del banner
    expect(result.matchBadges).toEqual(['Fin de semana']);
    expect(result.matchBadges).not.toContain('Económico');
  });

  it('filtra clases matutinas (07:00 AM) cuando la consulta pide después del trabajo y solo conserva las nocturnas', async () => {
    const morningFlamenco: DanceClass = {
      ...mockAdultClass,
      id: 'cls-flamenco-morning',
      title: 'Flamenco Iniciación',
      timeSlots: [{ days: ['Jueves'], startTime: '07:00', endTime: '09:00' }],
      fullDescription: 'Espacio para soltar el estrés',
    };

    const eveningFlamenco: DanceClass = {
      ...mockAdultClass,
      id: 'cls-flamenco-evening',
      title: 'Flamenco Noche',
      timeSlots: [{ days: ['Jueves'], startTime: '19:00', endTime: '21:00' }],
      fullDescription: 'Espacio para soltar el estrés después de la oficina',
    };

    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
      filters: { timeOfDay: 'evening', level: 'Principiante' },
      semanticQuery: 'desestresante soltar el cuerpo relajacion despues del trabajo',
      aiSummary: 'Clases desestresantes después del trabajo',
      matchBadges: ['Post-trabajo', 'Desestresante', 'Para principiantes'],
      isDirectProfileSearch: false,
    });

    vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

    const mockSupabase = {
      rpc: vi.fn().mockResolvedValue({
        data: [{ id: 'cls-flamenco-morning' }, { id: 'cls-flamenco-evening' }],
        error: null,
      }),
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: [] }),
        in: vi.fn().mockResolvedValue({ data: [] }),
        ilike: vi.fn().mockResolvedValue({ data: [] }),
        or: vi.fn().mockResolvedValue({ data: [] }),
      }),
    };

    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof publicClient.getPublicClient>
    );

    vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([morningFlamenco, eveningFlamenco]);

    const result = await searchClassesWithAi('Clases para desestresarme después del trabajo y soltar el cuerpo');

    // La clase de las 07:00 am se descarta rotundamente
    expect(result.classes.some(c => c.id === 'cls-flamenco-morning')).toBe(false);
    // La clase de las 19:00 pm se conserva
    expect(result.classes.some(c => c.id === 'cls-flamenco-evening')).toBe(true);
    // Badges en banner
    expect(result.matchBadges).toContain('Post-trabajo');
  });

  describe('refinamiento (filtros editados por el usuario)', () => {
    function mockRpc(ids: string[]) {
      const rpc = vi.fn().mockResolvedValue({ data: ids.map(id => ({ id })), error: null });
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue(
        { rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>
      );
      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);
      return rpc;
    }

    it('no llama a Gemini y usa exactamente los filtros recibidos', async () => {
      const parseSpy = vi.spyOn(geminiModule, 'parseSearchQuery');
      const rpc = mockRpc(['cls-weekend']);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockWeekendClass]);

      const result = await searchClassesWithAi('Salsa en Lince los sábados', {
        refinement: { filters: { style: 'Salsa' }, tags: [] },
      });

      expect(parseSpy).not.toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledWith('match_classes_hybrid', expect.objectContaining({
        filter_style: 'Salsa',
        filter_district: null,
        filter_days: null,
      }));
      expect(result.classes).toHaveLength(1);
      expect(result.interpretation?.filters).toEqual({ style: 'Salsa' });
    });

    it('no reaplica heurísticas del texto original si el usuario quitó el filtro (niños)', async () => {
      mockRpc(['cls-adult']);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass]);

      const result = await searchClassesWithAi('Salsa para niños', {
        refinement: { filters: { style: 'Salsa' }, tags: [] },
      });

      expect(result.classes.map(c => c.id)).toEqual(['cls-adult']);
    });

    it('con tags aplica coincidencia mínima y devuelve los tags activos', async () => {
      mockRpc(['cls-adult', 'cls-weekend']);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass, mockWeekendClass]);

      const result = await searchClassesWithAi('Salsa', {
        refinement: { filters: { style: 'Salsa' }, tags: ['Fin de semana'] },
      });

      expect(result.classes.map(c => c.id)).toEqual(['cls-weekend']);
      expect(result.matchBadges).toEqual(['Fin de semana']);
    });

    it('filtra clases por horario de tarde (12:00 - 17:59) y descarta clases de mañana o noche', async () => {
      mockRpc(['cls-morning', 'cls-afternoon']);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockMorningClass, mockAfternoonClass]);

      const result = await searchClassesWithAi('Flamenco por la tarde', {
        refinement: { filters: { style: 'Flamenco', timeOfDay: 'afternoon' }, tags: [] },
      });

      expect(result.classes.map(c => c.id)).toEqual(['cls-afternoon']);
    });
  });

  describe('contexto del catálogo para la IA', () => {
    const classes = [
      { ...mockAdultClass, id: 'a', style: 'Salsa', district: 'Lince', level: 'Principiante' },
      { ...mockAdultClass, id: 'b', style: 'Heels', district: 'Miraflores', level: 'Avanzado' },
    ] as DanceClass[];

    beforeEach(() => {
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue(
        {} as unknown as ReturnType<typeof publicClient.getPublicClient>
      );
    });

    it('le pasa a Gemini los estilos, distritos y niveles de las clases publicadas', async () => {
      vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue(classes);
      const parseSpy = vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue(null);

      await searchClassesWithAi('heels en miraflores');

      const opts = parseSpy.mock.calls[0][1];
      expect(opts?.danceStyles).toEqual(['Heels', 'Salsa']);
      expect(opts?.districts).toEqual(['Lince', 'Miraflores']);
      expect(opts?.levels).toEqual(['Avanzado', 'Principiante']);
    });

    it('si no se pudo leer el catálogo, igual interpreta con la lista de distritos de respaldo', async () => {
      vi.spyOn(classesQueries, 'fetchPublishedClasses')
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValue([]);
      const parseSpy = vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue(null);

      await searchClassesWithAi('salsa en lince');

      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(parseSpy.mock.calls[0][1]?.districts).toContain('Miraflores');
    });
  });

  describe('consultas fuera de dominio', () => {
    it('retorna 0 clases, matchBadges vacío y mensaje claro sin consultar base de datos para consultas ajenas', async () => {
      const rpcSpy = vi.fn();
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc: rpcSpy } as unknown as ReturnType<typeof publicClient.getPublicClient>);

      const result = await searchClassesWithAi('que es json y como esta estructurado?');

      expect(rpcSpy).not.toHaveBeenCalled();
      expect(result.classes).toHaveLength(0);
      expect(result.matchBadges).toHaveLength(0);
      expect(result.interpretation?.isOutOfDomain).toBe(true);
      expect(result.interpretation?.filters).toEqual({});
      expect(result.aiSummary).toContain('dedicada a la danza y el baile');
    });

    it('rescata falso positivo isOutOfDomain: true de la IA cuando el índice léxico real devuelve clases ("polo manga larga")', async () => {
      const floorworkClass: DanceClass = {
        ...mockAdultClass,
        id: '65baa2ba-0000-0000-0000-000000000001',
        title: 'Contemporáneo & Floorwork — Sábados',
        style: 'Contemporáneo',
        clothing: 'Polo manga larga y pantalón cómodo',
      };
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: true,
        filters: {},
        semanticQuery: '',
        aiSummary: 'Kynea es una plataforma dedicada a la danza y el baile.',
        matchBadges: [],
        isDirectProfileSearch: false,
        profileTarget: null,
      });
      const fetchSpy = vi.spyOn(classesQueries, 'fetchPublishedClasses').mockImplementation(async (filters) => {
        if (filters?.query === 'polo manga larga') return [floorworkClass];
        return [];
      });

      const result = await searchClassesWithAi('polo manga larga', { city: 'Lima' });

      expect(fetchSpy).toHaveBeenCalledWith({ query: 'polo manga larga', city: 'Lima' });
      expect(result.classes).toEqual([floorworkClass]);
      expect(result.aiSummary).toBeNull();
      expect(result.matchBadges).toEqual([]);
      expect(result.interpretation).toMatchObject({
        isOutOfDomain: false,
        filters: {},
        matchBadges: [],
      });
    });

    it('mantiene isOutOfDomain: true y classes: [] para consulta off-topic real sin coincidencias léxicas', async () => {
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: true,
        filters: {},
        semanticQuery: '',
        aiSummary: 'Kynea es una plataforma dedicada a la danza y el baile.',
        matchBadges: [],
        isDirectProfileSearch: false,
        profileTarget: null,
      });
      const fetchSpy = vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);

      const result = await searchClassesWithAi('cuanto pesa un elefante africano');

      expect(fetchSpy).toHaveBeenCalledWith({ query: 'cuanto pesa un elefante africano', city: undefined });
      expect(result.classes).toEqual([]);
      expect(result.matchBadges).toEqual([]);
      expect(result.interpretation?.isOutOfDomain).toBe(true);
      expect(result.interpretation?.filters).toEqual({});
      expect(result.aiSummary).toContain('dedicada a la danza y el baile');
    });
  });

  describe('alcance geográfico y relajación de ubicación', () => {
    it('no relaja la ciudad a Lima ni sugiere clases distantes cuando se busca en otro país o ciudad sin clases', async () => {
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: { style: 'Flamenco', city: 'Chile' },
        semanticQuery: 'flamenco en chile',
        aiSummary: 'Buscas clases de Flamenco en Chile.',
        matchBadges: ['Flamenco'],
        isDirectProfileSearch: false,
      });

      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

      const rpcSpy = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
        rpc: rpcSpy,
      } as unknown as ReturnType<typeof publicClient.getPublicClient>);

      const result = await searchClassesWithAi('quiero aprender flamenco en chile');

      // Debe consultar manteniendo filter_city: 'Chile'
      expect(rpcSpy).toHaveBeenCalledWith(
        'match_classes_hybrid',
        expect.objectContaining({
          filter_style: 'Flamenco',
          filter_city: 'Chile',
        })
      );
      // NUNCA debe haber llamado a match_classes_hybrid con filter_city: null para traer clases de Lima
      expect(rpcSpy).not.toHaveBeenCalledWith(
        'match_classes_hybrid',
        expect.objectContaining({
          filter_city: null,
        })
      );
      // Devuelve 0 clases y resumen respetuoso informando que no hay clases en Chile
      expect(result.classes).toHaveLength(0);
      expect(result.aiSummary).toContain('Chile');
      expect(result.interpretation?.filters).toEqual({ style: 'Flamenco', city: 'Chile' });
    });

    it('relaja el distrito dentro de la MISMA ciudad cuando no hay clases en el distrito solicitado', async () => {
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: { style: 'Salsa', district: 'Barranco', city: 'Lima' },
        semanticQuery: 'salsa en barranco',
        aiSummary: 'Buscando salsa en Barranco',
        matchBadges: [],
        isDirectProfileSearch: false,
      });

      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

      const rpcSpy = vi.fn()
        .mockResolvedValueOnce({ data: [], error: null }) // Nivel 1 (estricto)
        .mockResolvedValueOnce({ data: [], error: null }) // Nivel 2 (precio/días)
        .mockResolvedValueOnce({ data: [{ id: 'cls-miraflores' }], error: null }); // Nivel 3 (relajando distrito)

      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
        rpc: rpcSpy,
      } as unknown as ReturnType<typeof publicClient.getPublicClient>);

      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([{
        ...mockAdultClass,
        id: 'cls-miraflores',
        district: 'Miraflores',
        city: 'Lima',
      }]);

      const result = await searchClassesWithAi('salsa en barranco');

      expect(result.classes).toHaveLength(1);
      expect(rpcSpy).toHaveBeenLastCalledWith(
        'match_classes_hybrid',
        expect.objectContaining({
          filter_style: 'Salsa',
          filter_district: null,
          filter_city: 'Lima',
        })
      );
      expect(result.aiSummary).toContain('opciones cercanas');
    });
  });

  describe('búsqueda de nombres propios de profesores/academias', () => {
    it('no marca "ari paitan" como fuera de dominio cuando el LLM lo interpreta como búsqueda de perfil', async () => {
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: {},
        semanticQuery: 'clases de baile ari paitan',
        aiSummary: 'Buscando clases y perfiles relacionados con Ari Paitan.',
        matchBadges: [],
        isDirectProfileSearch: true,
        profileTarget: { name: 'Ari Paitan', role: 'profesor' },
      });

      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

      const rpcSpy = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
        rpc: rpcSpy,
      } as unknown as ReturnType<typeof publicClient.getPublicClient>);

      const result = await searchClassesWithAi('ari paitan');

      expect(rpcSpy).not.toHaveBeenCalled();
      expect(result.classes).toHaveLength(0);
      expect(result.interpretation?.isOutOfDomain).toBe(false);
      expect(result.interpretation?.isDirectProfileSearch).toBe(true);
      expect(result.aiSummary).not.toContain('plataforma dedicada a la danza');
    });

    it('no ejecuta la cascada relajada (Nivel 2/3) cuando no hay filters.style ni filters.district', async () => {
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: { maxPrice: 50 },
        semanticQuery: 'ari paitan',
        aiSummary: 'Buscando opciones.',
        matchBadges: [],
        isDirectProfileSearch: false,
      });

      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

      const rpcSpy = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
        rpc: rpcSpy,
      } as unknown as ReturnType<typeof publicClient.getPublicClient>);

      const result = await searchClassesWithAi('ari paitan');

      expect(rpcSpy).toHaveBeenCalledTimes(1);
      expect(result.classes).toHaveLength(0);
      expect(result.aiSummary).not.toContain('opciones de baile');
    });
  });

  it('mantiene el tipo y la búsqueda léxica durante las tres consultas sin vector', async () => {
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
      filters: { district: 'Barranco' }, semanticQuery: 'rodilleras', aiSummary: '',
      matchBadges: ['Rodilleras'], isDirectProfileSearch: false,
    });
    vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([{ ...mockAdultClass, type: 'evento' }]);
    const rpc = vi.fn().mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ id: 'cls-adult' }] });
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
    const result = await searchClassesWithAi('evento con rodilleras');
    expect(rpc).toHaveBeenCalledTimes(3);
    for (const [, params] of rpc.mock.calls) {
      expect(params).toMatchObject({ filter_type: 'evento', p_query: 'rodilleras', query_embedding: null });
    }
    expect(result.classes).toHaveLength(1);
    expect(result.matchBadges).toEqual([]);
  });

  it('no exige el día en el documento ni limita clases genéricas a taller', async () => {
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
      filters: { type: 'taller', daysOfWeek: [5] }, semanticQuery: 'salsa', aiSummary: '',
      matchBadges: ['Taller', 'Rodilleras'], isDirectProfileSearch: false,
    });
    vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([{ ...mockWeekendClass, type: 'evento' }]);
    const rpc = vi.fn().mockResolvedValue({ data: [{ id: 'cls-weekend' }] });
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
    const result = await searchClassesWithAi('clases de salsa los sábados');
    expect(rpc).toHaveBeenCalledWith('match_classes_hybrid',
      expect.objectContaining({ filter_days: [5], p_query: 'salsa', filter_type: null }));
    expect(result.classes).toHaveLength(1);
  });

  it('ante timeout del proveedor devuelve coincidencias léxicas dentro del presupuesto balanceado', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(geminiModule, 'parseSearchQuery').mockImplementation(() => new Promise(() => {}));
      const lexical = vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([mockAdultClass]);
      const result = searchClassesWithAi('taller con rodilleras');
      await vi.advanceTimersByTimeAsync(4000);
      expect((await result).classes).toEqual([mockAdultClass]);
      expect(lexical).toHaveBeenLastCalledWith(expect.objectContaining({ query: 'taller con rodilleras' }));
    } finally {
      vi.useRealTimers();
    }
  });

  it('trata timeout de isSearchRateLimited como fail-open (false) y permite consultar la IA', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(ratelimitModule, 'checkRateLimit').mockImplementation(() => new Promise(() => {}));
      vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
      const parseSpy = vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: { style: 'Salsa' },
        semanticQuery: 'salsa',
        aiSummary: 'Clases de Salsa.',
        matchBadges: [],
        isDirectProfileSearch: false,
      });
      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
        rpc: vi.fn().mockResolvedValue({ data: [{ id: 'cls-adult' }], error: null }),
      } as unknown as ReturnType<typeof publicClient.getPublicClient>);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass]);

      const promise = searchClassesWithAi('salsa', { clientIp: '203.0.113.42' });
      await vi.advanceTimersByTimeAsync(800);
      const result = await promise;

      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(result.classes).toEqual([mockAdultClass]);
      expect(result.interpretation?.filters).toEqual({ style: 'Salsa' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('fallback() dispone de presupuesto mínimo independiente y devuelve clases aunque el presupuesto previo del LLM haya expirado', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(geminiModule, 'parseSearchQuery').mockImplementation(() => new Promise(() => {}));
      vi.spyOn(classesQueries, 'fetchPublishedClasses').mockImplementation((filters) => {
        if (!filters) return Promise.resolve([]);
        return new Promise(resolve => {
          setTimeout(() => resolve([mockAdultClass]), 1800);
        });
      });

      const promise = searchClassesWithAi('polo manga larga');
      // Avanza suficiente tiempo para agotar preload + parseBudget y luego completar la consulta de 1800ms en fallback()
      await vi.advanceTimersByTimeAsync(6000);
      const result = await promise;

      expect(result.classes).toEqual([mockAdultClass]);
      expect(result.interpretation).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('limpia términos ya filtrados (precio, horario, nivel, stopwords) en p_query cuando no hay vector y relaja Nivel 2/3', async () => {
    vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass]);

    // 1. Consulta con precio "s/ 50", "barato" y horario "después de la oficina" -> no fuerza taller ni palabras de precio/horario
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValueOnce({
      filters: { style: 'Salsa', district: 'Barranco', maxPrice: 50, timeOfDay: 'evening' },
      semanticQuery: 'salsa noche economica',
      aiSummary: 'Salsa nocturna económica',
      matchBadges: ['Después de la oficina'],
      isDirectProfileSearch: false,
    });
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ id: 'cls-adult' }] });
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
    await searchClassesWithAi('salsa barato menos de s/ 50 después de la oficina en Barranco');
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(rpc.mock.calls[0][1]).toMatchObject({ filter_type: null, p_query: 'salsa barranco', filter_max_price: 50 });
    expect(rpc.mock.calls[1][1]).toMatchObject({ filter_type: null, p_query: null, filter_max_price: null, filter_district: 'Barranco' });
    expect(rpc.mock.calls[2][1]).toMatchObject({ filter_type: null, p_query: null, filter_district: null });

    // 2. Consulta compuesta sólo de stopwords con filtro estructurado -> p_query null
    vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValueOnce({
      filters: { level: 'Principiante' },
      semanticQuery: 'principiante desde cero',
      aiSummary: 'Clases para principiantes',
      matchBadges: [],
      isDirectProfileSearch: false,
    });
    const rpcStop = vi.fn().mockResolvedValue({ data: [{ id: 'cls-adult' }] });
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc: rpcStop } as unknown as ReturnType<typeof publicClient.getPublicClient>);
    await searchClassesWithAi('quiero aprender a bailar');
    expect(rpcStop).toHaveBeenCalledWith('match_classes_hybrid', expect.objectContaining({ p_query: null, filter_level: 'Principiante' }));
  });

  it('refinamientos omiten rate limit de IA y fallback() conserva daysOfWeek, ageGroup, timeOfDay y maxPrice 0', async () => {
    const rateSpy = vi.spyOn(ratelimitModule, 'checkRateLimit');
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'timeout' } });
    vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
    const kidsFreeMorning: DanceClass = {
      ...mockMorningClass,
      id: 'cls-kids-free',
      price: 0,
      ageGroup: 'Niños',
    };
    const adultPaidMorning: DanceClass = {
      ...mockMorningClass,
      id: 'cls-adult-paid',
      price: 50,
      ageGroup: 'Adultos',
    };
    const kidsFreeEvening: DanceClass = {
      ...mockAdultClass,
      id: 'cls-kids-evening',
      price: 0,
      ageGroup: 'Niños',
    };
    const fetchSpy = vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([
      kidsFreeMorning,
      adultPaidMorning,
      kidsFreeEvening,
    ]);

    const res = await searchClassesWithAi('salsa', {
      clientIp: '203.0.113.5',
      refinement: {
        filters: { style: 'Salsa', daysOfWeek: [3], ageGroup: 'Niños', timeOfDay: 'morning', maxPrice: 0 },
        tags: [],
      },
    });

    expect(rateSpy).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledWith(expect.objectContaining({ styles: ['Salsa'], days: ['Jueves'] }));
    expect(res.classes.map(c => c.id)).toEqual(['cls-kids-free']);
  });

  describe('regresión amanhã / mañana (tomorrow vs morning)', () => {
    const setupMorningTest = (returnedClasses: DanceClass[], timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'night') => {
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        filters: { style: 'Salsa', ...(timeOfDay ? { timeOfDay } : {}) },
        semanticQuery: 'salsa',
        aiSummary: 'Clases de salsa.',
        matchBadges: [],
        isDirectProfileSearch: false,
      });
      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({
        rpc: vi.fn().mockResolvedValue({ data: returnedClasses.map(c => ({ id: c.id })), error: null }),
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnThis(),
          order: vi.fn().mockResolvedValue({ data: [] }),
        }),
      } as unknown as ReturnType<typeof publicClient.getPublicClient>);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue(returnedClasses);
    };

    it('no descarta clases de tarde/noche cuando el usuario busca "amanhã" (PT)', async () => {
      setupMorningTest([mockMorningClass, mockAfternoonClass, mockAdultClass]);
      const result = await searchClassesWithAi('Dançar salsa em Miraflores amanhã', { locale: 'pt' });
      expect(result.classes.map(c => c.id)).toEqual(['cls-morning', 'cls-afternoon', 'cls-adult']);
    });

    it('no descarta clases de tarde/noche cuando el usuario busca "mañana" (tomorrow en ES)', async () => {
      setupMorningTest([mockMorningClass, mockAfternoonClass, mockAdultClass]);
      const result = await searchClassesWithAi('Bailar salsa en Miraflores mañana', { locale: 'es' });
      expect(result.classes.map(c => c.id)).toEqual(['cls-morning', 'cls-afternoon', 'cls-adult']);
    });

    it('sí filtra horario matutino con frases explícitas (es/en/pt)', async () => {
      for (const [query, locale] of [
        ['Salsa por la mañana', 'es'],
        ['Salsa en la mañana', 'es'],
        ['Salsa amanhã de manhã', 'pt'],
        ['Salsa pela manhã', 'pt'],
        ['Salsa in the morning', 'en'],
      ] as const) {
        setupMorningTest([mockMorningClass, mockAfternoonClass, mockAdultClass]);
        const result = await searchClassesWithAi(query, { locale });
        expect(result.classes.map(c => c.id)).toEqual(['cls-morning']);
      }
    });
  });

  describe('presupuestos en frío, omisión de embedding y abort en RPC', () => {
    it('omite generateEmbedding cuando el presupuesto restante es demasiado corto y va directo a búsqueda léxica', async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
        // parseSearchQuery tarda 3900 ms y preload 350 ms; hacemos que el reloj avance para que embedBudget < 500 ms
        vi.spyOn(classesQueries, 'fetchPublishedClasses').mockImplementation(() => new Promise(() => {}));
        vi.spyOn(geminiModule, 'parseSearchQuery').mockImplementation(async () => {
          await new Promise(resolve => setTimeout(resolve, 3800));
          // Simular tiempo adicional consumido antes de embedding avanzando fecha
          vi.setSystemTime(Date.now() + 2500);
          return {
            filters: {},
            semanticQuery: 'zapatillas para bailar',
            aiSummary: 'Clases donde puedes usar zapatillas',
            matchBadges: [],
            isDirectProfileSearch: false,
          };
        });
        const embedSpy = vi.spyOn(geminiModule, 'generateEmbedding');
        const rpc = vi.fn().mockResolvedValue({ data: [{ id: 'cls-adult' }], error: null });
        vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
        vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass]);

        const promise = searchClassesWithAi('zapatillas', { loadDanceStyles: async () => [] });
        await vi.advanceTimersByTimeAsync(5000);
        const result = await promise;

        expect(embedSpy).not.toHaveBeenCalled();
        expect(rpc).toHaveBeenCalledWith('match_classes_hybrid', expect.objectContaining({
          p_query: 'zapatillas',
          query_embedding: null,
        }));
        expect(result.classes).toEqual([mockAdultClass]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('propaga AbortSignal a match_classes_hybrid cuando vence el presupuesto y cae a fallback()', async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
        vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
          filters: {},
          semanticQuery: 'castañuelas flamenco',
          aiSummary: 'Clases con castañuelas',
          matchBadges: [],
          isDirectProfileSearch: false,
        });
        vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(null);

        let rpcSignal: AbortSignal | undefined;
        const rpc = vi.fn().mockReturnValue({
          abortSignal: (signal: AbortSignal) => {
            rpcSignal = signal;
            return new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
            });
          },
        });
        vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
        vi.spyOn(classesQueries, 'fetchPublishedClasses').mockImplementation(async filters =>
          filters?.query ? [mockAdultClass] : [],
        );

        const promise = searchClassesWithAi('castañuelas', { loadDanceStyles: async () => [] });
        await vi.advanceTimersByTimeAsync(3000);
        const result = await promise;

        expect(rpcSignal?.aborted).toBe(true);
        expect(result.classes).toEqual([mockAdultClass]);
        expect(result.interpretation).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('umbral de similitud híbrido (match_threshold) y estado vacío limpio', () => {
    it('envía HYBRID_MATCH_THRESHOLD a match_classes_hybrid y embebe la consulta del usuario en lugar del texto expandido', async () => {
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: {},
        semanticQuery: 'Toalla como elemento útil para llevar a una clase de danza o baile.',
        aiSummary: 'Buscando clases relacionadas con toalla.',
        matchBadges: [],
        isDirectProfileSearch: false,
      });
      const fakeVector = Array(768).fill(0.01);
      const embedSpy = vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(fakeVector);
      const rpc = vi.fn().mockResolvedValue({ data: [{ id: 'cls-adult' }], error: null });
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
      vi.spyOn(classesQueries, 'fetchClassesByIds').mockResolvedValue([mockAdultClass]);

      const result = await searchClassesWithAi('toalla', { loadDanceStyles: async () => [], loadCatalog: async () => [] });

      expect(embedSpy).toHaveBeenCalledWith('toalla', 'query');
      expect(rpc).toHaveBeenCalledWith('match_classes_hybrid', expect.objectContaining({
        p_query: 'toalla',
        query_embedding: fakeVector,
        match_threshold: HYBRID_MATCH_THRESHOLD,
      }));
      expect(result.classes).toEqual([mockAdultClass]);
    });

    it('cuando match_classes_hybrid responde OK con [] devuelve classes: [] sin activar fallback() ni rellenar el catálogo', async () => {
      vi.spyOn(authUser, 'getUser').mockResolvedValue(null);
      vi.spyOn(geminiModule, 'parseSearchQuery').mockResolvedValue({
        isOutOfDomain: false,
        filters: {},
        semanticQuery: 'Baile y danza sobre patines',
        aiSummary: 'Buscando clases con patines.',
        matchBadges: [],
        isDirectProfileSearch: false,
      });
      const fakeVector = Array(768).fill(0.01);
      vi.spyOn(geminiModule, 'generateEmbedding').mockResolvedValue(fakeVector);
      const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.spyOn(publicClient, 'getPublicClient').mockReturnValue({ rpc } as unknown as ReturnType<typeof publicClient.getPublicClient>);
      const fetchSpy = vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([mockAdultClass]);

      const result = await searchClassesWithAi('patines', { loadDanceStyles: async () => [], loadCatalog: async () => [] });

      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('match_classes_hybrid', expect.objectContaining({
        match_threshold: HYBRID_MATCH_THRESHOLD,
      }));
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.classes).toEqual([]);
      expect(result.matchBadges).toEqual([]);
      expect(result.interpretation).not.toBeNull();
      expect(result.aiSummary).toBeTruthy();
    });
  });
});
