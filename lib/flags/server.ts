import { cache } from 'react';
import { redirect } from 'next/navigation';
import { safeCache } from '@/lib/cache';
import { getPublicClient } from '@/lib/supabase/public';
import { createClient } from '@/lib/supabase/server';
import { getUser } from '@/lib/auth/getUser';
import {
  FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  deriveLegacyRoleModes,
  deriveStatusFromRoleModes,
  getActiveRolesFromRoleModes,
  isFeatureFlagKey,
  isFeatureFlagRole,
  isFeatureFlagStatus,
  normalizeRoleModes,
  type FeatureFlagKey,
  type FeatureFlagRole,
  type FeatureFlagStatus,
  type RoleAccessModes,
} from './registry';

export interface GlobalFeatureFlagStatus {
  key: FeatureFlagKey;
  name: string;
  description: string;
  roleModes: RoleAccessModes;
  status: FeatureFlagStatus;
  allowedRoles: FeatureFlagRole[];
  adminsAutoEnabled: boolean;
  betaTestersAutoEnabled: boolean;
  updatedAt: string | null;
}

export class FeatureFlagDisabledError extends Error {
  readonly code = 'FEATURE_DISABLED' as const;
  readonly flag: FeatureFlagKey;

  constructor(flag: FeatureFlagKey) {
    super('Esta función no está habilitada para tu cuenta.');
    this.name = 'FeatureFlagDisabledError';
    this.flag = flag;
  }
}

export function isFeatureFlagDisabledError(err: unknown): err is FeatureFlagDisabledError {
  return (
    err instanceof FeatureFlagDisabledError ||
    (typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: unknown }).code === 'FEATURE_DISABLED')
  );
}

const ALL_NONE_MODES: RoleAccessModes = { profesor: 'none', academia: 'none', alumno: 'none' };

function buildFallbackStatuses(): Record<FeatureFlagKey, GlobalFeatureFlagStatus> {
  const entries = FEATURE_FLAG_KEYS.map((key): [FeatureFlagKey, GlobalFeatureFlagStatus] => {
    const def = FEATURE_FLAGS[key];
    return [
      key,
      {
        key,
        name: def.name,
        description: def.description,
        roleModes: { ...ALL_NONE_MODES },
        status: 'off',
        allowedRoles: [],
        adminsAutoEnabled: def.defaultAdminsAutoEnabled,
        betaTestersAutoEnabled: def.defaultBetaTestersAutoEnabled,
        updatedAt: null,
      },
    ];
  });
  return Object.fromEntries(entries) as Record<FeatureFlagKey, GlobalFeatureFlagStatus>;
}

interface DbFeatureFlagRow {
  key: string;
  name: string | null;
  description: string | null;
  status: string | null;
  allowed_roles: string[] | null;
  role_modes?: unknown;
  admins_auto_enabled: boolean | null;
  beta_testers_auto_enabled?: boolean | null;
  updated_at: string | null;
}

async function fetchGlobalFlagStatusesUncached(): Promise<Record<FeatureFlagKey, GlobalFeatureFlagStatus>> {
  const result = buildFallbackStatuses();

  try {
    const supabase = getPublicClient();
    let { data, error } = await supabase
      .from('feature_flags')
      .select(
        'key, name, description, status, allowed_roles, role_modes, admins_auto_enabled, beta_testers_auto_enabled, updated_at',
      );

    // Compatibilidad transitoria antes de aplicar migración 84 (o 81).
    if (error?.code === '42703') {
      const legacy = await supabase
        .from('feature_flags')
        .select('key, name, description, status, allowed_roles, admins_auto_enabled, updated_at');
      data = legacy.data as typeof data;
      error = legacy.error;
    }

    if (error) {
      console.error('[flags] getGlobalFlagStatuses error:', error.message);
      return result;
    }

    for (const row of (data ?? []) as DbFeatureFlagRow[]) {
      if (!isFeatureFlagKey(row.key)) continue;
      const def = FEATURE_FLAGS[row.key];
      const rawStatus = row.status && isFeatureFlagStatus(row.status) ? row.status : 'off';
      const rawAllowedRoles = Array.isArray(row.allowed_roles)
        ? row.allowed_roles.filter(isFeatureFlagRole)
        : [...def.defaultAllowedRoles];

      const roleModes =
        row.role_modes && typeof row.role_modes === 'object'
          ? normalizeRoleModes(row.role_modes, def.defaultRoleModes)
          : deriveLegacyRoleModes(rawStatus, rawAllowedRoles);

      result[row.key] = {
        key: row.key,
        name: def.name,
        description: def.description,
        roleModes,
        status: deriveStatusFromRoleModes(roleModes),
        allowedRoles: getActiveRolesFromRoleModes(roleModes),
        adminsAutoEnabled: row.admins_auto_enabled ?? def.defaultAdminsAutoEnabled,
        betaTestersAutoEnabled: row.beta_testers_auto_enabled ?? def.defaultBetaTestersAutoEnabled,
        updatedAt: row.updated_at ?? null,
      };
    }
  } catch (err) {
    console.error('[flags] getGlobalFlagStatuses exception:', err);
  }

  return result;
}

/**
 * Lee el estado global de todos los feature flags registrados.
 * Cacheado con tag `'feature_flags'` para invalidación instantánea desde /dashboard/admin/beta.
 * Usa `getPublicClient()` (sin cookies) para ser seguro dentro de `unstable_cache`.
 */
export const getGlobalFlagStatuses = safeCache(
  fetchGlobalFlagStatusesUncached,
  ['feature_flags_global'],
  { revalidate: 300, tags: ['feature_flags'] },
);

/**
 * Devuelve las claves de feature flags activos para el usuario autenticado actual.
 * Deduplicado por request con React `cache()`.
 * Si todos los flags están apagados globalmente (`off`), evita el RPC a Supabase.
 */
export const getActiveFlagsForCurrentUser = cache(async (): Promise<FeatureFlagKey[]> => {
  const user = await getUser();
  if (!user) return [];

  const globalStatuses = await getGlobalFlagStatuses();
  const anyPotentiallyActive = FEATURE_FLAG_KEYS.some((key) => globalStatuses[key]?.status !== 'off');
  if (!anyPotentiallyActive) return [];

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('get_my_feature_flags');
  if (error) {
    console.error('[flags] get_my_feature_flags error:', error.message);
    return [];
  }

  if (!Array.isArray(data)) return [];

  const active: FeatureFlagKey[] = [];
  for (const item of data) {
    const key = typeof item === 'string' ? item : (item as { flag_key?: string } | null)?.flag_key;
    if (typeof key === 'string' && isFeatureFlagKey(key) && globalStatuses[key]?.status !== 'off') {
      active.push(key);
    }
  }
  return active;
});

/** Comprueba si un feature flag específico está activo para el usuario actual. */
export async function hasFeatureFlag(flag: FeatureFlagKey): Promise<boolean> {
  const active = await getActiveFlagsForCurrentUser();
  return active.includes(flag);
}

/** Guard para Server Components / rutas: redirige si el flag no está habilitado. */
export async function requireFeatureFlag(
  flag: FeatureFlagKey,
  redirectTo = '/dashboard',
): Promise<void> {
  const enabled = await hasFeatureFlag(flag);
  if (!enabled) {
    redirect(redirectTo);
  }
}

/** Guard para Server Actions: lanza `FeatureFlagDisabledError` si el flag no está habilitado. */
export async function assertFeatureFlag(flag: FeatureFlagKey): Promise<void> {
  const enabled = await hasFeatureFlag(flag);
  if (!enabled) {
    throw new FeatureFlagDisabledError(flag);
  }
}
