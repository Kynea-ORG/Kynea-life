/**
 * Ciudades con cobertura del catálogo para el cron de sugerencias.
 *
 * Son las seis ciudades sembradas en `districts`
 * (`supabase/migrations/20260705000110_11_seed.sql`) más el bucket virtual
 * `Online`. El catálogo nacional puede crecer, pero las sugerencias de una
 * ciudad sin cobertura se generan de forma perezosa desde el home; el cron
 * solo precalienta los mercados de lanzamiento.
 */
export const SUPPORTED_CITIES = [
  'Lima',
  'Arequipa',
  'Cusco',
  'Trujillo',
  'Piura',
  'Chiclayo',
] as const;

export const ONLINE_CITY = 'Online' as const;

export const SUGGESTION_CITIES = [...SUPPORTED_CITIES, ONLINE_CITY] as const;

export type SuggestionCity = (typeof SUGGESTION_CITIES)[number];

export const DEFAULT_SUGGESTION_CITY: SuggestionCity = 'Lima';

/** Devuelve la forma canónica de la ciudad o `null` si no está soportada. */
export function normalizeSuggestionCity(value: string | null | undefined): SuggestionCity | null {
  const needle = value?.trim().toLowerCase();
  if (!needle) return null;
  return SUGGESTION_CITIES.find(city => city.toLowerCase() === needle) ?? null;
}
