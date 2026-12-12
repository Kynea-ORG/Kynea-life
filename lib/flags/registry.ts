// Catálogo cerrado de feature flags (Opción A).
// Toda clave nueva se declara aquí y se siembra en una migración SQL;
// nunca se crean claves arbitrarias desde la UI de administración.

export type FeatureFlagKey = 'bookings';

export type FeatureFlagStatus = 'off' | 'beta' | 'global';

export type FeatureFlagRole = 'alumno' | 'profesor' | 'academia';

export type RoleAccessMode = 'none' | 'selected' | 'all';

export type RoleAccessModes = Record<FeatureFlagRole, RoleAccessMode>;

export const ALL_FEATURE_FLAG_ROLES: readonly FeatureFlagRole[] = [
  'profesor',
  'academia',
  'alumno',
] as const;

export const FEATURE_FLAG_STATUS_VALUES: readonly FeatureFlagStatus[] = [
  'off',
  'beta',
  'global',
] as const;

export const ROLE_ACCESS_MODES: readonly RoleAccessMode[] = [
  'none',
  'selected',
  'all',
] as const;

export interface FeatureFlagDefinition {
  key: FeatureFlagKey;
  name: string;
  description: string;
  tags: readonly string[];
  defaultRoleModes: RoleAccessModes;
  defaultStatus: FeatureFlagStatus;
  defaultAllowedRoles: readonly FeatureFlagRole[];
  defaultAdminsAutoEnabled: boolean;
  defaultBetaTestersAutoEnabled: boolean;
}

export const FEATURE_FLAGS: Record<FeatureFlagKey, FeatureFlagDefinition> = {
  bookings: {
    key: 'bookings',
    name: 'Reservas en Kynea',
    description: 'Activar y gestionar reservas en clases.',
    tags: ['Profesores y academias', 'Gestión de reservas', 'Abierto a alumnos'],
    defaultRoleModes: {
      profesor: 'selected',
      academia: 'selected',
      alumno: 'all',
    },
    defaultStatus: 'beta',
    defaultAllowedRoles: ['profesor', 'academia', 'alumno'],
    defaultAdminsAutoEnabled: true,
    defaultBetaTestersAutoEnabled: true,
  },
};

export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];

export function isFeatureFlagKey(value: string): value is FeatureFlagKey {
  return Object.prototype.hasOwnProperty.call(FEATURE_FLAGS, value);
}

export function isFeatureFlagStatus(value: string): value is FeatureFlagStatus {
  return value === 'off' || value === 'beta' || value === 'global';
}

export function isFeatureFlagRole(value: string): value is FeatureFlagRole {
  return value === 'alumno' || value === 'profesor' || value === 'academia';
}

export function isRoleAccessMode(value: unknown): value is RoleAccessMode {
  return value === 'none' || value === 'selected' || value === 'all';
}

export function normalizeRoleModes(
  input: unknown,
  fallback: RoleAccessModes = { profesor: 'none', academia: 'none', alumno: 'none' },
): RoleAccessModes {
  if (!input || typeof input !== 'object') {
    return { ...fallback };
  }
  const obj = input as Record<string, unknown>;
  return {
    profesor: isRoleAccessMode(obj.profesor) ? obj.profesor : fallback.profesor,
    academia: isRoleAccessMode(obj.academia) ? obj.academia : fallback.academia,
    alumno: isRoleAccessMode(obj.alumno) ? obj.alumno : fallback.alumno,
  };
}

/**
 * Deriva un `role_modes` compatible cuando se lee una base de datos previa a la migración 84.
 */
export function deriveLegacyRoleModes(
  status: FeatureFlagStatus,
  allowedRoles: readonly FeatureFlagRole[],
): RoleAccessModes {
  if (status === 'off') {
    return { profesor: 'none', academia: 'none', alumno: 'none' };
  }
  const modeForAllowed: RoleAccessMode = status === 'global' ? 'all' : 'selected';
  return {
    profesor: allowedRoles.includes('profesor') ? modeForAllowed : 'none',
    academia: allowedRoles.includes('academia') ? modeForAllowed : 'none',
    alumno: allowedRoles.includes('alumno') ? modeForAllowed : 'none',
  };
}

/**
 * Deriva `status` desde `role_modes` (idéntico a public.admin_update_feature_flag):
 * - 'off'    si los 3 roles están en 'none'
 * - 'beta'   si al menos un rol está en 'selected'
 * - 'global' si todos los roles activos (<> 'none') están en 'all'
 */
export function deriveStatusFromRoleModes(roleModes: RoleAccessModes): FeatureFlagStatus {
  const modes = [roleModes.profesor, roleModes.academia, roleModes.alumno];
  if (modes.every((m) => m === 'none')) return 'off';
  if (modes.some((m) => m === 'selected')) return 'beta';
  return 'global';
}

/** Devuelve los roles cuyo modo de acceso es distinto de 'none'. */
export function getActiveRolesFromRoleModes(roleModes: RoleAccessModes): FeatureFlagRole[] {
  return ALL_FEATURE_FLAG_ROLES.filter((role) => roleModes[role] !== 'none');
}

export interface FeatureFlagConfig {
  roleModes: RoleAccessModes;
  adminsAutoEnabled: boolean;
  betaTestersAutoEnabled?: boolean;
}

export interface FeatureFlagEvaluationContext {
  role?: string | null;
  isAdmin?: boolean;
  isBetaTester?: boolean;
  /** true = override explícito ON, false = override explícito OFF, null/undefined = sin override */
  userOverride?: boolean | null;
}

/**
 * Evalúa si un flag está activo para un usuario concreto.
 * Precedencia (debe mantenerse idéntica a public.has_feature_flag y public.get_my_feature_flags):
 * 1. role_mode === 'none' (o flag/rol ausente) -> false
 * 2. userOverride !== null/undefined           -> userOverride
 * 3. role_mode === 'all'                       -> true
 * 4. role_mode === 'selected'                  -> (adminsAutoEnabled && isAdmin) || (betaTestersAutoEnabled && isBetaTester)
 */
export function evaluateFeatureFlag(
  flag: FeatureFlagConfig | null | undefined,
  ctx: FeatureFlagEvaluationContext,
): boolean {
  if (!flag) return false;
  const role = ctx.role && isFeatureFlagRole(ctx.role) ? ctx.role : null;
  if (!role) return false;

  const roleMode = flag.roleModes[role] ?? 'none';
  if (roleMode === 'none') return false;
  if (ctx.userOverride === false) return false;
  if (ctx.userOverride === true) return true;
  if (roleMode === 'all') return true;

  return Boolean(
    (flag.adminsAutoEnabled && ctx.isAdmin === true) ||
      (flag.betaTestersAutoEnabled === true && ctx.isBetaTester === true),
  );
}
