// lib/ai/filterParams.test.ts
import { describe, it, expect } from 'vitest';
import {
  parseFilterParams,
  buildRefinementHref,
  buildFilterChips,
  removeChip,
} from './filterParams';
import type { AiSearchFilters } from './types';

describe('parseFilterParams', () => {
  it('no marca refinamiento cuando solo viene q', () => {
    const r = parseFilterParams({ q: 'salsa' });
    expect(r.refined).toBe(false);
    expect(r.filters).toEqual({});
    expect(r.tags).toEqual([]);
  });

  it('marca refinamiento con r=1 aunque no haya filtros', () => {
    expect(parseFilterParams({ q: 'salsa', r: '1' }).refined).toBe(true);
  });

  it('lee filtros válidos', () => {
    const r = parseFilterParams({
      q: 'x', r: '1', style: 'Salsa', district: 'Miraflores', price: '50',
      days: '5,6', modality: 'Online', level: 'Principiante', age: 'Niños', time: 'evening',
      tags: 'Para niños,Fin de semana',
    });
    expect(r.filters).toEqual({
      style: 'Salsa', district: 'Miraflores', maxPrice: 50, daysOfWeek: [5, 6],
      modality: 'Online', level: 'Principiante', ageGroup: 'Niños', timeOfDay: 'evening',
    });
    expect(r.tags).toEqual(['Para niños', 'Fin de semana']);
  });

  it('descarta valores inválidos', () => {
    const r = parseFilterParams({
      q: 'x', r: '1', price: '-3', days: '9,abc,2', modality: 'Hibrido', time: 'madrugada', style: '   ',
    });
    expect(r.filters).toEqual({ daysOfWeek: [2] });
  });

  it('toma el primer valor si el parámetro viene repetido', () => {
    expect(parseFilterParams({ q: 'x', r: '1', style: ['Salsa', 'Bachata'] }).filters.style).toBe('Salsa');
  });
});

describe('buildRefinementHref', () => {
  it('siempre incluye q y r=1, y omite filtros vacíos', () => {
    expect(buildRefinementHref('salsa', undefined, {}, [])).toBe('/resultados?q=salsa&r=1');
  });

  it('conserva city y serializa filtros', () => {
    const filters: AiSearchFilters = { style: 'Salsa', maxPrice: 40, daysOfWeek: [5, 6] };
    const href = buildRefinementHref('salsa sábados', 'Lima', filters, ['Económico']);
    const p = new URL(href, 'http://x').searchParams;
    expect(p.get('q')).toBe('salsa sábados');
    expect(p.get('city')).toBe('Lima');
    expect(p.get('r')).toBe('1');
    expect(p.get('style')).toBe('Salsa');
    expect(p.get('price')).toBe('40');
    expect(p.get('days')).toBe('5,6');
    expect(p.get('tags')).toBe('Económico');
  });

  it('hace round-trip con parseFilterParams', () => {
    const filters: AiSearchFilters = { style: 'Salsa', district: 'Lince', timeOfDay: 'morning', level: 'Intermedio' };
    const p = new URL(buildRefinementHref('q', undefined, filters, ['A', 'B']), 'http://x').searchParams;
    const parsed = parseFilterParams(Object.fromEntries(p.entries()));
    expect(parsed.filters).toEqual(filters);
    expect(parsed.tags).toEqual(['A', 'B']);
  });
});

describe('buildFilterChips', () => {
  it('genera un chip por filtro, uno por tag y uno para el grupo de días', () => {
    const chips = buildFilterChips(
      { style: 'Salsa', district: 'Miraflores', maxPrice: 50, daysOfWeek: [5, 6], timeOfDay: 'evening' },
      ['Para niños'],
    );
    expect(chips.map(c => c.label)).toEqual([
      'Salsa', 'Miraflores', 'Hasta PEN 50', 'Sáb, Dom', 'Noche', 'Para niños',
    ]);
  });

  it('devuelve vacío sin filtros', () => {
    expect(buildFilterChips({}, [])).toEqual([]);
  });

  it('ignora filtros null/undefined/vacíos', () => {
    expect(buildFilterChips({ style: null, district: '', daysOfWeek: [] }, [])).toEqual([]);
  });

  it('no duplica chips cuando filters.ageGroup y tags contienen el mismo valor', () => {
    const chips = buildFilterChips(
      { style: 'Flamenco', city: 'Chiclayo', timeOfDay: 'afternoon', ageGroup: 'Adultos' },
      ['Adultos'],
    );
    expect(chips.map(c => c.label)).toEqual(['Flamenco', 'Chiclayo', 'Tarde', 'Adultos']);
    expect(chips.filter(c => c.label === 'Adultos').length).toBe(1);
    expect(chips.find(c => c.label === 'Adultos')?.kind).toBe('age');
  });

  it('no duplica chips cuando tags contiene variantes semánticamente redundantes', () => {
    const chipsAdults = buildFilterChips({ ageGroup: 'Adultos' }, ['Solo adultos']);
    expect(chipsAdults.map(c => c.label)).toEqual(['Adultos']);

    const chipsKids = buildFilterChips({ ageGroup: 'Niños' }, ['Para niños']);
    expect(chipsKids.map(c => c.label)).toEqual(['Niños']);

    const chipsStyle = buildFilterChips({ style: 'Flamenco' }, ['Flamenco']);
    expect(chipsStyle.map(c => c.label)).toEqual(['Flamenco']);

    const chipsCity = buildFilterChips({ city: 'Chiclayo' }, ['Chiclayo']);
    expect(chipsCity.map(c => c.label)).toEqual(['Chiclayo']);
  });

  it('deduplica tags repetidos ignorando mayúsculas y acentos', () => {
    const chips = buildFilterChips({}, ['Desestresante', 'desestresante', 'DESESTRESANTE']);
    expect(chips.map(c => c.label)).toEqual(['Desestresante']);
  });
});

