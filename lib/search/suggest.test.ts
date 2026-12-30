import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canSuggestRemotely, fetchRemoteSuggestions, matchStylesLocally, normalizeQuery, parseSuggestRpcResponse,
} from './suggest';

const { rpc, abortSignal } = vi.hoisted(() => {
  const abortSignal = vi.fn();
  return { abortSignal, rpc: vi.fn(() => ({ abortSignal })) };
});
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc }) }));
const empty = { classes: [], profiles: [] };
const response = { data: empty, error: null };
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('predictor', () => {
  it('normaliza antes de validar y cuenta Unicode por puntos de código', () => {
    expect(normalizeQuery(' \u0000JoSé\t PÉREZ\u007f  ')).toBe('jose perez');
    expect(canSuggestRemotely('💃')).toBe(false);
    expect(canSuggestRemotely('💃'.repeat(120))).toBe(true);
    expect(canSuggestRemotely('💃'.repeat(121))).toBe(false);
    expect(canSuggestRemotely('a'.repeat(513))).toBe(false);
  });

  it('ordena exacto, prefijo, palabra y contenido con slug y traducción slim', () => {
    const styles = [
      { id: 4, name: 'Freestyle', slug: 'freestyle' },
      { id: 3, name: 'Urbano', slug: 'street-style' },
      { id: 2, name: 'Estilo', slug: 'estilo', translations: { en: 'Style class' } },
      { id: 1, name: 'Style', slug: 'style' },
    ];
    expect(matchStylesLocally(' stýle ', styles).map(x => x.id)).toEqual([1, 2, 3, 4]);
    expect(matchStylesLocally('u', styles, 1)).toEqual([styles[1]]);
    expect(matchStylesLocally(' ', styles)).toEqual([]);
  });

  it('descarta filas rotas, limpia traducciones y conserva organizador externo y archivados', () => {
    const cls = { id: 'x', title: 'Baile', slug: 'baile', type: 'evento', teacher_id: null, style_slug: 'pop', main_style: null };
    const style = { name: 'Pop', slug: 'pop', translations: { en: ' Pop ', pt: 1, es: ' ' } };
    const profile = { id: 'p', slug: 'profe', name: 'Profe', role: 'profesor', photo_url: null };
    const result = parseSuggestRpcResponse({
      classes: [null, { ...cls, type: 'bad' }, { ...cls, slug: '//host' }, cls, { ...cls, id: 'y', main_style: style }],
      profiles: [profile, { ...profile, role: 'alumno' }, { ...profile, slug: ' ' }, {}],
    });
    expect(result.classes).toHaveLength(2);
    expect(result.classes[0]).toMatchObject({ teacherId: null, styleSlug: 'pop', mainStyle: null });
    expect(result.classes[1].mainStyle?.translations).toEqual({ en: 'Pop' });
    expect(result.profiles).toEqual([{ id: 'p', slug: 'profe', name: 'Profe', role: 'profesor', photo: null }]);
    expect(() => parseSuggestRpcResponse(null)).toThrow();
  });

  it('omite entradas inválidas y señales ya abortadas', async () => {
    await expect(fetchRemoteSuggestions('💃')).resolves.toEqual(empty);
    await expect(fetchRemoteSuggestions('a'.repeat(121))).resolves.toEqual(empty);
    await expect(fetchRemoteSuggestions('hola', AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('comparte el vuelo normalizado y mantiene al consumidor sin señal', async () => {
    const responseGate = Promise.withResolvers<typeof response>();
    abortSignal.mockReturnValueOnce(responseGate.promise);
    const subscriber = new AbortController();
    const first = fetchRemoteSuggestions(' JOSÉ  PÉREZ ', subscriber.signal);
    const second = fetchRemoteSuggestions('jose perez');
    subscriber.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('suggest_home_search', { p_query: 'jose perez' });
    expect(abortSignal.mock.calls[0][0].aborted).toBe(false);
    responseGate.resolve(response);
    await expect(second).resolves.toEqual(empty);
  });

  it('retira la petición antes del abort maestro y no borra un vuelo nuevo en finally', async () => {
    const next = Promise.withResolvers<typeof response>();
    abortSignal.mockReturnValueOnce(new Promise(() => {})).mockReturnValueOnce(next.promise);
    const subscriber = new AbortController();
    const first = fetchRemoteSuggestions('salsa', subscriber.signal);
    subscriber.abort();
    const second = fetchRemoteSuggestions('salsa');
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(abortSignal.mock.calls[0][0].aborted).toBe(true);
    const third = fetchRemoteSuggestions('salsa');
    next.resolve(response);
    await Promise.all([second, third]);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('rechaza en 4 s incluso con transporte bloqueado y reintenta tras errores', async () => {
    vi.useFakeTimers();
    abortSignal.mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce({ error: new Error('rpc') })
      .mockResolvedValueOnce({ data: {} }).mockResolvedValue(response);
    const timedOut = expect(fetchRemoteSuggestions('baile')).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(4000);
    await timedOut;
    expect(abortSignal.mock.calls[0][0].aborted).toBe(true);
    await expect(fetchRemoteSuggestions('baile')).rejects.toThrow('rpc');
    await expect(fetchRemoteSuggestions('baile')).rejects.toThrow('Invalid');
    await fetchRemoteSuggestions('baile');
    await fetchRemoteSuggestions('baile');
    expect(rpc).toHaveBeenCalledTimes(5);
  });
});
