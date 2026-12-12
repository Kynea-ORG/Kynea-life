'use server';

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { revalidateLocalizedPath, safeRevalidateTag } from '@/lib/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dispatchOutbox } from '@/lib/email/send';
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
  type BookingsCreatorRole,
  type BookingsRevocationPreview,
  type BookingsRevocationResult,
  type BulkFlagUserTarget,
  type RoleBookingsRevocationPreview,
  type RoleBookingsRevocationResult,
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

function revalidateBookingsAfterRevocation() {
  revalidateFeatureFlags();
  safeRevalidateTag('classes', 'max');
  revalidateLocalizedPath('/dashboard/reservas');
  revalidateLocalizedPath('/dashboard/mis-reservas');
  revalidateLocalizedPath('/dashboard/alumno/reservas');
  revalidateLocalizedPath('/dashboard/admin/resumen');
}

function dispatchOutboxAfterRevocation(count: number) {
  if (count <= 0) return;
  const limit = Math.min(100, Math.max(25, count));
  after(async () => {
    try {
      await dispatchOutbox(createAdminClient(), limit);
    } catch (err) {
      console.error('[revokeBookingsAccess] dispatchOutbox', err);
    }
  });
}

function isBookingsCreatorRole(value: string): value is BookingsCreatorRole {
  return value === 'profesor' || value === 'academia';
}

function firstRpcRow<T>(data: unknown): T | null {
  if (Array.isArray(data)) {
    return (data[0] as T | undefined) ?? null;
  }
  return data && typeof data === 'object' ? (data as T) : null;
}

function formatRevocationRpcError(message: string): string {
  if (message.includes('BULK_REVOKE_LIMIT_EXCEEDED')) {
    return 'El cambio masivo supera el límite por lote. Revoca el acceso de forma individual.';
  }
  if (message.includes('ROLE_HAS_ACTIVE_BOOKINGS')) {
    return 'Hay clases con reservas activas en este rol. Usa la revocación transaccional para desactivarlo.';
  }
  return message;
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

export async function previewBookingsRevocation(input: {
  userId: string;
}): Promise<{ ok: true; data: BookingsRevocationPreview } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  const cleanUserId = input.userId?.trim();
  if (!cleanUserId) {
    return { ok: false, error: 'Falta el usuario.' };
  }

  const { data, error } = await supabase.rpc('preview_revoke_bookings_access', {
    p_user_id: cleanUserId,
  });

  if (error) {
    return { ok: false, error: formatRevocationRpcError(error.message) };
  }

  const row = firstRpcRow<{
    user_id: string;
    user_role: string | null;
    has_access: boolean | null;
    classes_count: number | string | null;
    bookings_count: number | string | null;
  }>(data);

  if (!row) {
    return { ok: false, error: 'No se pudo obtener la previsualización de revocación.' };
  }

  return {
    ok: true,
    data: {
      userId: row.user_id,
      userRole: row.user_role ?? null,
      hasAccess: row.has_access === true,
      classesCount: Number(row.classes_count ?? 0),
      bookingsCount: Number(row.bookings_count ?? 0),
    },
  };
}

export async function revokeBookingsAccess(input: {
  userId: string;
  removeBetaTester?: boolean;
}): Promise<{ ok: true; data: BookingsRevocationResult } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  const cleanUserId = input.userId?.trim();
  if (!cleanUserId) {
    return { ok: false, error: 'Falta el usuario.' };
  }

  const { data, error } = await supabase.rpc('revoke_bookings_access', {
    p_user_id: cleanUserId,
    p_remove_beta_tester: Boolean(input.removeBetaTester),
  });

  if (error) {
    return { ok: false, error: formatRevocationRpcError(error.message) };
  }

  const row = firstRpcRow<{
    audit_id: string;
    user_id: string;
    classes_disabled: number | string | null;
    bookings_cancelled: number | string | null;
    emails_enqueued: number | string | null;
    access_action: string | null;
    override_enabled: boolean | null;
    is_beta_tester: boolean | null;
    effective_enabled: boolean | null;
  }>(data);

  if (!row) {
    return { ok: false, error: 'No se recibió confirmación de la revocación.' };
  }

  const result: BookingsRevocationResult = {
    auditId: row.audit_id,
    userId: row.user_id,
    classesDisabled: Number(row.classes_disabled ?? 0),
    bookingsCancelled: Number(row.bookings_cancelled ?? 0),
    emailsEnqueued: Number(row.emails_enqueued ?? 0),
    accessAction: row.access_action ?? 'already_disabled',
    overrideEnabled: row.override_enabled ?? null,
    isBetaTester: row.is_beta_tester === true,
    effectiveEnabled: row.effective_enabled === true,
  };

  dispatchOutboxAfterRevocation(result.emailsEnqueued);
  revalidateBookingsAfterRevocation();

  return { ok: true, data: result };
}

