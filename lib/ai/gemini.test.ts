// lib/ai/gemini.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  generateEmbedding,
  parseSearchQuery,
  buildSystemPrompt,
  sanitizeSearchQuery,
  clearAiCache,
  MAX_SEARCH_QUERY_LENGTH,
} from './gemini';

describe('Gemini AI Client (Agnostic / AI_API_KEY)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    clearAiCache();
    process.env = { ...originalEnv };
    delete process.env.AI_API_KEY;
    delete process.env.AI_PROVIDER;
  });

  afterEach(() => {
    process.env = originalEnv;
    clearAiCache();
    vi.restoreAllMocks();
  });

  describe('generateEmbedding', () => {
    it('retorna null silenciosamente si no hay AI_API_KEY configurada', async () => {
      delete process.env.AI_API_KEY;
      const result = await generateEmbedding('salsa cubana');
      expect(result).toBeNull();
    });

    it('retorna null si el texto está vacío', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';
      const result = await generateEmbedding('   ');
      expect(result).toBeNull();
    });

    it('extrae el array de valores flotantes de la respuesta de text-embedding-004', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';
      const mockVector = new Array(768).fill(0.05);

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          embedding: { values: mockVector },
        }),
      } as Response);

      const result = await generateEmbedding('salsa cubana');
      expect(result).toEqual(mockVector);
      expect(result?.length).toBe(768);
    });

    it('retorna null y no arroja error si la API responde con error HTTP', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 403,
        text: async () => 'API key invalid',
      } as Response);

      const result = await generateEmbedding('salsa cubana');
      expect(result).toBeNull();
    });
  });

  describe('parseSearchQuery', () => {
    it('retorna null si no hay AI_API_KEY configurada', async () => {
      delete process.env.AI_API_KEY;
      const result = await parseSearchQuery('bachata en miraflores');
      expect(result).toBeNull();
    });

    it('retorna null si la query está vacía', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';
      const result = await parseSearchQuery('   ');
      expect(result).toBeNull();
    });

    it('interpreta correctamente la respuesta JSON estructurada con filtros y badges', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';

      const mockAiPayload = {
        filters: {
          style: 'Salsa',
          district: 'Lince',
          daysOfWeek: [5, 6],
          maxPrice: 40,
          ageGroup: 'kids',
        },
        semanticQuery: 'salsa principiantes iniciacion ninos ritmo basico',
        aiSummary: 'Clases accesibles de salsa para niños en Lince los fines de semana',
        matchBadges: ['Para niños', 'Económico', 'Fin de semana'],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify(mockAiPayload) }],
              },
            },
          ],
        }),
      } as Response);

      const result = await parseSearchQuery('salsita en lince pa chibolos este finde baratito');
      expect(result).not.toBeNull();
      expect(result?.filters.style).toBe('Salsa');
      expect(result?.filters.district).toBe('Lince');
      expect(result?.filters.daysOfWeek).toEqual([5, 6]);
      expect(result?.filters.maxPrice).toBe(40);
      expect(result?.matchBadges).toEqual(['Para niños', 'Económico', 'Fin de semana']);
      expect(result?.aiSummary).toContain('Lince');
    });

    it('maneja fallos de la API degradando a null sin romper la ejecución', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';

      vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal Server Error',
      } as Response);

      const result = await parseSearchQuery('bachata sensual');
      expect(result).toBeNull();
    });

    it('utiliza cache en memoria y no vuelve a llamar a la API para la misma consulta', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';

      const mockAiPayload = {
        filters: { style: 'Salsa' },
        semanticQuery: 'salsa iniciacion',
        aiSummary: 'Clases de salsa',
        matchBadges: ['Para principiantes'],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(mockAiPayload) }] } }],
        }),
      } as Response);

      const first = await parseSearchQuery('salsa para principiantes');
      const second = await parseSearchQuery('  salsa   para principiantes  ');

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(first).toEqual(second);
    });

    it('identifica consultas fuera de dominio sin llamar a la API externa', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      const result = await parseSearchQuery('que es json y como esta estructurado?');

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result).not.toBeNull();
      expect(result?.isOutOfDomain).toBe(true);
      expect(result?.filters).toEqual({});
      expect(result?.matchBadges).toEqual([]);
      expect(result?.semanticQuery).toBe('');
      expect(result?.aiSummary).toContain('dedicada a la danza y el baile');
    });

    it('procesa correctamente cuando Gemini clasifica isOutOfDomain como true', async () => {
      process.env.AI_API_KEY = 'mock-key';
      process.env.AI_PROVIDER = 'gemini';

      const mockAiPayload = {
        isOutOfDomain: true,
        filters: { style: 'Inexistente' },
        semanticQuery: 'algo raro',
        aiSummary: 'No relacionado',
        matchBadges: ['Educativo'],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify(mockAiPayload) }] } }],
        }),
      } as Response);

      const result = await parseSearchQuery('cuanto pesa un elefante africano');
      expect(result).not.toBeNull();
      expect(result?.isOutOfDomain).toBe(true);
      expect(result?.filters).toEqual({});
      expect(result?.matchBadges).toEqual([]);
      expect(result?.semanticQuery).toBe('');
    });
  });

  describe('sanitizeSearchQuery', () => {
    it('trunca consultas a MAX_SEARCH_QUERY_LENGTH (120 caracteres)', () => {
      const longQuery = 'a'.repeat(200);
      const sanitized = sanitizeSearchQuery(longQuery);
      expect(sanitized.length).toBe(MAX_SEARCH_QUERY_LENGTH);
      expect(sanitized.length).toBe(120);
    });

    it('elimina caracteres de control ASCII y colapsa espacios y puntuación excesiva', () => {
      const dirty = '\x00\x1F  quiero salsa????? en miraflores!!!!!   \x7F';
      const clean = sanitizeSearchQuery(dirty);
      expect(clean).toBe('quiero salsa? en miraflores!');
    });

    it('retorna string vacío si la entrada es nula o vacía', () => {
      expect(sanitizeSearchQuery('')).toBe('');
      expect(sanitizeSearchQuery('   ')).toBe('');
    });
  });

  describe('buildSystemPrompt (contexto real del catálogo)', () => {
    it('lista solo los estilos, distritos y niveles recibidos', () => {
      const p = buildSystemPrompt(['Salsa', 'Heels'], ['Miraflores', 'Lince'], ['Principiante', 'Avanzado']);
      expect(p).toContain('Estilos con clases publicadas ahora en Kynea: Salsa, Heels.');
      expect(p).toContain('Distritos con clases publicadas ahora: Miraflores, Lince.');
      expect(p).toContain('Niveles que existen: Principiante, Avanzado.');
      expect(p).not.toContain('Callao');
    });

    it('pide usar nombres exactos y no inventar filtros fuera del catálogo', () => {
      const p = buildSystemPrompt(['Salsa'], ['Lince']);
      expect(p).toMatch(/EXACTAMENTE/);
      expect(p).toMatch(/no (lo )?pongas en filters|NO lo pongas en filters/i);
    });

    it('omite las secciones cuyo listado viene vacío', () => {
      const p = buildSystemPrompt([], undefined, []);
      expect(p).not.toContain('Estilos con clases publicadas');
      expect(p).not.toContain('Distritos con clases publicadas');
      expect(p).not.toContain('Niveles que existen');
    });

    it('indica que nombres propios de personas o academias no son off-topic y activan isDirectProfileSearch', () => {
      const p = buildSystemPrompt(['Salsa'], ['Miraflores']);
      expect(p).toContain('nombre propio de persona, profesor o academia');
      expect(p).toMatch(/isDirectProfileSearch[\s\S]*isOutOfDomain[\s\S]*false/);
    });

    it('incluye ropa de ensayo y elementos a llevar dentro del dominio en regla 1 de isOutOfDomain', () => {
      const p = buildSystemPrompt(['Contemporáneo'], ['Miraflores']);
      expect(p).toContain('ropa de ensayo');
      expect(p).toContain('polo manga larga');
      expect(p).toContain('rodilleras');
      expect(p).toContain('zapatillas');
      expect(p).toContain('tacos');
      expect(p).toContain('medias');
    });

    it('adapta el idioma de respuesta y taxonomía de badges para en y pt manteniendo filtros canónicos', () => {
      const enPrompt = buildSystemPrompt(['Salsa'], ['Miraflores'], ['Principiante'], undefined, 'en');
      expect(enPrompt).toContain('English');
      expect(enPrompt).toContain('locale="en"');
      expect(enPrompt).toContain('"For beginners"');
      expect(enPrompt).toContain('"After work"');

      const ptPrompt = buildSystemPrompt(['Salsa'], ['Miraflores'], ['Principiante'], undefined, 'pt');
      expect(ptPrompt).toContain('Portuguese (pt-BR)');
      expect(ptPrompt).toContain('locale="pt"');
      expect(ptPrompt).toContain('"Para iniciantes"');
      expect(ptPrompt).toContain('"Pós-trabalho"');
    });
  });

  describe('parseSearchQuery (i18n cache & localized summaries)', () => {
    it('particiona la caché por locale para la misma consulta', async () => {
      process.env.AI_API_KEY = 'test-key';
      process.env.AI_PROVIDER = 'gemini';

      const fetchSpy = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    isOutOfDomain: false,
                    filters: { style: 'Salsa', level: 'Principiante' },
                    semanticQuery: 'salsa principiante',
                    aiSummary: 'Clases de Salsa para principiantes.',
                    matchBadges: ['Para principiantes'],
                    isDirectProfileSearch: false,
                    profileTarget: null,
                  }),
                }],
              },
            }],
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    isOutOfDomain: false,
                    filters: { style: 'Salsa', level: 'Principiante' },
                    semanticQuery: 'beginner salsa',
                    aiSummary: 'Beginner Salsa classes.',
                    matchBadges: ['For beginners'],
                    isDirectProfileSearch: false,
                    profileTarget: null,
                  }),
                }],
              },
            }],
          }),
        } as Response);

      const esResult = await parseSearchQuery('salsa', { locale: 'es' });
      const enResult = await parseSearchQuery('salsa', { locale: 'en' });
      const enCached = await parseSearchQuery('salsa', { locale: 'en' });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(esResult?.aiSummary).toBe('Clases de Salsa para principiantes.');
      expect(enResult?.aiSummary).toBe('Beginner Salsa classes.');
      expect(enCached?.aiSummary).toBe('Beginner Salsa classes.');
    });

    it('devuelve mensaje out-of-domain en el idioma activo sin llamar a fetch', async () => {
      process.env.AI_API_KEY = 'test-key';
      process.env.AI_PROVIDER = 'gemini';
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      const enOut = await parseSearchQuery('how to cook pasta recipe', { locale: 'en' });
      const ptOut = await parseSearchQuery('receita de bolo facil', { locale: 'pt' });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(enOut?.isOutOfDomain).toBe(true);
      expect(enOut?.aiSummary).toContain('Kynea is a platform dedicated to dance');
      expect(ptOut?.isOutOfDomain).toBe(true);
      expect(ptOut?.aiSummary).toContain('A Kynea é uma plataforma dedicada à dança');
    });
  });

  describe('buildSystemPrompt', () => {
    it('incluye instrumentos y accesorios de danza para evitar falsos isOutOfDomain', () => {
      const prompt = buildSystemPrompt();
      expect(prompt).toContain('castañuelas');
      expect(prompt).toContain('abanico');
      expect(prompt).toContain('mantón');
      expect(prompt).toContain('bastón');
      expect(prompt).toContain('zapatillas');
    });
  });
});
