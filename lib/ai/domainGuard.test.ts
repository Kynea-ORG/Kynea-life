// lib/ai/domainGuard.test.ts
import { describe, it, expect } from 'vitest';
import { checkQueryDomain, extractStyleTerms } from './domainGuard';

describe('checkQueryDomain', () => {
  it('detecta consultas de programación y tecnología como fuera de dominio', () => {
    const q1 = checkQueryDomain('que es json y como esta estructurado?');
    expect(q1.isDefinitelyOutOfDomain).toBe(true);
    expect(q1.category).toBe('tecnología y programación');

    const q2 = checkQueryDomain('como usar react hooks con typescript');
    expect(q2.isDefinitelyOutOfDomain).toBe(true);

    const q3 = checkQueryDomain('select * from users where id = 1');
    expect(q3.isDefinitelyOutOfDomain).toBe(true);

    const q4 = checkQueryDomain('python machine learning dataframe');
    expect(q4.isDefinitelyOutOfDomain).toBe(true);
  });

  it('detecta materias académicas y ciencias como fuera de dominio', () => {
    const q1 = checkQueryDomain('como resolver ecuaciones de segundo grado');
    expect(q1.isDefinitelyOutOfDomain).toBe(true);
    expect(q1.category).toBe('materias académicas');

    const q2 = checkQueryDomain('tabla periodica de los elementos quimica');
    expect(q2.isDefinitelyOutOfDomain).toBe(true);

    const q3 = checkQueryDomain('calculo integral derivadas paso a paso');
    expect(q3.isDefinitelyOutOfDomain).toBe(true);
  });

  it('detecta recetas de cocina y mecánica como fuera de dominio', () => {
    const q1 = checkQueryDomain('receta de arroz con pollo facil');
    expect(q1.isDefinitelyOutOfDomain).toBe(true);

    const q2 = checkQueryDomain('taller mecanico cambio de aceite para auto');
    expect(q2.isDefinitelyOutOfDomain).toBe(true);
  });

  it('NUNCA marca como fuera de dominio consultas con estilos de baile o intención de danza', () => {
    // Si contiene un estilo de baile, JAMÁS es fuera de dominio
    expect(checkQueryDomain('salsa en miraflores').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('bachata tradicional').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('heels para principiantes').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('k-pop coreografias').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('clases de reggaeton').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('ballet para niños').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('clases de vogue').isDefinitelyOutOfDomain).toBe(false);

    // Pregunta sobre un estilo de baile
    expect(checkQueryDomain('que es heels dance y como se baila?').isDefinitelyOutOfDomain).toBe(false);

    // Consulta con jerga o bienestar
    expect(checkQueryDomain('quiero soltar el estres despues de la chamba').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('aprender a moverme desde cero con mi pareja').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('dos pies izquierdos pero quiero bailar').isDefinitelyOutOfDomain).toBe(false);

    // Estilo con término que podría sonar a tech si se ignora el contexto de baile
    expect(checkQueryDomain('clases de salsa para gente de sistemas').isDefinitelyOutOfDomain).toBe(false);
  });

  it('respeta estilos pasados dinámicamente desde el catálogo (strings y objetos DbDanceStyle)', () => {
    expect(checkQueryDomain('clase de dancehall queen', ['Dancehall']).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('taller de waacking intensivo', ['Waacking']).isDefinitelyOutOfDomain).toBe(false);

    const dbStyles = [
      {
        name: 'Vals Vienés',
        slug: 'vals-vienes',
        translations: { en: 'Viennese Waltz', pt: 'Valsa Vienense' },
      },
      {
        name: 'Pasodoble',
        slug: 'paso-doble',
        translations: { en: 'Paso Doble', pt: 'Paso Doble' },
      },
    ];

    expect(extractStyleTerms(dbStyles)).toEqual(
      expect.arrayContaining(['vals vienes', 'vals-vienes', 'viennese waltz', 'valsa vienense', 'pasodoble', 'paso-doble', 'paso doble']),
    );
    // Reconoce name, slug y traducciones en/pt incluso junto a términos fuera de dominio
    expect(checkQueryDomain('viennese waltz react app', dbStyles).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('valsa vienense programacao', dbStyles).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('vals-vienes sql', dbStyles).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('paso doble python', dbStyles).isDefinitelyOutOfDomain).toBe(false);
    // Sigue rechazando fuera de dominio si no menciona ningún estilo activo
    expect(checkQueryDomain('react app sql python', dbStyles).isDefinitelyOutOfDomain).toBe(true);
  });

  it('usa límites de palabra para evitar falsos positivos en subcadenas (bootstrap/tap, taxes/axe, warehouse/house, intervals/vals)', () => {
    const shortStyles = [
      { name: 'Tap', slug: 'tap', translations: { en: 'Tap', pt: 'Sapateado' } },
      { name: 'Axé', slug: 'axe', translations: { en: 'Axe', pt: 'Axé' } },
      { name: 'House', slug: 'house', translations: { en: 'House', pt: 'House' } },
      { name: 'Vals', slug: 'vals', translations: { en: 'Waltz', pt: 'Valsa' } },
    ];

    expect(checkQueryDomain('bootstrap css frontend tutorial', shortStyles).isDefinitelyOutOfDomain).toBe(true);
    expect(checkQueryDomain('calculate taxes in python', shortStyles).isDefinitelyOutOfDomain).toBe(true);
    expect(checkQueryDomain('data warehouse sql architecture', shortStyles).isDefinitelyOutOfDomain).toBe(true);
    expect(checkQueryDomain('math intervals calculus integral', shortStyles).isDefinitelyOutOfDomain).toBe(true);

    // Pero sí reconoce los estilos cuando aparecen como palabras completas
    expect(checkQueryDomain('clases de tap para principiantes', shortStyles).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('aulas de axé', shortStyles).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('house beginners class', shortStyles).isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('vals peruano', shortStyles).isDefinitelyOutOfDomain).toBe(false);
  });

  it('retorna false para consultas vacías o neutrales', () => {
    expect(checkQueryDomain('').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('   ').isDefinitelyOutOfDomain).toBe(false);
  });

  it('soporta consultas en inglés y portugués (dentro y fuera de dominio)', () => {
    expect(checkQueryDomain('beginner salsa dance classes after work').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('aulas de dança contemporânea para iniciantes').isDefinitelyOutOfDomain).toBe(false);
    expect(checkQueryDomain('aulas de samba e forró').isDefinitelyOutOfDomain).toBe(false);

    expect(checkQueryDomain('how to cook lasagna recipe').isDefinitelyOutOfDomain).toBe(true);
    expect(checkQueryDomain('web development programming tutorial').isDefinitelyOutOfDomain).toBe(true);
    expect(checkQueryDomain('receita de bolo de chocolate').isDefinitelyOutOfDomain).toBe(true);
    expect(checkQueryDomain('como fazer programacao web').isDefinitelyOutOfDomain).toBe(true);
  });
});
