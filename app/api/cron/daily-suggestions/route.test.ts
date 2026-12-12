import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';
import * as catalogSignals from '@/lib/search/catalogSignals';
import * as classesQueries from '@/lib/classes/queries';
import * as supabasePublic from '@/lib/supabase/public';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('GET /api/cron/daily-suggestions', () => {
  const originalEnv = process.env;
  const CRON_SECRET = 'secret123';

  const authorizedRequest = (path = '') =>
    new NextRequest(`http://localhost:3000/api/cron/daily-suggestions${path}`, {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv, CRON_SECRET };
    vi.spyOn(supabasePublic, 'getPublicClient').mockReturnValue({} as unknown as SupabaseClient);
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it('rechaza con 401 si CRON_SECRET está configurado y el token no coincide', async () => {
    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions', {
      headers: { authorization: 'Bearer wrong_token' },
    });

    const res = await GET(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toBe('No autorizado');
  });

  it('rechaza con 401 si CRON_SECRET no está definido (fail-closed) y no ejecuta nada', async () => {
    delete process.env.CRON_SECRET;
    const fetchSpy = vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb');
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions');

    const req = new NextRequest('http://localhost:3000/api/cron/daily-suggestions', {
      headers: { authorization: 'Bearer whatever' },
    });

    const res = await GET(req);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'No autorizado' });
    expect(supabasePublic.getPublicClient).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it('rechaza con 400 una city fuera de la allowlist sin llamar a Gemini ni Supabase', async () => {
    const fetchSpy = vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb');
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions');

    const res = await GET(authorizedRequest('?city=CiudadInventada'));

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.errors).toEqual([{ field: 'city', message: expect.any(String) }]);
    expect(supabasePublic.getPublicClient).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it('rechaza con 400 un force que no sea booleano explícito y no ejecuta nada', async () => {
    const fetchSpy = vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb');
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions');

    const res = await GET(authorizedRequest('?force=maybe'));

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.errors).toEqual([{ field: 'force', message: expect.any(String) }]);
    expect(supabasePublic.getPublicClient).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(generateSpy).not.toHaveBeenCalled();
  });

  it('acepta city válida sin distinguir mayúsculas y el bucket Online', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockResolvedValue({
      quickPrompts: ['💻 Clases online'],
      placeholders: ['Buscar...'],
    });

    const res = await GET(authorizedRequest('?city=ONLINE&locale=en'));

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.city).toBe('Online');
    expect(generateSpy).toHaveBeenCalledWith(
      [],
      expect.anything(),
      expect.objectContaining({ force: false, city: 'Online', locale: 'en' }),
    );
  });

  it('permite ejecución si el token coincide con CRON_SECRET', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue({
      quickPrompts: ['🕺 Salsa'],
      placeholders: ['Buscar...'],
    });

    const res = await GET(authorizedRequest());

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

    const res = await GET(authorizedRequest());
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

    const res = await GET(authorizedRequest('?force=true'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe('generated_and_saved');
    expect(json.locale).toBe('es');
    expect(json.locales).toEqual(['es', 'en', 'pt']);
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true, city: 'Lima', locale: 'es' }));
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true, city: 'Lima', locale: 'en' }));
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true, city: 'Lima', locale: 'pt' }));
  });

  it('acepta ?force=1 como booleano explícito', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue({
      quickPrompts: ['Previo'],
      placeholders: ['Previo'],
    });
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockResolvedValue({
      quickPrompts: ['Regenerado'],
      placeholders: ['Regenerado'],
    });

    const res = await GET(authorizedRequest('?force=1&locale=es'));
    expect(res.status).toBe(200);
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: true }));
  });

  it('soporta ?locale=en y degrada locales inválidos a es', async () => {
    vi.spyOn(catalogSignals, 'fetchDailySuggestionsFromDb').mockResolvedValue(null);
    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([]);
    const generateSpy = vi.spyOn(catalogSignals, 'generateCatalogAiSuggestions').mockResolvedValue({
      quickPrompts: ['💃 Beginner Salsa in Miraflores'],
      placeholders: ['Tell me what you have in mind…'],
    });

    const resEn = await GET(authorizedRequest('?locale=en'));
    const jsonEn = await resEn.json();
    expect(resEn.status).toBe(200);
    expect(jsonEn.locale).toBe('en');
    expect(generateSpy).toHaveBeenCalledWith([], expect.anything(), expect.objectContaining({ force: false, city: 'Lima', locale: 'en' }));

    const resInvalid = await GET(authorizedRequest('?locale=fr'));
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

    const res = await GET(authorizedRequest('?locale=en'));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.status).toBe('save_failed');
    expect(json.error).toBe('rpc failed');
  });
});
