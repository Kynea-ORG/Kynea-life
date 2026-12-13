/**
 * Helpers para la vista pública enmascarada `public.public_profiles` (migración 102, KYN-17).
 *
 * Compatibilidad de despliegue: mientras la migración 102 todavía no se haya aplicado en un
 * entorno (o PostgREST aún no haya recargado la vista en su schema cache), los queries públicos
 * degradan a la tabla `profiles` y cambian automáticamente a `public_profiles` apenas exista.
 * Este fallback temporal puede retirarse una vez desplegada la migración 102 en dev y prod.
 */

export const PUBLIC_PROFILES_VIEW = 'public_profiles' as const;
export const LEGACY_PROFILES_TABLE = 'profiles' as const;

export type PublicProfileSource = typeof PUBLIC_PROFILES_VIEW | typeof LEGACY_PROFILES_TABLE;

const MISSING_RELATION_CODES = new Set(['PGRST205', 'PGRST200', '42P01']);

export function isPublicProfilesMissingError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const message = (error.message ?? '').toLowerCase();
  if (!MISSING_RELATION_CODES.has(code)) return false;
  return message.length === 0 || message.includes('public_profiles');
}

/**
 * Ejecuta una consulta contra `public_profiles` y, solo si la vista aún no existe en la BD
 * (ventana previa a aplicar la migración 102), reintenta contra `profiles`.
 */
export async function withPublicProfilesFallback<
  T extends { error: { code?: string | null; message?: string | null } | null },
>(run: (source: PublicProfileSource) => PromiseLike<T>): Promise<T> {
  const result = await run(PUBLIC_PROFILES_VIEW);
  if (isPublicProfilesMissingError(result.error)) {
    return await run(LEGACY_PROFILES_TABLE);
  }
  return result;
}
