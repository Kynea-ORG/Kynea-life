import { describe, it, expect, vi, beforeEach } from 'vitest';
import sitemap from './sitemap';
import * as classesQueries from '@/lib/classes/queries';
import { classUrl } from '@/lib/classes/helpers';
import * as profilesQueries from '@/lib/profiles/queries';
import * as blogQueries from '@/lib/blog/queries';
import * as catalogQueries from '@/lib/catalog/queries';
import type { DanceClass } from '@/lib/types';
import type { BlogPost } from '@/lib/blog/types';

describe('sitemap()', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('emite alternates (es, en, pt) en rutas estáticas, clases, perfiles y categorías, y solo locales existentes en blog_posts', async () => {
    const mockClass = {
      id: 'cls-1',
      slug: 'salsa-basica-miraflores',
      type: 'taller',
      style: 'Salsa',
      styleSlug: 'salsa',
      secondaryStyles: [{ name: 'Bachata', slug: 'bachata' }],
      publishedAt: '2026-10-01T00:00:00Z',
      createdAt: '2026-10-01T00:00:00Z',
    } as unknown as DanceClass;

    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([mockClass]);
    vi.spyOn(classesQueries, 'fetchAllPublishedClassesForSitemap').mockResolvedValue([
      {
        id: 'cls-1',
        slug: 'salsa-basica-miraflores',
        type: 'taller',
        style: 'Salsa',
        styleSlug: 'salsa',
        secondaryStyles: [{ name: 'Bachata', slug: 'bachata' }],
        updatedAt: '2026-10-01T00:00:00Z',
      },
    ]);

    vi.spyOn(profilesQueries, 'fetchFeaturedProfiles').mockImplementation(async (role) => {
      if (role === 'profesor') {
        return [{ id: 'p-1', slug: 'ana-perez', name: 'Ana' }] as Awaited<ReturnType<typeof profilesQueries.fetchFeaturedProfiles>>;
      }
      return [{ id: 'a-1', slug: 'estudio-lima', name: 'Estudio Lima' }] as Awaited<ReturnType<typeof profilesQueries.fetchFeaturedProfiles>>;
    });

    vi.spyOn(blogQueries, 'fetchPublishedPosts').mockResolvedValue([
      {
        id: 'post-1',
        slug: 'guia-salsa-lima',
        title: 'Guía Salsa',
        excerpt: '',
        content: '',
        coverImagePosition: '50% 50%',
        isFeatured: false,
        status: 'published',
        viewsCount: 0,
        createdAt: '2026-10-01T00:00:00Z',
        updatedAt: '2026-10-02T00:00:00Z',
      } as BlogPost,
    ]);

    vi.spyOn(catalogQueries, 'fetchDanceStyles').mockResolvedValue([
      { id: 1, name: 'Salsa', slug: 'salsa', emoji: '💃' },
      { id: 2, name: 'Tango', slug: 'tango', emoji: '🕺' },
    ]);

    const entries = await sitemap();

    // Ruta estática raíz
    const home = entries.find(e => e.url === 'https://www.kynea.dance');
    expect(home?.alternates?.languages).toEqual({
      es: 'https://www.kynea.dance',
      en: 'https://www.kynea.dance/en',
      pt: 'https://www.kynea.dance/pt',
      'x-default': 'https://www.kynea.dance',
    });

    // Clase publicada
    const clsPath = classUrl(mockClass);
    const clsEntry = entries.find(e => e.url === `https://www.kynea.dance${clsPath}`);
    expect(clsEntry?.alternates?.languages).toEqual({
      es: `https://www.kynea.dance${clsPath}`,
      en: `https://www.kynea.dance/en${clsPath}`,
      pt: `https://www.kynea.dance/pt${clsPath}`,
      'x-default': `https://www.kynea.dance${clsPath}`,
    });

    // Perfiles (profesor y academia)
    const profEntry = entries.find(e => e.url === 'https://www.kynea.dance/profesores/ana-perez');
    expect(profEntry?.alternates?.languages).toEqual({
      es: 'https://www.kynea.dance/profesores/ana-perez',
      en: 'https://www.kynea.dance/en/profesores/ana-perez',
      pt: 'https://www.kynea.dance/pt/profesores/ana-perez',
      'x-default': 'https://www.kynea.dance/profesores/ana-perez',
    });

    const acadEntry = entries.find(e => e.url === 'https://www.kynea.dance/academias/estudio-lima');
    expect(acadEntry?.alternates?.languages).toEqual({
      es: 'https://www.kynea.dance/academias/estudio-lima',
      en: 'https://www.kynea.dance/en/academias/estudio-lima',
      pt: 'https://www.kynea.dance/pt/academias/estudio-lima',
      'x-default': 'https://www.kynea.dance/academias/estudio-lima',
    });

    // Categoría activa (Salsa sí, Tango no)
    const salsaCat = entries.find(e => e.url === 'https://www.kynea.dance/categorias/salsa');
    expect(salsaCat?.alternates?.languages).toEqual({
      es: 'https://www.kynea.dance/categorias/salsa',
      en: 'https://www.kynea.dance/en/categorias/salsa',
      pt: 'https://www.kynea.dance/pt/categorias/salsa',
      'x-default': 'https://www.kynea.dance/categorias/salsa',
    });
    expect(entries.find(e => e.url.includes('/categorias/tango'))).toBeUndefined();

    // Rutas de redirect (/mapa, /unete) no deben aparecer en el sitemap
    expect(entries.find(e => e.url === 'https://www.kynea.dance/mapa')).toBeUndefined();
    expect(entries.find(e => e.url === 'https://www.kynea.dance/unete')).toBeUndefined();

    // Blog post: solo locales existentes ('es' por defecto mientras no existan traducciones)
    const postEntry = entries.find(e => e.url === 'https://www.kynea.dance/blog/guia-salsa-lima');
    expect(postEntry?.alternates?.languages).toEqual({
      es: 'https://www.kynea.dance/blog/guia-salsa-lima',
      'x-default': 'https://www.kynea.dance/blog/guia-salsa-lima',
    });
  });

  it('incluye clases finalizadas con menor prioridad y calcula categorías solo con clases activas', async () => {
    const activeClass = {
      id: 'cls-active',
      slug: 'salsa-activa',
      type: 'taller' as const,
      style: 'Salsa',
      styleSlug: 'salsa',
      endDate: '2099-12-31',
      updatedAt: '2026-10-01T00:00:00Z',
    };
    const expiredClass = {
      id: 'cls-expired',
      slug: 'tango-finalizado',
      type: 'taller' as const,
      style: 'Tango',
      styleSlug: 'tango',
      endDate: '2020-01-10',
      updatedAt: '2020-01-10T00:00:00Z',
    };

    vi.spyOn(classesQueries, 'fetchPublishedClasses').mockResolvedValue([
      activeClass as unknown as DanceClass,
    ]);
    vi.spyOn(classesQueries, 'fetchAllPublishedClassesForSitemap').mockResolvedValue([
      activeClass,
      expiredClass,
    ]);
    vi.spyOn(profilesQueries, 'fetchFeaturedProfiles').mockResolvedValue([]);
    vi.spyOn(blogQueries, 'fetchPublishedPosts').mockResolvedValue([]);
    vi.spyOn(catalogQueries, 'fetchDanceStyles').mockResolvedValue([
      { id: 1, name: 'Salsa', slug: 'salsa', emoji: '💃' },
      { id: 2, name: 'Tango', slug: 'tango', emoji: '🕺' },
    ]);

    const entries = await sitemap();

    const activeEntry = entries.find(e => e.url === 'https://www.kynea.dance/salsa/taller/salsa-activa');
    const expiredEntry = entries.find(e => e.url === 'https://www.kynea.dance/tango/taller/tango-finalizado');
    expect(activeEntry?.priority).toBe(0.7);
    expect(expiredEntry?.priority).toBe(0.4);
    expect(expiredEntry?.lastModified).toBe('2020-01-10T00:00:00Z');
    expect(expiredEntry?.alternates?.languages).toEqual({
      es: 'https://www.kynea.dance/tango/taller/tango-finalizado',
      en: 'https://www.kynea.dance/en/tango/taller/tango-finalizado',
      pt: 'https://www.kynea.dance/pt/tango/taller/tango-finalizado',
      'x-default': 'https://www.kynea.dance/tango/taller/tango-finalizado',
    });

    expect(entries.find(e => e.url === 'https://www.kynea.dance/categorias/salsa')).toBeDefined();
    expect(entries.find(e => e.url.includes('/categorias/tango'))).toBeUndefined();
  });
});
