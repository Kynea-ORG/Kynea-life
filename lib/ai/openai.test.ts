// lib/ai/openai.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  generateEmbedding,
  batchGenerateEmbeddings,
  parseSearchQuery,
  generateDynamicDaySuggestions,
  clearOpenAiCache,
} from './openai';

describe('OpenAI Client (Agnostic / GPT-6 Luna & text-embedding-3-small)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    clearOpenAiCache();
    process.env = { ...originalEnv };
    delete process.env.AI_API_KEY;
    delete process.env.AI_PROVIDER;
  });

  afterEach(() => {
    process.env = originalEnv;
    clearOpenAiCache();
    vi.restoreAllMocks();
  });

  describe('generateEmbedding', () => {
    it('retorna null si no hay API key configurada', async () => {
      delete process.env.AI_API_KEY;
      delete process.env.AI_PROVIDER;

      const result = await generateEmbedding('salsa cubana');
      expect(result).toBeNull();
    });

    it('retorna null si el texto está vacío', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      const result = await generateEmbedding('   ');
      expect(result).toBeNull();
    });

    it('llama a /embeddings con dimensions: 768 y extrae el vector', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      const mockVector = new Array(768).fill(0.0123);

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ embedding: mockVector, index: 0 }],
        }),
      } as Response);

      const result = await generateEmbedding('bachata sensual');
      expect(result).toEqual(mockVector);
      expect(result?.length).toBe(768);

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.openai.com/v1/embeddings',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer sk-mock-key',
          }),
          body: expect.stringContaining('"dimensions":768'),
        })
      );
    });

    it('retorna null silenciosamente si la API responde con error HTTP', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized',
      } as Response);

      const result = await generateEmbedding('salsa caleña');
      expect(result).toBeNull();
    });
  });

  describe('batchGenerateEmbeddings', () => {
    it('genera embeddings en lote para múltiples textos', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      const vectorA = new Array(768).fill(0.1);
      const vectorB = new Array(768).fill(0.2);

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            { embedding: vectorA, index: 0 },
            { embedding: vectorB, index: 1 },
          ],
        }),
      } as Response);

      const results = await batchGenerateEmbeddings(['salsa', 'bachata']);
      expect(results).toHaveLength(2);
      expect(results[0]).toEqual(vectorA);
      expect(results[1]).toEqual(vectorB);
    });
  });

  describe('parseSearchQuery', () => {
    it('retorna null si no hay API key', async () => {
      delete process.env.AI_API_KEY;

      const result = await parseSearchQuery('salsa en miraflores');
      expect(result).toBeNull();
    });

    it('aplica Domain Guard de inmediato en 0ms para consultas fuera de dominio', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      const fetchSpy = vi.spyOn(globalThis, 'fetch');

      const result = await parseSearchQuery('que es un loop for en python');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result?.isOutOfDomain).toBe(true);
      expect(result?.semanticQuery).toBe('');
    });

    it('interpreta la consulta con Structured Outputs y cascada de modelos', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      process.env.AI_SEARCH_MODEL = 'gpt-6-luna';

      const mockPayload = {
        isOutOfDomain: false,
        filters: {
          style: 'Salsa',
          district: 'Miraflores',
          city: 'Lima',
          maxPrice: 50,
          daysOfWeek: [5],
          modality: 'Presencial',
          level: 'Principiante',
          ageGroup: null,
          timeOfDay: 'evening',
        },
        semanticQuery: 'salsa principiantes miraflores noche viernes',
        aiSummary: 'Clases presenciales de salsa para principiantes en Miraflores los viernes en la noche',
        matchBadges: ['Principiante', 'Noche', 'Miraflores'],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify(mockPayload) } }],
        }),
      } as Response);

      const result = await parseSearchQuery('salsa principiantes en miraflores viernes noche max 50 soles');
      expect(result).toEqual(mockPayload);

      expect(fetchSpy).toHaveBeenCalledWith(
        'https://api.openai.com/v1/chat/completions',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"strict":true'),
        })
      );
      const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      expect(sentBody.model).toBe('gpt-6-luna');
      expect(sentBody).not.toHaveProperty('temperature');
    });

    it('omite temperature en gpt-6-luna / gpt-5 / o3 y reintenta sin temperature ante HTTP 400 unsupported_value en otros modelos', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      process.env.AI_SEARCH_MODEL = 'custom-chat-model';

      const mockPayload = {
        isOutOfDomain: false,
        filters: { style: 'Contemporáneo' },
        semanticQuery: 'polo manga larga contemporaneo',
        aiSummary: 'Clases de contemporáneo',
        matchBadges: [],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: false,
          status: 400,
          text: async () => JSON.stringify({
            error: {
              message: "Unsupported value: 'temperature' does not support 0.1 with this model. Only the default (1) value is supported.",
              type: 'invalid_request_error',
              param: 'temperature',
              code: 'unsupported_value',
            },
          }),
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify(mockPayload) } }],
          }),
        } as Response);

      const result = await parseSearchQuery('polo manga larga');
      expect(result?.filters.style).toBe('Contemporáneo');
      expect(fetchSpy).toHaveBeenCalledTimes(2);

      const firstBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      const retryBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
      expect(firstBody.model).toBe('custom-chat-model');
      expect(firstBody.temperature).toBe(0.1);
      expect(retryBody.model).toBe('custom-chat-model');
      expect(retryBody).not.toHaveProperty('temperature');
    });

    it('hace fallback a gpt-4o-mini si gpt-6-luna retorna 404', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      process.env.AI_SEARCH_MODEL = 'gpt-6-luna';

      const mockPayload = {
        isOutOfDomain: false,
        filters: { style: 'Bachata' },
        semanticQuery: 'bachata',
        aiSummary: 'Buscando bachata',
        matchBadges: [],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          text: async () => 'Model not found',
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            choices: [{ message: { content: JSON.stringify(mockPayload) } }],
          }),
        } as Response);

      const result = await parseSearchQuery('bachata');
      expect(result?.semanticQuery).toBe('bachata');
    });

    it('crea AbortSignal independiente por intento para que gpt-4o-mini corra si gpt-6-luna aborta por timeout', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';
      process.env.AI_SEARCH_MODEL = 'gpt-6-luna';

      const mockPayload = {
        isOutOfDomain: false,
        filters: { style: 'Flamenco' },
        semanticQuery: 'castañuelas flamenco',
        aiSummary: 'Clases de flamenco con castañuelas',
        matchBadges: [],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      const signals: AbortSignal[] = [];
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
        .mockImplementationOnce(async (_url, init) => {
          if (init?.signal) signals.push(init.signal);
          throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        })
        .mockImplementationOnce(async (_url, init) => {
          if (init?.signal) signals.push(init.signal);
          return {
            ok: true,
            json: async () => ({
              choices: [{ message: { content: JSON.stringify(mockPayload) } }],
            }),
          } as Response;
        });

      const result = await parseSearchQuery('castañuelas');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(signals).toHaveLength(2);
      expect(signals[0]).not.toBe(signals[1]);
      expect(signals[1].aborted).toBe(false);
      expect(result?.filters.style).toBe('Flamenco');
    });

    it('sanea el campo level si el modelo confunde grupo etario con nivel', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';

      const mockPayload = {
        isOutOfDomain: false,
        filters: {
          style: 'Flamenco',
          city: 'Chiclayo',
          level: 'Adultos',
          ageGroup: null,
          timeOfDay: 'afternoon',
        },
        semanticQuery: 'flamenco chiclayo tarde adultos',
        aiSummary: 'Clases de flamenco en Chiclayo por la tarde para adultos',
        matchBadges: ['Adultos'],
        isDirectProfileSearch: false,
        profileTarget: null,
      };

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify(mockPayload) } }],
        }),
      } as Response);

      const result = await parseSearchQuery('quiero aprender flamenco en chiclayo por la tarde para adultos');
      expect(result?.filters.level).toBeNull();
      expect(result?.filters.ageGroup).toBe('Adultos');
    });

    it('sanitiza respuesta isOutOfDomain con summary localizado (alineado con gemini)', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  isOutOfDomain: true,
                  filters: { style: 'Salsa', district: 'Miraflores' },
                  semanticQuery: 'pizza',
                  aiSummary: 'wrong',
                  matchBadges: ['Foo'],
                  isDirectProfileSearch: true,
                  profileTarget: { name: 'X', role: 'profesor' },
                }),
              },
            },
          ],
        }),
      } as Response);

      const result = await parseSearchQuery('best pizza nearby', { locale: 'en' });
      expect(result?.isOutOfDomain).toBe(true);
      expect(result?.filters).toEqual({});
      expect(result?.semanticQuery).toBe('');
      expect(result?.matchBadges).toEqual([]);
      expect(result?.isDirectProfileSearch).toBe(false);
      expect(result?.profileTarget).toBeNull();
      expect(result?.aiSummary).toContain('Kynea is a platform dedicated to dance');
    });
  });

  describe('generateDynamicDaySuggestions', () => {
    it('genera sugerencias dinámicas usando schema JSON', async () => {
      process.env.AI_API_KEY = 'sk-mock-key';
      process.env.AI_PROVIDER = 'openai';

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  suggestions: [
                    '💃 Salsa cubana hoy en Miraflores',
                    '🔥 Bachata principiante en Surco',
                    '✨ Desestresarme hoy en la noche',
                  ],
                }),
              },
            },
          ],
        }),
      } as Response);

      const suggestions = await generateDynamicDaySuggestions({
        todayWeekday: 'Viernes',
        styles: ['Salsa', 'Bachata'],
        districts: ['Miraflores', 'Surco'],
        levels: ['Principiante'],
      });

      expect(suggestions).toHaveLength(3);
      expect(suggestions?.[0]).toContain('Salsa');
      const sentBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      expect(sentBody.model).toBe('gpt-6-luna');
      expect(sentBody).not.toHaveProperty('temperature');
    });
  });
});
