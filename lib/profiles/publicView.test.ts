import { describe, it, expect, vi } from 'vitest';
import {
  PUBLIC_PROFILES_VIEW,
  LEGACY_PROFILES_TABLE,
  isPublicProfilesMissingError,
  withPublicProfilesFallback,
} from './publicView';

describe('isPublicProfilesMissingError', () => {
  it('detecta PGRST205 cuando public_profiles no está en el schema cache', () => {
    expect(
      isPublicProfilesMissingError({
        code: 'PGRST205',
        message: "Could not find the table 'public.public_profiles' in the schema cache",
      }),
    ).toBe(true);
  });

  it('detecta PGRST200 cuando falta la relación embebida con public_profiles', () => {
    expect(
      isPublicProfilesMissingError({
        code: 'PGRST200',
        message: "Could not find a relationship between 'classes' and 'public_profiles' in the schema cache",
      }),
    ).toBe(true);
  });

  it('detecta 42P01 (undefined_table) sobre public_profiles', () => {
    expect(
      isPublicProfilesMissingError({
        code: '42P01',
        message: 'relation "public.public_profiles" does not exist',
      }),
    ).toBe(true);
  });

  it('no dispara fallback para otros errores ni otras tablas', () => {
    expect(isPublicProfilesMissingError(null)).toBe(false);
    expect(isPublicProfilesMissingError({ code: '42501', message: 'permission denied for table profiles' })).toBe(false);
    expect(isPublicProfilesMissingError({ code: '42703', message: 'column public_profiles.is_woman does not exist' })).toBe(false);
    expect(
      isPublicProfilesMissingError({
        code: 'PGRST205',
        message: "Could not find the table 'public.other_table' in the schema cache",
      }),
    ).toBe(false);
  });
});

describe('withPublicProfilesFallback', () => {
  it('usa public_profiles y no reintenta cuando tiene éxito', async () => {
    const run = vi.fn(async (source: string) => ({ data: [{ source }], error: null }));
    const res = await withPublicProfilesFallback(run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(PUBLIC_PROFILES_VIEW);
    expect(res.data).toEqual([{ source: PUBLIC_PROFILES_VIEW }]);
  });

  it('degrada a profiles cuando public_profiles aún no existe', async () => {
    const run = vi.fn(async (source: string) => {
      if (source === PUBLIC_PROFILES_VIEW) {
        return {
          data: null,
          error: { code: 'PGRST205', message: "Could not find the table 'public.public_profiles' in the schema cache" },
        };
      }
      return { data: [{ id: '1' }], error: null };
    });

    const res = await withPublicProfilesFallback(run);
    expect(run).toHaveBeenCalledTimes(2);
    expect(run).toHaveBeenNthCalledWith(1, PUBLIC_PROFILES_VIEW);
    expect(run).toHaveBeenNthCalledWith(2, LEGACY_PROFILES_TABLE);
    expect(res.data).toEqual([{ id: '1' }]);
    expect(res.error).toBeNull();
  });

  it('no reintenta ante errores de permisos o de red', async () => {
    const run = vi.fn(async () => ({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    }));
    const res = await withPublicProfilesFallback(run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(res.error?.code).toBe('42501');
  });
});
