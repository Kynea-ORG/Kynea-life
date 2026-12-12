import { createClient } from '@/lib/supabase/server';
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
} from '@/lib/flags/registry';
import {
  ADMIN_FLAG_USERS_PAGE_SIZE,
  type AdminBetaTesterRow,
  type AdminBetaTestersPage,
  type AdminFeatureFlagItem,
  type AdminFlagRoleFilter,
  type AdminFlagUserRow,
  type AdminFlagUsersPage,
} from './flagTypes';

interface DbFlagRow {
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

interface DbOverrideRow {
  flag_key: string;
  enabled: boolean;
}

interface DbSearchUserRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  photo_url: string | null;
  is_admin: boolean | null;
  is_beta_tester?: boolean | null;
  override_enabled: boolean | null;
  override_note: string | null;
  override_updated_at: string | null;
  effective_enabled: boolean | null;
  total_count: number | string | null;
}

interface DbBetaTesterRow {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  photo_url: string | null;
  is_admin: boolean | null;
  is_beta_tester: boolean | null;
  beta_note: string | null;
  granted_at: string | null;
  total_count: number | string | null;
}

export function mapAdminFlagUserRows(
  rows: DbSearchUserRow[],
  page: number,
  pageSize: number,
): AdminFlagUsersPage {
  const total = Number(rows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const users: AdminFlagUserRow[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    photoUrl: row.photo_url,
    isAdmin: row.is_admin === true,
    isBetaTester: row.is_beta_tester === true,
    overrideEnabled: row.override_enabled ?? null,
    overrideNote: row.override_note ?? null,
    overrideUpdatedAt: row.override_updated_at ?? null,
    effectiveEnabled: row.effective_enabled === true,
  }));

  return { users, total, page, totalPages };
}

export function mapAdminBetaTesterRows(
  rows: DbBetaTesterRow[],
  page: number,
  pageSize: number,
): AdminBetaTestersPage {
  const total = Number(rows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const users: AdminBetaTesterRow[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    photoUrl: row.photo_url,
    isAdmin: row.is_admin === true,
    isBetaTester: row.is_beta_tester === true,
    betaNote: row.beta_note ?? null,
    grantedAt: row.granted_at ?? null,
  }));

  return { users, total, page, totalPages };
}

export async function fetchAdminFeatureFlags(): Promise<{
  flags: AdminFeatureFlagItem[];
  betaTestersCount: number;
  migrationPending: boolean;
  betaTestersMigrationPending: boolean;
  roleModesMigrationPending: boolean;
}> {
  const supabase = await createClient();

  const [flagsRes, overridesRes, betaCountRes] = await Promise.all([
    supabase
      .from('feature_flags')
      .select(
        'key, name, description, status, allowed_roles, role_modes, admins_auto_enabled, beta_testers_auto_enabled, updated_at',
      ),
    supabase.from('feature_flag_users').select('flag_key, enabled'),
    supabase.from('beta_testers').select('*', { count: 'exact', head: true }),
  ]);

  let flagsData = flagsRes.data as DbFlagRow[] | null;
  let flagsError = flagsRes.error;
  let betaTestersMigrationPending =
    betaCountRes.error?.code === '42P01' || betaCountRes.error?.code === 'PGRST205';
  let roleModesMigrationPending = false;

  // Compatibilidad transitoria antes de aplicar migración 84 (role_modes) o 81 (beta_testers).
  if (flagsError?.code === '42703') {
    roleModesMigrationPending = true;
    const withoutRoleModes = await supabase
      .from('feature_flags')
      .select(
        'key, name, description, status, allowed_roles, admins_auto_enabled, beta_testers_auto_enabled, updated_at',
      );
    flagsData = withoutRoleModes.data as DbFlagRow[] | null;
    flagsError = withoutRoleModes.error;

    if (flagsError?.code === '42703') {
      betaTestersMigrationPending = true;
      const legacy = await supabase
        .from('feature_flags')
        .select('key, name, description, status, allowed_roles, admins_auto_enabled, updated_at');
      flagsData = legacy.data as DbFlagRow[] | null;
      flagsError = legacy.error;
    }
  }

  if (flagsError) {
    const migrationPending = flagsError.code === '42P01' || flagsError.code === 'PGRST205';
    if (!migrationPending) {
      console.error('fetchAdminFeatureFlags error:', flagsError.message);
    }
    return {
      flags: FEATURE_FLAG_KEYS.map((key) => {
        const def = FEATURE_FLAGS[key];
        const roleModes = { ...def.defaultRoleModes };
        return {
          key,
          name: def.name,
          description: def.description,
          tags: [...def.tags],
          roleModes,
          status: deriveStatusFromRoleModes(roleModes),
          allowedRoles: getActiveRolesFromRoleModes(roleModes),
          adminsAutoEnabled: def.defaultAdminsAutoEnabled,
          betaTestersAutoEnabled: def.defaultBetaTestersAutoEnabled,
          activeOverridesCount: 0,
          blockedOverridesCount: 0,
          updatedAt: null,
        };
      }),
      betaTestersCount: 0,
      migrationPending,
      betaTestersMigrationPending: true,
      roleModesMigrationPending: true,
    };
  }

  const byKey = new Map<FeatureFlagKey, DbFlagRow>();
  for (const row of flagsData ?? []) {
    if (isFeatureFlagKey(row.key)) byKey.set(row.key, row);
  }

  const activeCounts = new Map<string, number>();
  const blockedCounts = new Map<string, number>();
  if (!overridesRes.error) {
    for (const row of (overridesRes.data ?? []) as DbOverrideRow[]) {
      if (row.enabled) {
        activeCounts.set(row.flag_key, (activeCounts.get(row.flag_key) ?? 0) + 1);
      } else {
        blockedCounts.set(row.flag_key, (blockedCounts.get(row.flag_key) ?? 0) + 1);
      }
    }
  }

  const flags: AdminFeatureFlagItem[] = FEATURE_FLAG_KEYS.map((key) => {
    const def = FEATURE_FLAGS[key];
    const row = byKey.get(key);
    const rawStatus = row?.status && isFeatureFlagStatus(row.status) ? row.status : 'off';
    const rawAllowedRoles = Array.isArray(row?.allowed_roles)
      ? row.allowed_roles.filter(isFeatureFlagRole)
      : [...def.defaultAllowedRoles];

    const roleModes =
      row?.role_modes && typeof row.role_modes === 'object'
        ? normalizeRoleModes(row.role_modes, def.defaultRoleModes)
        : deriveLegacyRoleModes(rawStatus, rawAllowedRoles);

    return {
      key,
      name: def.name,
      description: def.description,
      tags: [...def.tags],
      roleModes,
      status: deriveStatusFromRoleModes(roleModes),
      allowedRoles: getActiveRolesFromRoleModes(roleModes),
      adminsAutoEnabled: row?.admins_auto_enabled ?? def.defaultAdminsAutoEnabled,
      betaTestersAutoEnabled: row?.beta_testers_auto_enabled ?? def.defaultBetaTestersAutoEnabled,
      activeOverridesCount: activeCounts.get(key) ?? 0,
      blockedOverridesCount: blockedCounts.get(key) ?? 0,
      updatedAt: row?.updated_at ?? null,
    };
  });

  return {
    flags,
    betaTestersCount: betaCountRes.error ? 0 : (betaCountRes.count ?? 0),
    migrationPending: false,
    betaTestersMigrationPending,
    roleModesMigrationPending,
  };
}

