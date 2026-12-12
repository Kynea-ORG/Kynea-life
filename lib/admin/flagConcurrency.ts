import { createClient } from '@/lib/supabase/client';
import {
  FEATURE_FLAGS,
  normalizeRoleModes,
  type FeatureFlagKey,
  type RoleAccessModes,
} from '@/lib/flags/registry';

/**
 * Lecturas puntuales para el control optimista de la consola beta.
 *
 * La consola guarda cada switch por separado. Antes de escribir se relee solo la
 * fila afectada para:
 *  - detectar que otra persona cambió el mismo campo (`updated_at` + valor), y
 *  - construir la escritura con los valores frescos de los demás campos, de modo
 *    que un switch nunca pise cambios ajenos en otros campos del mismo flag.
 *
 * Las lecturas usan el cliente de navegador y quedan protegidas por RLS: solo un
 * admin puede ver `feature_flags`, `feature_flag_users` y `beta_testers`.
 */

export type SnapshotResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface FlagRowSnapshot {
  roleModes: RoleAccessModes;
  adminsAutoEnabled: boolean;
  betaTestersAutoEnabled: boolean;
  updatedAt: string | null;
}

export interface UserOverrideSnapshot {
  hasOverride: boolean;
  enabled: boolean | null;
  updatedAt: string | null;
}

export interface BetaTesterSnapshot {
  isBetaTester: boolean;
}

interface DbFlagSnapshotRow {
  role_modes: unknown;
  admins_auto_enabled: boolean | null;
  beta_testers_auto_enabled: boolean | null;
  updated_at: string | null;
}

interface DbUserOverrideSnapshotRow {
  enabled: boolean | null;
  updated_at: string | null;
}

/**
 * Estado actual del flag. `maybeSingle()` devuelve `null` sin error si la fila no
 * existe, pero en ese caso no podemos guardar de forma segura.
 */
export async function fetchFlagRowSnapshot(
  key: FeatureFlagKey,
): Promise<SnapshotResult<FlagRowSnapshot>> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('feature_flags')
    .select('role_modes, admins_auto_enabled, beta_testers_auto_enabled, updated_at')
    .eq('key', key)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'Flag no encontrado.' };

  const row = data as DbFlagSnapshotRow;
  const fallback = FEATURE_FLAGS[key];

  return {
    ok: true,
    data: {
      roleModes: normalizeRoleModes(row.role_modes, fallback.defaultRoleModes),
      adminsAutoEnabled: row.admins_auto_enabled ?? fallback.defaultAdminsAutoEnabled,
      betaTestersAutoEnabled:
        row.beta_testers_auto_enabled ?? fallback.defaultBetaTestersAutoEnabled,
      updatedAt: row.updated_at ?? null,
    },
  };
}

/** Estado actual del override de un usuario para un flag concreto. */
export async function fetchUserOverrideSnapshot(
  key: FeatureFlagKey,
  userId: string,
): Promise<SnapshotResult<UserOverrideSnapshot>> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('feature_flag_users')
    .select('enabled, updated_at')
    .eq('flag_key', key)
    .eq('user_id', userId)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };

  if (!data) {
    return { ok: true, data: { hasOverride: false, enabled: null, updatedAt: null } };
  }

  const row = data as DbUserOverrideSnapshotRow;
  return {
    ok: true,
    data: {
      hasOverride: true,
      enabled: row.enabled === true,
      updatedAt: row.updated_at ?? null,
    },
  };
}

/** Pertenencia actual al grupo global de beta testers. */
export async function fetchBetaTesterSnapshot(
  userId: string,
): Promise<SnapshotResult<BetaTesterSnapshot>> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('beta_testers')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };

  return { ok: true, data: { isBetaTester: data !== null } };
}
