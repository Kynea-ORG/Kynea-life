'use server';

import { revalidatePath } from 'next/cache';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { fetchIsAdmin } from '@/lib/admin/queries';
import {
  isFeatureFlagKey,
  isFeatureFlagRole,
  isRoleAccessMode,
  type FeatureFlagKey,
  type FeatureFlagRole,
  type RoleAccessModes,
} from '@/lib/flags/registry';
import {
  ADMIN_FLAG_USERS_PAGE_SIZE,
  type AdminBetaTestersPage,
  type AdminFlagRoleFilter,
  type AdminFlagUsersPage,
  type BulkFlagUserTarget,
} from './flagTypes';
import { mapAdminBetaTesterRows, mapAdminFlagUserRows } from './flagQueries';

async function requireAdminClient() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('No autenticado');
  if (!(await fetchIsAdmin())) throw new Error('No autorizado');
  return supabase;
}

function revalidateFeatureFlags() {
  safeRevalidateTag('feature_flags', 'max');
  revalidatePath('/dashboard', 'layout');
  revalidatePath('/dashboard/admin/beta');
  revalidateLocalizedPath('/dashboard', 'layout');
  revalidateLocalizedPath('/dashboard/admin/beta');
}

export async function updateFeatureFlagConfig(input: {
  key: FeatureFlagKey;
  roleModes: RoleAccessModes;
  adminsAutoEnabled: boolean;
  betaTestersAutoEnabled: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!isFeatureFlagKey(input.key)) {
    return { ok: false, error: 'Feature flag desconocido.' };
  }

  if (
    !input.roleModes ||
    !isRoleAccessMode(input.roleModes.profesor) ||
    !isRoleAccessMode(input.roleModes.academia) ||
    !isRoleAccessMode(input.roleModes.alumno)
  ) {
    return { ok: false, error: 'Modo de acceso por rol inválido.' };
  }

  const normalizedRoleModes: RoleAccessModes = {
    profesor: input.roleModes.profesor,
    academia: input.roleModes.academia,
    alumno: input.roleModes.alumno,
  };

  const { error } = await supabase.rpc('admin_update_feature_flag', {
    p_flag_key: input.key,
    p_role_modes: normalizedRoleModes,
    p_admins_auto_enabled: Boolean(input.adminsAutoEnabled),
    p_beta_testers_auto_enabled: Boolean(input.betaTestersAutoEnabled),
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateFeatureFlags();
  return { ok: true };
}

export async function setUserFeatureFlag(input: {
  key: FeatureFlagKey;
  userId: string;
  enabled: boolean | null;
  note?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!isFeatureFlagKey(input.key)) {
    return { ok: false, error: 'Feature flag desconocido.' };
  }
  if (!input.userId?.trim()) {
    return { ok: false, error: 'Falta el usuario.' };
  }

  const cleanNote = input.note ? input.note.trim().slice(0, 200) : null;

  const { error } = await supabase.rpc('admin_set_user_feature_flag', {
    p_flag_key: input.key,
    p_user_id: input.userId.trim(),
    p_enabled: input.enabled,
    p_note: cleanNote,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateFeatureFlags();
  return { ok: true };
}

export async function searchUsersForFlag(input: {
  key: FeatureFlagKey;
  search?: string;
  role?: AdminFlagRoleFilter;
  onlyOverrides?: boolean;
  page?: number;
  pageSize?: number;
}): Promise<{ ok: true; data: AdminFlagUsersPage } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!isFeatureFlagKey(input.key)) {
    return { ok: false, error: 'Feature flag desconocido.' };
  }

  const safePage =
    Number.isFinite(input.page) && (input.page ?? 1) >= 1 ? Math.floor(input.page ?? 1) : 1;
  const safePageSize = Math.min(
    Math.max(Math.floor(input.pageSize ?? ADMIN_FLAG_USERS_PAGE_SIZE), 1),
    100,
  );
  const roleParam =
    input.role === 'creators'
      ? 'creators'
      : input.role && input.role !== 'all' && isFeatureFlagRole(input.role)
        ? input.role
        : null;

  const { data, error } = await supabase.rpc('admin_search_users_for_flags', {
    p_flag_key: input.key,
    p_search: (input.search ?? '').trim().slice(0, 100) || null,
    p_role: roleParam,
    p_only_overrides: Boolean(input.onlyOverrides),
    p_page: safePage,
    p_page_size: safePageSize,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    data: mapAdminFlagUserRows(data ?? [], safePage, safePageSize),
  };
}

export async function searchBetaTesters(
  input: {
    search?: string;
    role?: FeatureFlagRole | 'all';
    onlyTesters?: boolean;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<{ ok: true; data: AdminBetaTestersPage } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  const safePage =
    Number.isFinite(input.page) && (input.page ?? 1) >= 1 ? Math.floor(input.page ?? 1) : 1;
  const safePageSize = Math.min(
    Math.max(Math.floor(input.pageSize ?? ADMIN_FLAG_USERS_PAGE_SIZE), 1),
    100,
  );
  const roleParam =
    input.role && input.role !== 'all' && isFeatureFlagRole(input.role) ? input.role : null;

  const { data, error } = await supabase.rpc('admin_search_beta_testers', {
    p_search: (input.search ?? '').trim().slice(0, 100) || null,
    p_role: roleParam,
    p_only_testers: Boolean(input.onlyTesters),
    p_page: safePage,
    p_page_size: safePageSize,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  return {
    ok: true,
    data: mapAdminBetaTesterRows(data ?? [], safePage, safePageSize),
  };
}

export async function setBetaTester(input: {
  userId: string;
  enabled: boolean;
  note?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!input.userId?.trim()) {
    return { ok: false, error: 'Falta el usuario.' };
  }

  const cleanNote = input.note ? input.note.trim().slice(0, 200) : null;

  const { error } = await supabase.rpc('admin_set_beta_tester', {
    p_user_id: input.userId.trim(),
    p_enabled: Boolean(input.enabled),
    p_note: input.enabled ? cleanNote : null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidateFeatureFlags();
  return { ok: true };
}

/**
 * Devuelve todos los usuarios (id + metadatos de herencia + override actual) de un rol o grupo de roles
 * para aplicar acciones masivas ("Seleccionar todos" / "Quitar todos") en el borrador del modal
 * abarcando todas las páginas sin requerir una nueva migración SQL.
 */
export async function listUsersForBulkFlagAction(input: {
  key: FeatureFlagKey;
  role: AdminFlagRoleFilter;
}): Promise<{ ok: true; data: BulkFlagUserTarget[] } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!isFeatureFlagKey(input.key)) {
    return { ok: false, error: 'Feature flag desconocido.' };
  }

  const targetRoles: FeatureFlagRole[] =
    input.role === 'creators'
      ? ['profesor', 'academia']
      : input.role === 'all'
        ? ['profesor', 'academia', 'alumno']
        : isFeatureFlagRole(input.role)
          ? [input.role]
          : [];

  if (targetRoles.length === 0) {
    return { ok: false, error: 'Rol inválido.' };
  }

  const [profilesRes, betaTestersRes, overridesRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, role, is_admin')
      .in('role', targetRoles),
    supabase.from('beta_testers').select('user_id'),
    supabase
      .from('feature_flag_users')
      .select('user_id, enabled')
      .eq('flag_key', input.key),
  ]);

  if (profilesRes.error) {
    return { ok: false, error: profilesRes.error.message };
  }

  const betaSet = new Set<string>(
    ((betaTestersRes.data ?? []) as { user_id: string }[]).map((r) => r.user_id),
  );
  const overrideMap = new Map<string, boolean>(
    ((overridesRes.data ?? []) as { user_id: string; enabled: boolean }[]).map((r) => [
      r.user_id,
      r.enabled,
    ]),
  );

  type ProfileRow = { id: string; role: string | null; is_admin: boolean | null };
  const users: BulkFlagUserTarget[] = [];
  for (const row of (profilesRes.data ?? []) as ProfileRow[]) {
    if (!row.role || !isFeatureFlagRole(row.role)) continue;
    users.push({
      id: row.id,
      role: row.role,
      isAdmin: row.is_admin === true,
      isBetaTester: betaSet.has(row.id),
      overrideEnabled: overrideMap.has(row.id) ? (overrideMap.get(row.id) ?? null) : null,
    });
  }

  return { ok: true, data: users };
}