export async function fetchAdminFlagUsers({
  flagKey,
  search = '',
  role = 'all',
  onlyOverrides = false,
  page = 1,
  pageSize = ADMIN_FLAG_USERS_PAGE_SIZE,
}: {
  flagKey: FeatureFlagKey;
  search?: string;
  role?: AdminFlagRoleFilter;
  onlyOverrides?: boolean;
  page?: number;
  pageSize?: number;
}): Promise<AdminFlagUsersPage & { migrationPending?: boolean }> {
  const supabase = await createClient();
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safePageSize = Math.min(Math.max(Math.floor(pageSize), 1), 100);

  const { data, error } = await supabase.rpc('admin_search_users_for_flags', {
    p_flag_key: flagKey,
    p_search: search.trim() || null,
    p_role: role === 'all' ? null : role,
    p_only_overrides: onlyOverrides,
    p_page: safePage,
    p_page_size: safePageSize,
  });

  if (error) {
    const migrationPending =
      error.code === '42883' || error.code === '42P01' || error.code === 'PGRST202';
    if (!migrationPending) {
      console.error('fetchAdminFlagUsers error:', error.message);
    }
    return { users: [], total: 0, page: safePage, totalPages: 1, migrationPending };
  }

  return mapAdminFlagUserRows((data ?? []) as DbSearchUserRow[], safePage, safePageSize);
}

export async function fetchAdminBetaTesters({
  search = '',
  role = 'all',
  onlyTesters = false,
  page = 1,
  pageSize = ADMIN_FLAG_USERS_PAGE_SIZE,
}: {
  search?: string;
  role?: FeatureFlagRole | 'all';
  onlyTesters?: boolean;
  page?: number;
  pageSize?: number;
} = {}): Promise<AdminBetaTestersPage & { migrationPending?: boolean }> {
  const supabase = await createClient();
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  const safePageSize = Math.min(Math.max(Math.floor(pageSize), 1), 100);

  const { data, error } = await supabase.rpc('admin_search_beta_testers', {
    p_search: search.trim() || null,
    p_role: role === 'all' ? null : role,
    p_only_testers: onlyTesters,
    p_page: safePage,
    p_page_size: safePageSize,
  });

  if (error) {
    const migrationPending =
      error.code === '42883' || error.code === '42P01' || error.code === 'PGRST202';
    if (!migrationPending) {
      console.error('fetchAdminBetaTesters error:', error.message);
    }
    return { users: [], total: 0, page: safePage, totalPages: 1, migrationPending };
  }

  return mapAdminBetaTesterRows((data ?? []) as DbBetaTesterRow[], safePage, safePageSize);
}