describe('removeChip', () => {
  const filters: AiSearchFilters = { style: 'Salsa', district: 'Lince', daysOfWeek: [5, 6] };
  const tags = ['Fin de semana', 'Económico'];

  it('quita un filtro simple', () => {
    const chip = buildFilterChips(filters, tags).find(c => c.label === 'Lince')!;
    const next = removeChip(filters, tags, chip);
    expect(next.filters).toEqual({ style: 'Salsa', daysOfWeek: [5, 6] });
    expect(next.tags).toEqual(tags);
  });

  it('quita todos los días con un solo chip', () => {
    const chip = buildFilterChips(filters, tags).find(c => c.kind === 'days')!;
    expect(removeChip(filters, tags, chip).filters).toEqual({ style: 'Salsa', district: 'Lince' });
  });

  it('quita solo el tag elegido', () => {
    const chip = buildFilterChips(filters, tags).find(c => c.label === 'Económico')!;
    const next = removeChip(filters, tags, chip);
    expect(next.tags).toEqual(['Fin de semana']);
    expect(next.filters).toEqual(filters);
  });

  it('no muta los argumentos', () => {
    const chip = buildFilterChips(filters, tags)[0];
    removeChip(filters, tags, chip);
    expect(filters).toEqual({ style: 'Salsa', district: 'Lince', daysOfWeek: [5, 6] });
    expect(tags).toEqual(['Fin de semana', 'Económico']);
  });

  it('al quitar un chip estructurado (ej. Adultos), también limpia tags redundantes de tags', () => {
    const currentFilters: AiSearchFilters = {
      style: 'Flamenco',
      city: 'Chiclayo',
      timeOfDay: 'afternoon',
      ageGroup: 'Adultos',
    };
    const currentTags = ['Adultos', 'Desestresante'];
    const chip = buildFilterChips(currentFilters, currentTags).find(c => c.kind === 'age')!;
    expect(chip).toBeDefined();

    const next = removeChip(currentFilters, currentTags, chip);
    expect(next.filters.ageGroup).toBeUndefined();
    expect(next.filters.style).toBe('Flamenco');
    expect(next.tags).toEqual(['Desestresante']);
  });

  it('descarta age values en level para no crear chips de nivel erróneos', () => {
    const parsed = parseFilterParams({ q: 'x', level: 'Adultos', age: 'Adultos' });
    expect(parsed.filters.level).toBeUndefined();
    expect(parsed.filters.ageGroup).toBe('Adultos');

    const chips = buildFilterChips({ level: 'Adultos', ageGroup: 'Adultos' }, []);
    expect(chips.length).toBe(1);
    expect(chips[0].kind).toBe('age');
    expect(chips[0].label).toBe('Adultos');
  });

  it('localiza chips en inglés y portugués y deduplica tags multilingües', () => {
    const filters = {
      style: 'Salsa',
      maxPrice: 50,
      daysOfWeek: [0, 5],
      timeOfDay: 'morning' as const,
      modality: 'Presencial' as const,
      level: 'Principiante',
      ageGroup: 'Niños',
    };
    const enChips = buildFilterChips(filters, ['For beginners', 'In-person', 'Kids', 'Morning'], 'en');
    expect(enChips.map(c => c.label)).toEqual([
      'Salsa',
      'Up to PEN 50',
      'Mon, Sat',
      'Morning',
      'In-person',
      'Beginner',
      'Kids',
    ]);

    const ptChips = buildFilterChips(filters, ['Iniciante', 'Crianças', 'De manhã'], 'pt');
    expect(ptChips.map(c => c.label)).toEqual([
      'Salsa',
      'Até PEN 50',
      'Seg, Sáb',
      'Manhã',
      'Presencial',
      'Iniciante',
      'Crianças',
    ]);

    const levelChipEn = enChips.find(c => c.kind === 'level')!;
    const afterRemove = removeChip(filters, ['For beginners', 'Stress relief'], levelChipEn);
    expect(afterRemove.tags).toEqual(['Stress relief']);
  });

  it('no confunde substrings con "nin" o "crian" como tags de Niños', () => {
    const falsePositiveTags = ['Morning', 'Evening', 'Beginning', 'Training', 'Conditioning', 'Estilo femenino'];
    const chips = buildFilterChips({ ageGroup: 'Niños' }, falsePositiveTags, 'en');
    expect(chips.map(c => c.label)).toEqual(['Kids', ...falsePositiveTags]);

    const kidsChip = chips.find(c => c.kind === 'age')!;
    const afterRemove = removeChip({ ageGroup: 'Niños' }, [...falsePositiveTags, 'Para niños', 'Crianças'], kidsChip);
    expect(afterRemove.tags).toEqual(falsePositiveTags);

    expect(parseFilterParams({ q: 'x', level: 'Beginning' }).filters.level).toBe('Beginning');
    expect(parseFilterParams({ q: 'x', level: 'Conditioning' }).filters.level).toBe('Conditioning');
    expect(parseFilterParams({ q: 'x', level: 'Crianças' }).filters.level).toBeUndefined();
  });

  it('respeta límites de palabra en DAY_SYNONYM_GROUPS para no eliminar tags no relacionados', () => {
    const unrelatedTags = ['After work', 'Intermediate', 'Marinera', 'Monthly', 'Unisex'];

    // Martes (es: Mar, pt: Ter)
    const tueFilters: AiSearchFilters = { daysOfWeek: [1] };
    const tueChipEs = buildFilterChips(tueFilters, [...unrelatedTags, 'Martes'], 'es').find(c => c.kind === 'days')!;
    expect(removeChip(tueFilters, [...unrelatedTags, 'Martes'], tueChipEs).tags).toEqual(unrelatedTags);

    const tueChipPt = buildFilterChips(tueFilters, [...unrelatedTags, 'Terça-feira'], 'pt').find(c => c.kind === 'days')!;
    expect(removeChip(tueFilters, [...unrelatedTags, 'Terça-feira'], tueChipPt).tags).toEqual(unrelatedTags);

    // Lunes (en: Mon)
    const monFilters: AiSearchFilters = { daysOfWeek: [0] };
    const monChipEn = buildFilterChips(monFilters, [...unrelatedTags, 'Mondays'], 'en').find(c => c.kind === 'days')!;
    expect(removeChip(monFilters, [...unrelatedTags, 'Mondays'], monChipEn).tags).toEqual(unrelatedTags);

    // Viernes (pt: Sex)
    const friFilters: AiSearchFilters = { daysOfWeek: [4] };
    const friChipPt = buildFilterChips(friFilters, [...unrelatedTags, 'Sexta'], 'pt').find(c => c.kind === 'days')!;
    expect(removeChip(friFilters, [...unrelatedTags, 'Sexta'], friChipPt).tags).toEqual(unrelatedTags);
  });
});

