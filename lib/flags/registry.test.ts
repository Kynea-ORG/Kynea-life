import { describe, it, expect } from 'vitest';
import {
  FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  deriveLegacyRoleModes,
  deriveStatusFromRoleModes,
  evaluateFeatureFlag,
  getActiveRolesFromRoleModes,
  isFeatureFlagKey,
  isFeatureFlagRole,
  isFeatureFlagStatus,
  isRoleAccessMode,
  normalizeRoleModes,
  type FeatureFlagConfig,
} from './registry';

const bookingsConfig: FeatureFlagConfig = {
  roleModes: { profesor: 'selected', academia: 'selected', alumno: 'all' },
  adminsAutoEnabled: true,
  betaTestersAutoEnabled: true,
};

const allNoneConfig: FeatureFlagConfig = {
  roleModes: { profesor: 'none', academia: 'none', alumno: 'none' },
  adminsAutoEnabled: true,
  betaTestersAutoEnabled: true,
};

describe('lib/flags/registry · catálogo cerrado y role_modes', () => {
  it('incluye bookings con profesor/academia en selected y alumno en all', () => {
    expect(FEATURE_FLAG_KEYS).toContain('bookings');
    expect(FEATURE_FLAGS.bookings.defaultRoleModes).toEqual({
      profesor: 'selected',
      academia: 'selected',
      alumno: 'all',
    });
    expect(FEATURE_FLAGS.bookings.defaultStatus).toBe('beta');
    expect(FEATURE_FLAGS.bookings.defaultAdminsAutoEnabled).toBe(true);
    expect(FEATURE_FLAGS.bookings.defaultBetaTestersAutoEnabled).toBe(true);
  });

  it('valida claves, estados, roles y modos conocidos', () => {
    expect(isFeatureFlagKey('bookings')).toBe(true);
    expect(isFeatureFlagKey('unknown_flag')).toBe(false);
    expect(isFeatureFlagStatus('off')).toBe(true);
    expect(isFeatureFlagStatus('beta')).toBe(true);
    expect(isFeatureFlagStatus('global')).toBe(true);
    expect(isFeatureFlagStatus('on')).toBe(false);
    expect(isFeatureFlagRole('profesor')).toBe(true);
    expect(isFeatureFlagRole('academia')).toBe(true);
    expect(isFeatureFlagRole('alumno')).toBe(true);
    expect(isFeatureFlagRole('superadmin')).toBe(false);
    expect(isRoleAccessMode('none')).toBe(true);
    expect(isRoleAccessMode('selected')).toBe(true);
    expect(isRoleAccessMode('all')).toBe(true);
    expect(isRoleAccessMode('beta')).toBe(false);
  });

  it('deriva status automáticamente: off si los 3 son none, global si todos los activos son all, beta en otro caso', () => {
    expect(deriveStatusFromRoleModes({ profesor: 'none', academia: 'none', alumno: 'none' })).toBe('off');
    expect(deriveStatusFromRoleModes({ profesor: 'all', academia: 'all', alumno: 'none' })).toBe('global');
    expect(deriveStatusFromRoleModes({ profesor: 'all', academia: 'all', alumno: 'all' })).toBe('global');
    expect(deriveStatusFromRoleModes({ profesor: 'selected', academia: 'selected', alumno: 'all' })).toBe('beta');
    expect(deriveStatusFromRoleModes({ profesor: 'selected', academia: 'none', alumno: 'none' })).toBe('beta');
  });

  it('normaliza role_modes y devuelve roles activos (!== none)', () => {
    expect(normalizeRoleModes({ profesor: 'all', academia: 'invalido' }, FEATURE_FLAGS.bookings.defaultRoleModes)).toEqual({
      profesor: 'all',
      academia: 'selected',
      alumno: 'all',
    });
    expect(getActiveRolesFromRoleModes({ profesor: 'selected', academia: 'none', alumno: 'all' })).toEqual([
      'profesor',
      'alumno',
    ]);
    expect(deriveLegacyRoleModes('global', ['profesor', 'academia'])).toEqual({
      profesor: 'all',
      academia: 'all',
      alumno: 'none',
    });
  });
});

describe('evaluateFeatureFlag · precedencia con role_modes', () => {
  it('role_mode none bloquea siempre (incluso con override true, admin o beta tester)', () => {
    expect(evaluateFeatureFlag(allNoneConfig, { role: 'profesor', isAdmin: true, isBetaTester: true, userOverride: true })).toBe(false);
    expect(
      evaluateFeatureFlag(
        { roleModes: { profesor: 'selected', academia: 'selected', alumno: 'none' }, adminsAutoEnabled: true, betaTestersAutoEnabled: true },
        { role: 'alumno', isAdmin: true, isBetaTester: true, userOverride: true },
      ),
    ).toBe(false);
    expect(evaluateFeatureFlag(bookingsConfig, { role: null, isAdmin: true, userOverride: true })).toBe(false);
    expect(evaluateFeatureFlag(null, { role: 'profesor', isAdmin: true, userOverride: true })).toBe(false);
  });

  it('override explícito (true/false) tiene prioridad sobre all, admin y beta tester cuando el rol no es none', () => {
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'alumno', userOverride: false })).toBe(false);
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'profesor', isAdmin: true, userOverride: false })).toBe(false);
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'profesor', isBetaTester: true, userOverride: false })).toBe(false);
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'profesor', isAdmin: false, userOverride: true })).toBe(true);
  });

  it('role_mode all habilita a todos los usuarios de ese rol sin override', () => {
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'alumno', isAdmin: false, isBetaTester: false })).toBe(true);
  });

  it('role_mode selected habilita a admins y beta testers solo si su respectivo switch está activo', () => {
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'profesor', isAdmin: true })).toBe(true);
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'academia', isBetaTester: true })).toBe(true);
    expect(evaluateFeatureFlag(bookingsConfig, { role: 'profesor', isAdmin: false, isBetaTester: false })).toBe(false);

    expect(
      evaluateFeatureFlag({ ...bookingsConfig, adminsAutoEnabled: false }, { role: 'profesor', isAdmin: true }),
    ).toBe(false);
    expect(
      evaluateFeatureFlag({ ...bookingsConfig, betaTestersAutoEnabled: false }, { role: 'profesor', isBetaTester: true }),
    ).toBe(false);
  });
});
