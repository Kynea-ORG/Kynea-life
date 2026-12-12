import { describe, it, expect } from 'vitest';
import { buildClassUpdatePayload } from './updatePayload';
import type { ClassUpdatePayload } from './types';

const internalFromTeacher: ClassUpdatePayload = {
  status: 'published',
  title: 'Salsa Básico',
  created_by_superuser: true,
  views_count: 9999,
  series_id: 'serie-1',
  teacher_id: 'otro-perfil',
} as ClassUpdatePayload;

describe('buildClassUpdatePayload', () => {
  it('descarta columnas internas enviadas por un profesor (no superusuario)', () => {
    const { payload, invalidStatus } = buildClassUpdatePayload(internalFromTeacher);

    expect(invalidStatus).toBe(false);
    expect(payload).toEqual({ status: 'published', title: 'Salsa Básico' });
    for (const field of [
      'created_by_superuser', 'views_count', 'series_id', 'teacher_id',
      'published_at', 'auto_published_at', 'auto_publish_error',
      'external_organizer_name', 'external_info_url', 'external_whatsapp', 'external_instagram',
    ]) {
      expect(payload).not.toHaveProperty(field);
    }
  });

  it('en modo superusuario conserva teacher_id y los datos del organizador externo', () => {
    const { payload } = buildClassUpdatePayload({
      title: 'Clase asignada',
      teacher_id: 'teacher-2',
      external_organizer_name: 'Ministerio de Cultura',
      external_info_url: 'https://ejemplo.com',
      external_whatsapp: '+51999999999',
      external_instagram: '@cultura',
      created_by_superuser: true,
      views_count: 10,
    } as ClassUpdatePayload, { isSuperuser: true });

    expect(payload).toMatchObject({
      teacher_id: 'teacher-2',
      external_organizer_name: 'Ministerio de Cultura',
      external_info_url: 'https://ejemplo.com',
      external_whatsapp: '+51999999999',
      external_instagram: '@cultura',
    });
    // Incluso el superusuario no escribe contadores ni `published_at` a mano.
    expect(payload).not.toHaveProperty('created_by_superuser');
    expect(payload).not.toHaveProperty('views_count');
    expect(payload).not.toHaveProperty('published_at');
  });

  it('nunca acepta published_at del cliente, ni siquiera en superusuario', () => {
    const { payload } = buildClassUpdatePayload(
      { status: 'published', published_at: '2000-01-01T00:00:00.000Z' },
      { isSuperuser: true },
    );
    expect(payload).toEqual({ status: 'published' });
  });

  it('rechaza un status fuera de draft/published/archived', () => {
    const { payload, invalidStatus } = buildClassUpdatePayload({ status: 'finished' } as ClassUpdatePayload);
    expect(invalidStatus).toBe(true);
    expect(payload).not.toHaveProperty('status');
  });

  it('acepta los tres estados válidos y omite claves ausentes', () => {
    for (const status of ['draft', 'published', 'archived'] as const) {
      const { payload, invalidStatus } = buildClassUpdatePayload({ status });
      expect(invalidStatus).toBe(false);
      expect(payload).toEqual({ status });
    }

    const { payload } = buildClassUpdatePayload({ title: 'Salsa' });
    expect(payload).toEqual({ title: 'Salsa' });
  });

  it('no deja programar auto_publish_at desde un UPDATE (solo nace en el INSERT)', () => {
    const { payload } = buildClassUpdatePayload(
      { auto_publish_at: '2026-12-01' } as ClassUpdatePayload,
      { isSuperuser: true },
    );
    expect(payload).not.toHaveProperty('auto_publish_at');
  });
});
