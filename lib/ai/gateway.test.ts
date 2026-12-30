// lib/ai/gateway.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as gateway from './gateway';
import * as openai from './openai';
import * as gemini from './gemini';

describe('AI Gateway (Provider-Agnostic Router)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it('enruta a OpenAI cuando AI_PROVIDER es openai', async () => {
    process.env.AI_PROVIDER = 'openai';
    process.env.AI_API_KEY = 'sk-mock';

    const openaiSpy = vi.spyOn(openai, 'parseSearchQuery').mockResolvedValueOnce({
      filters: { style: 'Salsa' },
      semanticQuery: 'salsa',
      aiSummary: 'OpenAI search',
      matchBadges: [],
      isDirectProfileSearch: false,
    });
    const geminiSpy = vi.spyOn(gemini, 'parseSearchQuery');

    const result = await gateway.parseSearchQuery('salsa');
    expect(openaiSpy).toHaveBeenCalled();
    expect(geminiSpy).not.toHaveBeenCalled();
    expect(result?.aiSummary).toBe('OpenAI search');
  });

  it('enruta a Gemini cuando AI_PROVIDER es gemini', async () => {
    process.env.AI_PROVIDER = 'gemini';
    process.env.AI_API_KEY = 'gemini-key';

    const openaiSpy = vi.spyOn(openai, 'parseSearchQuery');
    const geminiSpy = vi.spyOn(gemini, 'parseSearchQuery').mockResolvedValueOnce({
      filters: { style: 'Bachata' },
      semanticQuery: 'bachata',
      aiSummary: 'Gemini search',
      matchBadges: [],
      isDirectProfileSearch: false,
    });

    const result = await gateway.parseSearchQuery('bachata');
    expect(geminiSpy).toHaveBeenCalled();
    expect(openaiSpy).not.toHaveBeenCalled();
    expect(result?.aiSummary).toBe('Gemini search');
  });

  it('enruta embeddings a OpenAI cuando AI_PROVIDER es openai', async () => {
    process.env.AI_PROVIDER = 'openai';
    process.env.AI_API_KEY = 'sk-mock';

    const mockVec = new Array(768).fill(0.99);
    vi.spyOn(openai, 'generateEmbedding').mockResolvedValueOnce(mockVec);
    const geminiSpy = vi.spyOn(gemini, 'generateEmbedding');

    const result = await gateway.generateEmbedding('kizomba');
    expect(result).toEqual(mockVec);
    expect(geminiSpy).not.toHaveBeenCalled();
  });

  it('limpia las cachés de ambos proveedores con clearAiCache', () => {
    const openaiClear = vi.spyOn(openai, 'clearOpenAiCache');
    const geminiClear = vi.spyOn(gemini, 'clearAiCache');

    gateway.clearAiCache();
    expect(openaiClear).toHaveBeenCalled();
    expect(geminiClear).toHaveBeenCalled();
  });
});

it.each(['gemini', 'openai'])('separa consulta, documento y modelo en %s', async provider => {
  vi.stubEnv('AI_PROVIDER', provider);
  vi.stubEnv('AI_API_KEY', 'mock');
  const vector = Array(768).fill(0.1);
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ embedding: { values: vector }, data: [{ embedding: vector }] }));
  try {
    gateway.clearAiCache();
    const text = 'a'.repeat(120) + '\nRodilleras';
    await gateway.generateEmbedding(text, 'query');
    await gateway.generateEmbedding(text, 'document');
    await gateway.generateEmbedding(text, 'document');
    await gateway.generateEmbedding('igual', 'document');
    await gateway.generateEmbedding('igual', 'query');
    await gateway.generateEmbedding('  IGUAL  ', 'query');
    vi.stubEnv('AI_EMBEDDING_MODEL', 'otro-modelo');
    await gateway.generateEmbedding('igual', 'query');
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(fetchMock.mock.calls[0][1]?.body).not.toContain('Rodilleras');
    expect(fetchMock.mock.calls[1][1]?.body).toContain('Rodilleras');
    if (provider === 'gemini') expect(fetchMock.mock.calls[1][1]?.body).toContain('RETRIEVAL_DOCUMENT');
    if (provider === 'gemini') {
      vi.stubEnv('AI_EMBEDDING_MODEL', 'gemini-embedding-2-preview');
      await gateway.generateEmbedding('salsa', 'query');
      expect(fetchMock.mock.calls[5][1]?.body).toContain('task: search result | query: salsa');
    }
  } finally {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    gateway.clearAiCache();
  }
});