it('conserva tipo y requisitos entre chips y URL y permite quitarlos', () => {
  const filters: AiSearchFilters = { type: 'clase-suelta', noRequirements: true };
  const href = buildRefinementHref('drop-in', undefined, filters, []);
  const parsed = parseFilterParams(Object.fromEntries(new URL(href, 'https://test').searchParams));
  expect(parsed.filters).toEqual(filters);
  const chips = buildFilterChips(filters, [], 'pt');
  expect(chips.map(c => c.label)).toEqual(['Aula avulsa', 'Sem requisitos']);
  expect(removeChip(filters, ['Drop-in'], chips[0])).toEqual({ filters: { noRequirements: true }, tags: [] });
  expect(parseFilterParams({ type: 'invalido' }).filters).toEqual({});
});

it.each(['en', 'pt'] as const)('no duplica el chip Workshop cuando filters.type es taller en %s', locale => {
  const filters: AiSearchFilters = { type: 'taller', style: 'Salsa' };
  const chips = buildFilterChips(filters, ['Workshop'], locale);
  expect(chips.filter(c => c.label === 'Workshop')).toHaveLength(1);
  const workshopChip = chips.find(c => c.kind === 'type')!;
  expect(removeChip(filters, ['Workshop'], workshopChip)).toEqual({ filters: { style: 'Salsa' }, tags: [] });
});
