// lib/ai/refinedTitle.test.ts
import { describe, it, expect } from 'vitest';
import { formatRefinedTitle } from './refinedTitle';

describe('formatRefinedTitle', () => {
  it('genera título con estilo y edad (flamenco para adultos tras quitar ciudad)', () => {
    expect(formatRefinedTitle({ style: 'Flamenco', ageGroup: 'Adultos' })).toBe(
      'Clases de Flamenco para adultos'
    );
  });

  it('genera título solo con estilo tras quitar la edad', () => {
    expect(formatRefinedTitle({ style: 'Flamenco' })).toBe('Clases de Flamenco');
  });

  it('genera título con nivel y distrito', () => {
    expect(
      formatRefinedTitle({ style: 'Salsa', level: 'Principiante', district: 'Miraflores' })
    ).toBe('Clases de Salsa para principiantes en Miraflores');
  });

  it('genera título con modalidad online', () => {
    expect(formatRefinedTitle({ style: 'Bachata', modality: 'Online' })).toBe(
      'Clases de Bachata online'
    );
  });

  it('genera título para público infantil sin estilo específico', () => {
    expect(formatRefinedTitle({ ageGroup: 'Niños' })).toBe('Clases de baile para niños');
  });

  it('genera título con horario y fines de semana', () => {
    expect(
      formatRefinedTitle({ style: 'K-Pop', timeOfDay: 'morning', daysOfWeek: [5, 6] })
    ).toBe('Clases de K-Pop en las mañanas los fines de semana');
  });

  it('genera fallback cuando no hay filtros', () => {
    expect(formatRefinedTitle({})).toBe('Clases de baile');
    expect(formatRefinedTitle(null)).toBe('Todas las clases');
  });

  it('ignora strings de edad erróneamente asignados en level', () => {
    expect(
      formatRefinedTitle({ style: 'Flamenco', level: 'Adultos', ageGroup: 'Adultos' })
    ).toBe('Clases de Flamenco para adultos');
  });

  it('genera título con horario de tarde (en la tarde) cuando timeOfDay es afternoon', () => {
    expect(
      formatRefinedTitle({ style: 'Flamenco', ageGroup: 'Adultos', timeOfDay: 'afternoon' })
    ).toBe('Clases de Flamenco para adultos en la tarde');

    expect(
      formatRefinedTitle({ style: 'Flamenco', timeOfDay: 'afternoon' })
    ).toBe('Clases de Flamenco en la tarde');
  });

  it('detecta horario desde tags si no vino en filters', () => {
    expect(
      formatRefinedTitle({ style: 'Flamenco', ageGroup: 'Adultos' }, ['Tarde'])
    ).toBe('Clases de Flamenco para adultos en la tarde');
  });

  it('localiza títulos refinados en inglés y portugués', () => {
    expect(
      formatRefinedTitle(
        { style: 'Salsa', level: 'Principiante', ageGroup: 'Niños', timeOfDay: 'morning', daysOfWeek: [5, 6], district: 'Miraflores' },
        [],
        'en',
      )
    ).toBe('Salsa classes for beginners for kids in the morning on weekends in Miraflores');

    expect(
      formatRefinedTitle(
        { style: 'Salsa', level: 'Principiante', ageGroup: 'Niños', timeOfDay: 'evening', daysOfWeek: [5], district: 'Miraflores' },
        [],
        'pt',
      )
    ).toBe('Aulas de Salsa para iniciantes para crianças à noite aos sábados em Miraflores');

    expect(formatRefinedTitle(null, [], 'en')).toBe('All classes');
    expect(formatRefinedTitle(null, [], 'pt')).toBe('Todas as aulas');
  });

  it('no confunde substrings con "nin" (Morning, Evening, Beginning, Training, Conditioning, femenino) con Niños', () => {
    expect(
      formatRefinedTitle({ style: 'Salsa' }, ['Morning', 'Training', 'Conditioning', 'Estilo femenino'], 'en')
    ).toBe('Salsa classes in the morning');

    expect(
      formatRefinedTitle({ style: 'Bachata' }, ['Evening', 'Beginning'], 'en')
    ).toBe('Bachata classes in the evening');

    expect(
      formatRefinedTitle({ style: 'Ballet', level: 'Training' }, [], 'es')
    ).toBe('Clases de Ballet nivel Training');

    expect(
      formatRefinedTitle({ style: 'Ballet' }, ['Para crianças'], 'pt')
    ).toBe('Aulas de Ballet para crianças');
  });
});

it('muestra el tipo de clase y los requisitos al refinar', () => {
  expect(formatRefinedTitle({ type: 'programa', style: 'Salsa', noRequirements: true }, [], 'es'))
    .toBe('Programa de Salsa sin requisitos');
  expect(formatRefinedTitle({ type: 'clase-suelta', style: 'Ballet' }, [], 'en')).toBe('Ballet Drop-in');
});
