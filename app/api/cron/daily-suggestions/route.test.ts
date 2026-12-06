import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
import * as catalogSignals from '@/lib/search/catalogSignals';
import * as classesQueries from '@/lib/classes/queries';
import * as supabasePublic from '@/lib/supabase/public';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('GET /api/cron/daily-suggestions', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv };
    vi.spyOn(supabasePublic, 'getPublicClient').mockReturnValue({} as unknown as SupabaseClient);
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('rechaza con 401 si CRON_SECRET está configurado y el token no coincide', async () => {
    process.env.CRON_SECRET = 'secret123';
    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions', {
      headers: { authorization: 'Bearer wrong_token' },
    });

    const res = await GET(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe('No autorizado');
  });

  it('permite ejecución si el token coincide con CRON_SECRET', async () => {
    process.env.CRON_SECRET = 'secret123';
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue({
      quickPrompts: ['🕺 Salsa'],
      placeholders: ['Buscar...'],
    });

    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions', {
      headers: { authorization: 'Bearer secret123' },
    });

    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.status).toBe('already_cached');
  });

  it('genera y persiste para es, en y pt cuando no se pasa locale explícito', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue(null);
    const fetchClassesSpy = vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockResolvedValue({
      quickPrompts: ['🔥 Bachata hoy'],
      placeholders: ['Placeholder'],
    });

    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.status).toBe('generated_and_saved');
    expect(json.locales).toEqual(['es', 'en', 'pt']);
    expect(json.suggestions.quickPrompts).toEqual(['🔥 Bachata hoy']);
    expect(fetchClassesSpy).toHaveBeenCalledTimes(1);
    expect(generateSpy).toHaveBeenCalledTimes(3);
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: false, city: 'Lima', locale: 'es' }));
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: false, city: 'Lima', locale: 'en' }));
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: false, city: 'Lima', locale: 'pt' }));
  });

  it('fuerza regeneración en los 3 idiomas si se envía ?force=true sin locale', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue({
      quickPrompts: ['Previo'],
      placeholders: ['Previo'],
    });
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockResolvedValue({
      quickPrompts: ['Regenerado'],
      placeholders: ['Regenerado'],
    });

    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions?force=true');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('generated_and_saved');
    expect(json.locale).toBe('es');
    expect(json.locales).toEqual(['es', 'en', 'pt']);
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true, city: 'Lima', locale: 'es' }));
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true, city: 'Lima', locale: 'en' }));
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true, city: 'Lima', locale: 'pt' }));
  });

  it('soporta ?locale=en y degrada locales inválidos a es', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockResolvedValue({
      quickPrompts: ['💃 Beginner Salsa in Miraflores'],
      placeholders: ['Tell me what you have in mind…'],
    });

    const reqEn = new NextRequest('http://localhost:3000/api/cron/daily-suggestions?locale=en');
    const resEn = await GET(reqEn);
    const jsonEn = await resEn.json();
    expect(resEn.status).toBe(200);
    expect(jsonEn.locale).toBe('en');
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: false, city: 'Lima', locale: 'en' }));

    const reqInvalid = new NextRequest('http://localhost:3000/api/cron/daily-suggestions?locale=fr');
    const resInvalid = await GET(reqInvalid);
    const jsonInvalid = await resInvalid.json();
    expect(jsonInvalid.locale).toBe('es');
  });

  it('devuelve 500 y status save_failed si falla la persistencia en save_daily_search_suggestions', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockImplementation(async (_classes, _sb, opts) => {
      opts?.onSaveError?.('rpc failed');
      return { quickPrompts: ['🕺 Salsa'], placeholders: ['Buscar...'] };
    });

    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions?locale=en');
    const res = await GET(req);
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.status).toBe('save_failed');
    expect(json.error).toBe('rpc failed');
  });
});