export async function previewRoleBookingsRevocation(input: {
  role: BookingsCreatorRole;
}): Promise<{ ok: true; data: RoleBookingsRevocationPreview } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!isBookingsCreatorRole(input.role)) {
    return { ok: false, error: 'Rol inválido para revocación masiva.' };
  }

  const { data, error } = await supabase.rpc('preview_revoke_role_bookings_access', {
    p_role: input.role,
  });

  if (error) {
    return { ok: false, error: formatRevocationRpcError(error.message) };
  }

  const row = firstRpcRow<{
    role: string;
    affected_users: number | string | null;
    classes_count: number | string | null;
    bookings_count: number | string | null;
    bulk_allowed: boolean | null;
    max_users: number | string | null;
    max_bookings: number | string | null;
  }>(data);

  if (!row) {
    return { ok: false, error: 'No se pudo calcular el impacto por rol.' };
  }

  return {
    ok: true,
    data: {
      role: input.role,
      affectedUsers: Number(row.affected_users ?? 0),
      classesCount: Number(row.classes_count ?? 0),
      bookingsCount: Number(row.bookings_count ?? 0),
      bulkAllowed: row.bulk_allowed === true,
      maxUsers: Number(row.max_users ?? 200),
      maxBookings: Number(row.max_bookings ?? 2000),
    },
  };
}

export async function revokeRoleBookingsAccess(input: {
  role: BookingsCreatorRole;
  setRoleModeNone?: boolean;
  adminsAutoEnabled?: boolean;
  betaTestersAutoEnabled?: boolean;
}): Promise<{ ok: true; data: RoleBookingsRevocationResult } | { ok: false; error: string }> {
  const supabase = await requireAdminClient();

  if (!isBookingsCreatorRole(input.role)) {
    return { ok: false, error: 'Rol inválido para revocación masiva.' };
  }

  const { data, error } = await supabase.rpc('admin_revoke_role_bookings_access', {
    p_role: input.role,
    p_set_role_mode_none: input.setRoleModeNone ?? true,
    p_admins_auto_enabled: input.adminsAutoEnabled ?? null,
    p_beta_testers_auto_enabled: input.betaTestersAutoEnabled ?? null,
  });

  if (error) {
    return { ok: false, error: formatRevocationRpcError(error.message) };
  }

  const row = firstRpcRow<{
    role: string;
    users_revoked: number | string | null;
    classes_disabled: number | string | null;
    bookings_cancelled: number | string | null;
    emails_enqueued: number | string | null;
  }>(data);

  if (!row) {
    return { ok: false, error: 'No se recibió confirmación de la revocación por rol.' };
  }

  const result: RoleBookingsRevocationResult = {
    role: input.role,
    usersRevoked: Number(row.users_revoked ?? 0),
    classesDisabled: Number(row.classes_disabled ?? 0),
    bookingsCancelled: Number(row.bookings_cancelled ?? 0),
    emailsEnqueued: Number(row.emails_enqueued ?? 0),
  };

  dispatchOutboxAfterRevocation(result.emailsEnqueued);
  revalidateBookingsAfterRevocation();

  return { ok: true, data: result };
}
