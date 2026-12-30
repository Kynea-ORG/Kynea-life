import { describe, it, expect } from 'vitest';
import { classSearchIntent, normalizeText, extractKeywords, searchKeywords, matchesAllKeywords } from './normalize';

describe('normalizeText', () => {
  it('lowercases, strips accents, and trims', () => {
    expect(normalizeText('  Sálsa  ')).toBe('salsa');
    expect(normalizeText('BACHATA')).toBe('bachata');
  });
});

describe('extractKeywords', () => {
  it('drops filler words around a style name', () => {
    expect(extractKeywords('clases de salsa')).toEqual(['salsa']);
    expect(extractKeywords('quiero un profesor de bachata cerca')).toEqual(['bachata']);
  });

  it('preserves a multi-word style phrase in order', () => {
    expect(extractKeywords('quiero clases de hip hop')).toEqual(['hip', 'hop']);
  });

  it('strips role words so a bare name survives', () => {
    expect(extractKeywords('profesor Zeus Villanueva')).toEqual(['zeus', 'villanueva']);
    expect(extractKeywords('academia Sunshine Move')).toEqual(['sunshine', 'move']);
    expect(extractKeywords('academia mi herencia')).toEqual(['herencia']);
    expect(extractKeywords('profe Alisson')).toEqual(['alisson']);
    expect(extractKeywords('estudio Fever')).toEqual(['fever']);
  });

  it('returns an empty array when the whole phrase is filler', () => {
    expect(extractKeywords('quiero clases de baile')).toEqual([]);
  });

  it('deduplicates repeated words, keeping first-seen order', () => {
    expect(extractKeywords('salsa salsa bachata')).toEqual(['salsa', 'bachata']);
  });

  it('leaves an already-bare keyword untouched', () => {
    expect(extractKeywords('salsa')).toEqual(['salsa']);
  });

  it('drops English and Portuguese stopwords while keeping style/location keywords', () => {
    expect(extractKeywords('salsa dance classes for beginners in miraflores')).toEqual([
      'salsa',
      'beginners',
      'miraflores',
    ]);
    expect(extractKeywords('looking for bachata lessons near barranco')).toEqual([
      'bachata',
      'barranco',
    ]);
    expect(extractKeywords('hip hop teacher at academy')).toEqual(['hip', 'hop']);
    expect(extractKeywords('aulas de dança salsa em miraflores')).toEqual(['salsa', 'miraflores']);
    expect(extractKeywords('procuro professor de bachata perto')).toEqual(['bachata']);
  });
});

describe('searchKeywords', () => {
  it('matches extractKeywords when it finds real keywords', () => {
    expect(searchKeywords('clases de salsa')).toEqual(['salsa']);
  });

  it('falls back to the whole normalized phrase when everything is filler', () => {
    expect(searchKeywords('quiero clases de baile')).toEqual(['quiero clases de baile']);
  });

  it('returns an empty array for a blank query', () => {
    expect(searchKeywords('   ')).toEqual([]);
  });
});

describe('matchesAllKeywords', () => {
  it('requires every keyword to appear somewhere in the haystack', () => {
    expect(matchesAllKeywords(['salsa', 'miraflores'], 'Taller de Salsa · Miraflores, Lima')).toBe(true);
  });

  it('rejects a haystack missing even one keyword', () => {
    expect(matchesAllKeywords(['salsa', 'miraflores'], 'Taller de Flamenco · Miraflores, Lima')).toBe(false);
  });

  it('is accent- and case-insensitive', () => {
    expect(matchesAllKeywords(['bailar'], 'Ven a BAILAR con nosotros')).toBe(true);
  });

  it('matches everything when there are no keywords to check', () => {
    expect(matchesAllKeywords([], 'cualquier cosa')).toBe(true);
  });
});

describe('intención específica de clases antes de quitar palabras vacías', () => {
  it.each([
    ['taller de salsa', 'taller'], ['curso de salsa', 'programa'], ['workshop salsa', 'workshop'],
    ['drop-in salsa', 'clase-suelta'], ['aula avulsa de salsa', 'clase-suelta'],
    ['master class salsa', 'masterclass'], ['event salsa', 'evento'], ['programa de salsa', 'programa'],
    ['clases de salsa', undefined],
  ])('%s', (query, type) => {
    expect(classSearchIntent(query)).toEqual({ type, noRequirements: false, lexical: 'salsa' });
  });

  it.each(['sin requisitos', 'no requirements', 'sem requisitos'])('%s queda como filtro', query => {
    expect(classSearchIntent(query)).toMatchObject({ lexical: null, noRequirements: true });
    expect(classSearchIntent('salsa ' + query)).toMatchObject({ lexical: 'salsa', noRequirements: true });
  });

  it('no confunde "oficina" en español con el tipo taller pero sí mantiene "oficina" en portugués', () => {
    expect(classSearchIntent('salsa antes de la oficina').type).toBeUndefined();
    expect(classSearchIntent('bachata después de la oficina').type).toBeUndefined();
    expect(classSearchIntent('clases cerca de mi oficina').type).toBeUndefined();
    expect(classSearchIntent('oficina de salsa')).toEqual({ type: 'taller', noRequirements: false, lexical: 'salsa' });
  });
});
