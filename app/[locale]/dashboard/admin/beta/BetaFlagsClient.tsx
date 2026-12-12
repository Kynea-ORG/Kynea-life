'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import {
  Search,
  FlaskConical,
  ShieldCheck,
  Users,
  UserCog,
  Loader2,
  X,
  RotateCcw,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import SmartImage from '@/components/SmartImage';
import {
  ALL_FEATURE_FLAG_ROLES,
  deriveStatusFromRoleModes,
  evaluateFeatureFlag,
  getActiveRolesFromRoleModes,
  isFeatureFlagRole,
  type FeatureFlagKey,
  type FeatureFlagRole,
  type FeatureFlagStatus,
  type RoleAccessMode,
  type RoleAccessModes,
} from '@/lib/flags/registry';
import {
  listUsersForBulkFlagAction,
  previewBookingsRevocation,
  previewRoleBookingsRevocation,
  revokeBookingsAccess,
  revokeRoleBookingsAccess,
  searchBetaTesters,
  searchUsersForFlag,
  setBetaTester,
  setUserFeatureFlag,
  updateFeatureFlagConfig,
} from '@/lib/admin/flagActions';
import {
  fetchBetaTesterSnapshot,
  fetchFlagRowSnapshot,
  fetchUserOverrideSnapshot,
} from '@/lib/admin/flagConcurrency';
import type {
  AdminBetaTesterRow,
  AdminBetaTestersPage,
  AdminFeatureFlagItem,
  AdminFlagRoleFilter,
  AdminFlagUserRow,
  AdminFlagUsersPage,
  BookingsCreatorRole,
  BookingsRevocationPreview,
  RoleBookingsRevocationPreview,
} from '@/lib/admin/flagTypes';

const STATUS_BADGE: Record<
  FeatureFlagStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  off: {
    label: 'Apagado',
    badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-200',
    dotClass: 'bg-neutral-400',
  },
  beta: {
    label: 'Solo beta',
    badgeClass: 'bg-amber-bg text-amber-text border-amber/40',
    dotClass: 'bg-amber',
  },
  global: {
    label: 'Global',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
};

const ROLE_MODE_OPTIONS: { value: RoleAccessMode; label: string }[] = [
  { value: 'none', label: 'Ninguno' },
  { value: 'selected', label: 'Solo elegidos' },
  { value: 'all', label: 'Todos' },
];

const ROLE_BADGE: Record<string, string> = {
  profesor: 'bg-neutral-100 text-neutral-700',
  academia: 'bg-pink-50 text-pink-700',
  alumno: 'bg-blue-pastel-bg text-blue-pastel-text',
};

type FlagConfigField = 'roleModes' | 'adminsAutoEnabled' | 'betaTestersAutoEnabled';

/** Identificador de un switch concreto; cada uno tiene su propio pendiente/error. */
function flagFieldId(key: FeatureFlagKey, field: FlagConfigField, role?: FeatureFlagRole): string {
  return role ? `${key}:${field}:${role}` : `${key}:${field}`;
}

function userOverrideRowId(key: FeatureFlagKey, userId: string): string {
  return `${key}:${userId}`;
}

type UserOverrideTarget = {
  id: string;
  role: string | null;
  isAdmin: boolean;
  isBetaTester: boolean;
  overrideEnabled: boolean | null;
  overrideUpdatedAt?: string | null;
};

/** Aplica solo el campo cambiado; el resto de campos del flag se mantiene intacto. */
function applyFlagFieldOptimistic(
  flag: AdminFeatureFlagItem,
  field: FlagConfigField,
  value: boolean | RoleAccessMode,
  role?: FeatureFlagRole,
): AdminFeatureFlagItem {
  if (field === 'roleModes') {
    const nextRoleModes: RoleAccessModes = {
      ...flag.roleModes,
      [role as FeatureFlagRole]: value as RoleAccessMode,
    };
    return {
      ...flag,
      roleModes: nextRoleModes,
      status: deriveStatusFromRoleModes(nextRoleModes),
      allowedRoles: getActiveRolesFromRoleModes(nextRoleModes),
    };
  }

  return { ...flag, [field]: value as boolean };
}

function recomputeEffective(
  flag: Pick<
    AdminFeatureFlagItem,
    'roleModes' | 'adminsAutoEnabled' | 'betaTestersAutoEnabled'
  >,
  user: Pick<AdminFlagUserRow, 'role' | 'isAdmin' | 'isBetaTester'>,
  nextOverride: boolean | null,
): boolean {
  return evaluateFeatureFlag(
    {
      roleModes: flag.roleModes,
      adminsAutoEnabled: flag.adminsAutoEnabled,
      betaTestersAutoEnabled: flag.betaTestersAutoEnabled,
    },
    {
      role: user.role,
      isAdmin: user.isAdmin,
      isBetaTester: user.isBetaTester,
      userOverride: nextOverride,
    },
  );
}

/**
 * Calcula el override mínimo necesario para llevar a un usuario al estado deseado:
 * si el valor heredado (sin override) ya coincide con `desired`, limpia la fila (`null`)
 * para no acumular overrides redundantes.
 */
function resolveNextOverride(
  flag: Pick<
    AdminFeatureFlagItem,
    'roleModes' | 'adminsAutoEnabled' | 'betaTestersAutoEnabled'
  >,
  user: Pick<AdminFlagUserRow, 'role' | 'isAdmin' | 'isBetaTester'>,
  desired: boolean,
): boolean | null {
  const inherited = recomputeEffective(flag, user, null);
  return inherited === desired ? null : desired;
}

function getSelectedRoles(roleModes: RoleAccessModes): FeatureFlagRole[] {
  return ALL_FEATURE_FLAG_ROLES.filter((role) => roleModes[role] === 'selected');
}

function isCreatorRole(role: string | null | undefined): role is BookingsCreatorRole {
  return role === 'profesor' || role === 'academia';
}

type RevokeDialogState =
  | {
      kind: 'user';
      user: {
        id: string;
        name: string | null;
        email: string | null;
        role: BookingsCreatorRole;
      };
      removeBetaTester: boolean;
      preview: BookingsRevocationPreview;
    }
  | {
      kind: 'role';
      role: BookingsCreatorRole;
      setRoleModeNone: boolean;
      preview: RoleBookingsRevocationPreview;
    };

export default function BetaFlagsClient({
  initialFlags,
  initialSelectedKey,
  initialUsersPage,
  initialBetaTestersPage = { users: [], total: 0, page: 1, totalPages: 1 },
  initialBetaTestersCount = 0,
  migrationPending = false,
  betaTestersMigrationPending = false,
  roleModesMigrationPending = false,
}: {
  initialFlags: AdminFeatureFlagItem[];
  initialSelectedKey: FeatureFlagKey;
  initialUsersPage: AdminFlagUsersPage;
  initialBetaTestersPage?: AdminBetaTestersPage;
  initialBetaTestersCount?: number;
  migrationPending?: boolean;
  betaTestersMigrationPending?: boolean;
  roleModesMigrationPending?: boolean;
}) {
  const t = useTranslations('dashboard.beta');
  // Las cadenas del registry son el fallback: si falta una traducción, la consola sigue mostrando
  // exactamente el texto del catálogo en vez de una clave.
  const flagName = (flag: Pick<AdminFeatureFlagItem, 'key' | 'name'>) =>
    t(`flags.${flag.key}.name`, { defaultValue: flag.name });
  const flagDescription = (flag: Pick<AdminFeatureFlagItem, 'key' | 'description'>) =>
    t(`flags.${flag.key}.description`, { defaultValue: flag.description });
  const flagTag = (flag: Pick<AdminFeatureFlagItem, 'key'>, index: number, fallback: string) =>
    t(`flags.${flag.key}.tags.${index}`, { defaultValue: fallback });
  const [activeTab, setActiveTab] = useState<'features' | 'testers'>('features');

  // Estado guardado (fuente de verdad sincronizada con servidor)
  const [savedFlags, setSavedFlags] = useState<AdminFeatureFlagItem[]>(initialFlags);
  const [selectedKey, setSelectedKey] = useState<FeatureFlagKey>(initialSelectedKey);
  const [savedUsersPage, setSavedUsersPage] = useState<AdminFlagUsersPage>(initialUsersPage);
  const [savedBetaTestersPage, setSavedBetaTestersPage] =
    useState<AdminBetaTestersPage>(initialBetaTestersPage);
  const [savedBetaTestersCount, setSavedBetaTestersCount] =
    useState<number>(initialBetaTestersCount);

  const router = useRouter();

  // Estado guardado (fuente de verdad sincronizada con servidor)
  const [knownUserOverrides, setKnownUserOverrides] = useState<
    Partial<Record<FeatureFlagKey, Record<string, boolean | null>>>
  >(() => ({
    [initialSelectedKey]: Object.fromEntries(
      initialUsersPage.users.map((u) => [u.id, u.overrideEnabled]),
    ),
  }));
  const [knownBetaTesters, setKnownBetaTesters] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(initialBetaTestersPage.users.map((u) => [u.id, u.isBetaTester])),
  );

  // Guardado inmediato por switch: pendientes y errores por fila.
  const [pendingFlagFields, setPendingFlagFields] = useState<Record<string, boolean>>({});
  const [flagFieldErrors, setFlagFieldErrors] = useState<Record<string, string>>({});
  const [pendingUserRows, setPendingUserRows] = useState<Record<string, boolean>>({});
  const [userRowErrors, setUserRowErrors] = useState<Record<string, string>>({});
  const [pendingTesterRows, setPendingTesterRows] = useState<Record<string, boolean>>({});
  const [testerRowErrors, setTesterRowErrors] = useState<Record<string, string>>({});
  // Refs para que la sincronización tras router.refresh() no pise filas con guardado en vuelo.
  const pendingFlagKeysRef = useRef<Set<FeatureFlagKey>>(new Set());
  const pendingUserIdsRef = useRef<Set<string>>(new Set());
  const pendingTesterIdsRef = useRef<Set<string>>(new Set());

  // Controles de búsqueda en modal de Features (solo roles en 'Solo elegidos')
  const initialFlagItem =
    initialFlags.find((f) => f.key === initialSelectedKey) ?? initialFlags[0];
  const initialSelectedRoles = initialFlagItem
    ? getSelectedRoles(initialFlagItem.roleModes)
    : (['profesor', 'academia'] as FeatureFlagRole[]);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<FeatureFlagRole>(
    initialSelectedRoles[0] ?? 'profesor',
  );
  const [onlyOverrides, setOnlyOverrides] = useState(false);
  const [isSearching, startSearchTransition] = useTransition();
  const [bulkLoading, setBulkLoading] = useState(false);

  // Controles de búsqueda en pestaña Beta testers
  const [testerSearchInput, setTesterSearchInput] = useState('');
  const [appliedTesterSearch, setAppliedTesterSearch] = useState('');
  const [testerRoleFilter, setTesterRoleFilter] = useState<FeatureFlagRole | 'all'>('all');
  const [onlyBetaTesters, setOnlyBetaTesters] = useState(false);
  const [isSearchingTesters, startTesterSearchTransition] = useTransition();

  // Feedback de guardado / errores de operaciones no ligadas a una fila y modal
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testerError, setTesterError] = useState<string | null>(null);
  const [usersModalOpen, setUsersModalOpen] = useState(false);

  // Estado de previsualización / confirmación / revocación transaccional (KYN-10)
  const [revokeDialog, setRevokeDialog] = useState<RevokeDialogState | null>(null);
  const [previewingUserIds, setPreviewingUserIds] = useState<Record<string, boolean>>({});
  const [revokingUserIds, setRevokingUserIds] = useState<Record<string, boolean>>({});
  const [previewingRole, setPreviewingRole] = useState<BookingsCreatorRole | null>(null);
  const [revokingRole, setRevokingRole] = useState<BookingsCreatorRole | null>(null);

  useEffect(() => {
    if (!usersModalOpen && !revokeDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (revokeDialog) {
        setRevokeDialog(null);
      } else if (usersModalOpen) {
        setUsersModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [usersModalOpen, revokeDialog]);

  useEffect(() => {
    if (!saveMessage) return;
    const timer = setTimeout(() => setSaveMessage(null), 3000);
    return () => clearTimeout(timer);
  }, [saveMessage]);

  // router.refresh() solo debe reemplazar las filas sin guardado en vuelo: así un
  // conflicto no pisa cambios de otras filas que todavía se están persistiendo.
  const [prevInitialFlags, setPrevInitialFlags] = useState(initialFlags);
  if (initialFlags !== prevInitialFlags) {
    setPrevInitialFlags(initialFlags);
    setSavedFlags((prev) =>
      prev.map((local) => {
        if (pendingFlagKeysRef.current.has(local.key)) return local;
        return initialFlags.find((f) => f.key === local.key) ?? local;
      }),
    );
  }

  const effectiveFlags = savedFlags;
  const currentFlag = effectiveFlags.find((f) => f.key === selectedKey) ?? effectiveFlags[0];

  // Respeta el orden global devuelto por PostgreSQL sin reordenar en cliente.
  const effectiveUsers = useMemo<AdminFlagUserRow[]>(() => {
    if (!currentFlag) return savedUsersPage.users;
    return savedUsersPage.users.map((u) => ({
      ...u,
      effectiveEnabled: recomputeEffective(currentFlag, u, u.overrideEnabled),
    }));
  }, [currentFlag, savedUsersPage.users]);

  const effectiveBetaTesters = savedBetaTestersPage.users;
  const effectiveBetaTestersCount = savedBetaTestersCount;

  // El bloqueo es por flag, no global: mientras se persiste un campo, el resto de
  // flags, overrides y beta testers siguen operativos. Serializar el mismo flag evita
  // que dos merges concurrentes de campos distintos se pisen entre sí.
  const isFlagLocked = (key: FeatureFlagKey) =>
    Object.entries(pendingFlagFields).some(([id, pending]) => pending && id.startsWith(`${key}:`));

  const isUserRowPending = (key: FeatureFlagKey, userId: string) =>
    Boolean(pendingUserRows[userOverrideRowId(key, userId)]);

  const isTesterRowPending = (userId: string) => Boolean(pendingTesterRows[userId]);

  const clearUserRowError = (id: string) =>
    setUserRowErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });

  const clearTesterRowError = (id: string) =>
    setTesterRowErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });

  const clearFlagFieldError = (id: string) =>
    setFlagFieldErrors((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });

  const finishFlagField = (key: FeatureFlagKey, fieldId: string) => {
    pendingFlagKeysRef.current.delete(key);
    setPendingFlagFields((prev) => {
      if (!(fieldId in prev)) return prev;
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
  };

  /**
   * Guarda un único campo del flag.
   *
   * Concurrencia: antes de escribir se relee la fila y se compara el valor del campo
   * contra el baseline del cliente (usando también `updated_at` como referencia). Si otra
   * persona cambió ese mismo campo, no se escribe: se revierte el optimista, se avisa y
   * se recarga el flag con router.refresh(). Los campos que no tocamos se envían con el
   * valor fresco leído, de modo que tampoco pisamos cambios ajenos en otros switches.
   */
  const saveFlagField = async (
    flag: AdminFeatureFlagItem,
    field: FlagConfigField,
    value: boolean | RoleAccessMode,
    role?: FeatureFlagRole,
  ) => {
    const fieldId = flagFieldId(flag.key, field, role);
    if (pendingFlagKeysRef.current.has(flag.key)) return;

    const baseline = flag;
    pendingFlagKeysRef.current.add(flag.key);
    setPendingFlagFields((prev) => ({ ...prev, [fieldId]: true }));
    clearFlagFieldError(fieldId);
    setSaveMessage(null);
    setError(null);

    // Optimista: el switch responde al instante.
    setSavedFlags((prev) =>
      prev.map((f) => (f.key === flag.key ? applyFlagFieldOptimistic(f, field, value, role) : f)),
    );

    try {
      const snapshot = await fetchFlagRowSnapshot(flag.key);
      if (!snapshot.ok) throw new Error(snapshot.error);
      const fresh = snapshot.data;

      const valueChanged =
        field === 'roleModes'
          ? fresh.roleModes[role as FeatureFlagRole] !== baseline.roleModes[role as FeatureFlagRole]
          : fresh[field] !== baseline[field];
      const versionChanged = fresh.updatedAt !== baseline.updatedAt;

      if (versionChanged && valueChanged) {
        // Otra persona cambió este mismo campo mientras editábamos.
        setSavedFlags((prev) => prev.map((f) => (f.key === flag.key ? baseline : f)));
        setFlagFieldErrors((prev) => ({ ...prev, [fieldId]: t('conflictReloaded') }));
        setSaveMessage(t('conflictReloaded'));
        finishFlagField(flag.key, fieldId);
        router.refresh();
        return;
      }

      const nextRoleModes: RoleAccessModes =
        field === 'roleModes'
          ? { ...fresh.roleModes, [role as FeatureFlagRole]: value as RoleAccessMode }
          : fresh.roleModes;
      const nextAdmins =
        field === 'adminsAutoEnabled' ? (value as boolean) : fresh.adminsAutoEnabled;
      const nextBetaAuto =
        field === 'betaTestersAutoEnabled'
          ? (value as boolean)
          : fresh.betaTestersAutoEnabled;

      const res = await updateFeatureFlagConfig({
        key: flag.key,
        roleModes: nextRoleModes,
        adminsAutoEnabled: nextAdmins,
        betaTestersAutoEnabled: nextBetaAuto,
      });
      if (!res.ok) throw new Error(res.error);

      setSavedFlags((prev) =>
        prev.map((f) =>
          f.key === flag.key
            ? {
                ...f,
                roleModes: nextRoleModes,
                adminsAutoEnabled: nextAdmins,
                betaTestersAutoEnabled: nextBetaAuto,
                status: deriveStatusFromRoleModes(nextRoleModes),
                allowedRoles: getActiveRolesFromRoleModes(nextRoleModes),
              }
            : f,
        ),
      );
    } catch (err) {
      // Rollback: solo esta fila vuelve a su estado anterior.
      setSavedFlags((prev) => prev.map((f) => (f.key === flag.key ? baseline : f)));
      setFlagFieldErrors((prev) => ({
        ...prev,
        [fieldId]:
          err instanceof Error && err.message ? err.message : t('saveConfigError'),
      }));
    } finally {
      finishFlagField(flag.key, fieldId);
    }
  };

  /**
   * Guarda el override de un único usuario. Un fallo revierte solo su fila.
   * Se usa tanto para el switch individual como para "Seleccionar/Quitar todos".
   */
  const saveUserOverride = async (
    target: UserOverrideTarget,
    nextOverride: boolean | null,
  ) => {
    if (!currentFlag) return;
    const flagKey = currentFlag.key;
    const rowId = userOverrideRowId(flagKey, target.id);
    if (pendingUserIdsRef.current.has(rowId)) return;

    const baselineRow = savedUsersPage.users.find((u) => u.id === target.id) ?? null;
    const baselineOverride = target.overrideEnabled;
    const deltaActive =
      (nextOverride === true ? 1 : 0) - (baselineOverride === true ? 1 : 0);
    const deltaBlocked =
      (nextOverride === false ? 1 : 0) - (baselineOverride === false ? 1 : 0);

    pendingUserIdsRef.current.add(rowId);
    setPendingUserRows((prev) => ({ ...prev, [rowId]: true }));
    clearUserRowError(rowId);
    setSaveMessage(null);

    // Optimista: solo esta fila.
    setSavedUsersPage((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === target.id
          ? {
              ...u,
              overrideEnabled: nextOverride,
              overrideNote: null,
              effectiveEnabled: recomputeEffective(currentFlag, u, nextOverride),
            }
          : u,
      ),
    }));
    setSavedFlags((prev) =>
      prev.map((f) =>
        f.key === flagKey
          ? {
              ...f,
              activeOverridesCount: Math.max(0, f.activeOverridesCount + deltaActive),
              blockedOverridesCount: Math.max(0, f.blockedOverridesCount + deltaBlocked),
            }
          : f,
      ),
    );

    const rollback = () => {
      setSavedFlags((prev) =>
        prev.map((f) =>
          f.key === flagKey
            ? {
                ...f,
                activeOverridesCount: Math.max(0, f.activeOverridesCount - deltaActive),
                blockedOverridesCount: Math.max(0, f.blockedOverridesCount - deltaBlocked),
              }
            : f,
        ),
      );
      if (baselineRow) {
        setSavedUsersPage((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === target.id ? baselineRow : u)),
        }));
      }
    };

    try {
      const snapshot = await fetchUserOverrideSnapshot(flagKey, target.id);
      if (!snapshot.ok) throw new Error(snapshot.error);
      const fresh = snapshot.data;

      const baselineHasOverride = baselineOverride !== null;
      const valueChanged =
        fresh.hasOverride !== baselineHasOverride || fresh.enabled !== baselineOverride;
      const versionChanged = fresh.updatedAt !== (target.overrideUpdatedAt ?? null);

      if (versionChanged && valueChanged) {
        rollback();
        setUserRowErrors((prev) => ({ ...prev, [rowId]: t('conflictReloaded') }));
        setSaveMessage(t('conflictReloaded'));
        pendingUserIdsRef.current.delete(rowId);
        setPendingUserRows((prev) => {
          const next = { ...prev };
          delete next[rowId];
          return next;
        });
        // Refetch dirigido de la página visible; conserva filas con guardado en vuelo.
        loadUsers({ key: flagKey, page: savedUsersPage.page });
        return;
      }

      const res = await setUserFeatureFlag({
        key: flagKey,
        userId: target.id,
        enabled: nextOverride,
        note: null,
      });
      if (!res.ok) throw new Error(res.error);

      setKnownUserOverrides((prev) => ({
        ...prev,
        [flagKey]: { ...(prev[flagKey] ?? {}), [target.id]: nextOverride },
      }));
    } catch (err) {
      rollback();
      setUserRowErrors((prev) => ({
        ...prev,
        [rowId]:
          err instanceof Error && err.message ? err.message : t('saveOverrideError'),
      }));
    } finally {
      pendingUserIdsRef.current.delete(rowId);
      setPendingUserRows((prev) => {
        if (!(rowId in prev)) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }
  };

  /** Guarda la pertenencia al grupo beta de un único usuario, con rollback por fila. */
  const saveBetaTester = async (
    target: Pick<AdminBetaTesterRow, 'id' | 'isBetaTester'>,
    nextEnabled: boolean,
  ) => {
    const rowId = target.id;
    if (pendingTesterIdsRef.current.has(rowId)) return;

    const baseline = target.isBetaTester;
    const baselineTesterRow =
      savedBetaTestersPage.users.find((u) => u.id === target.id) ?? null;
    const baselineUserRow = savedUsersPage.users.find((u) => u.id === target.id) ?? null;
    const delta = (nextEnabled ? 1 : 0) - (baseline ? 1 : 0);

    pendingTesterIdsRef.current.add(rowId);
    setPendingTesterRows((prev) => ({ ...prev, [rowId]: true }));
    clearTesterRowError(rowId);
    setSaveMessage(null);

    setSavedBetaTestersCount((c) => Math.max(0, c + delta));
    setSavedBetaTestersPage((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.id === target.id ? { ...u, isBetaTester: nextEnabled } : u)),
    }));
    setSavedUsersPage((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === target.id ? { ...u, isBetaTester: nextEnabled } : u,
      ),
    }));

    const rollback = () => {
      setSavedBetaTestersCount((c) => Math.max(0, c - delta));
      if (baselineTesterRow) {
        setSavedBetaTestersPage((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === target.id ? baselineTesterRow : u)),
        }));
      }
      if (baselineUserRow) {
        setSavedUsersPage((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === target.id ? baselineUserRow : u)),
        }));
      }
    };

    try {
      const snapshot = await fetchBetaTesterSnapshot(target.id);
      if (!snapshot.ok) throw new Error(snapshot.error);

      if (snapshot.data.isBetaTester !== baseline) {
        rollback();
        setTesterRowErrors((prev) => ({ ...prev, [rowId]: t('conflictReloaded') }));
        setSaveMessage(t('conflictReloaded'));
        pendingTesterIdsRef.current.delete(rowId);
        setPendingTesterRows((prev) => {
          const next = { ...prev };
          delete next[rowId];
          return next;
        });
        loadBetaTesters({ page: savedBetaTestersPage.page });
        return;
      }

      const res = await setBetaTester({
        userId: target.id,
        enabled: nextEnabled,
        note: null,
      });
      if (!res.ok) throw new Error(res.error);

      setKnownBetaTesters((prev) => ({ ...prev, [target.id]: nextEnabled }));
    } catch (err) {
      rollback();
      setTesterRowErrors((prev) => ({
        ...prev,
        [rowId]: err instanceof Error && err.message ? err.message : t('saveTesterError'),
      }));
    } finally {
      pendingTesterIdsRef.current.delete(rowId);
      setPendingTesterRows((prev) => {
        if (!(rowId in prev)) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }
  };

  const savedBookingsFlag = savedFlags.find((f) => f.key === 'bookings');

  const openUserRevokeFlow = async (
    user: { id: string; name: string | null; email: string | null; role: BookingsCreatorRole },
    removeBetaTester: boolean,
  ) => {
    if (previewingUserIds[user.id] || revokingUserIds[user.id]) return;

    setPreviewingUserIds((prev) => ({ ...prev, [user.id]: true }));
    setError(null);
    setTesterError(null);
    setSaveMessage(null);

    try {
      const res = await previewBookingsRevocation({ userId: user.id });
      if (!res.ok) {
        if (removeBetaTester) setTesterError(res.error);
        else setError(res.error);
        return;
      }

      if (
        removeBetaTester &&
        !res.data.hasAccess &&
        res.data.classesCount === 0 &&
        res.data.bookingsCount === 0
      ) {
        // Sin impacto transaccional: quitar del grupo beta es un guardado directo.
        void saveBetaTester(
          { id: user.id, isBetaTester: knownBetaTesters[user.id] ?? true },
          false,
        );
        return;
      }

      setRevokeDialog({
        kind: 'user',
        user,
        removeBetaTester,
        preview: res.data,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('revokePreviewError');
      if (removeBetaTester) setTesterError(msg);
      else setError(msg);
    } finally {
      setPreviewingUserIds((prev) => {
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
    }
  };

  const openRoleRevokeFlow = async (role: BookingsCreatorRole, setRoleModeNone: boolean) => {
    if (
      previewingRole ||
      revokingRole ||
      migrationPending ||
      pendingFlagKeysRef.current.has('bookings')
    ) {
      return;
    }

    setPreviewingRole(role);
    setError(null);
    setSaveMessage(null);

    try {
      const res = await previewRoleBookingsRevocation({ role });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setRevokeDialog({
        kind: 'role',
        role,
        setRoleModeNone,
        preview: res.data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('revokePreviewError'));
    } finally {
      setPreviewingRole(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeDialog) return;

    if (revokeDialog.kind === 'user') {
      const { user, removeBetaTester } = revokeDialog;
      setRevokeDialog(null);
      setRevokingUserIds((prev) => ({ ...prev, [user.id]: true }));
      setError(null);
      setTesterError(null);
      setSaveMessage(null);

      try {
        const res = await revokeBookingsAccess({ userId: user.id, removeBetaTester });
        if (!res.ok) {
          if (removeBetaTester) setTesterError(res.error);
          else setError(res.error);
          return;
        }

        const data = res.data;
        const prevOverride = knownUserOverrides.bookings?.[user.id] ?? null;
        const deltaActive = (data.overrideEnabled === true ? 1 : 0) - (prevOverride === true ? 1 : 0);
        const deltaBlocked = (data.overrideEnabled === false ? 1 : 0) - (prevOverride === false ? 1 : 0);

        setSavedFlags((prev) =>
          prev.map((flag) =>
            flag.key === 'bookings'
              ? {
                  ...flag,
                  activeOverridesCount: Math.max(0, flag.activeOverridesCount + deltaActive),
                  blockedOverridesCount: Math.max(0, flag.blockedOverridesCount + deltaBlocked),
                }
              : flag,
          ),
        );

        setKnownUserOverrides((prev) => ({
          ...prev,
          bookings: {
            ...(prev.bookings ?? {}),
            [user.id]: data.overrideEnabled,
          },
        }));

        setSavedUsersPage((prev) => ({
          ...prev,
          users: prev.users.map((row) =>
            row.id === user.id
              ? {
                  ...row,
                  isBetaTester: data.isBetaTester,
                  overrideEnabled: data.overrideEnabled,
                  overrideNote: data.overrideEnabled === false ? 'access_revoked' : null,
                  effectiveEnabled: data.effectiveEnabled,
                }
              : row,
          ),
        }));

        if (removeBetaTester) {
          const prevTester = knownBetaTesters[user.id] ?? false;
          const deltaTester = (data.isBetaTester ? 1 : 0) - (prevTester ? 1 : 0);
          setSavedBetaTestersCount((c) => Math.max(0, c + deltaTester));
          setKnownBetaTesters((prev) => ({ ...prev, [user.id]: data.isBetaTester }));
          setSavedBetaTestersPage((prev) => ({
            ...prev,
            users: prev.users.map((row) =>
              row.id === user.id ? { ...row, isBetaTester: data.isBetaTester, betaNote: null } : row,
            ),
          }));
        }

        setSaveMessage(
          t('revokeSuccess', {
            classes: data.classesDisabled,
            bookings: data.bookingsCancelled,
          }),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : t('revokeError');
        if (removeBetaTester) setTesterError(msg);
        else setError(msg);
      } finally {
        setRevokingUserIds((prev) => {
          const next = { ...prev };
          delete next[user.id];
          return next;
        });
      }
      return;
    }

    // Revocación masiva por rol ('profesor' | 'academia')
    const { role, setRoleModeNone, preview } = revokeDialog;
    if (!preview.bulkAllowed) {
      setRevokeDialog(null);
      return;
    }

    setRevokeDialog(null);
    setRevokingRole(role);
    setError(null);
    setSaveMessage(null);

    try {
      const res = await revokeRoleBookingsAccess({
        role,
        setRoleModeNone,
        adminsAutoEnabled: currentFlag?.adminsAutoEnabled,
        betaTestersAutoEnabled: currentFlag?.betaTestersAutoEnabled,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }

      const data = res.data;
      if (setRoleModeNone) {
        const nextRoleModes: RoleAccessModes = {
          ...(savedBookingsFlag?.roleModes ?? { profesor: 'none', academia: 'none', alumno: 'none' }),
          [role]: 'none',
        };
        // Actualización funcional: conserva los contadores que otro switch haya
        // podido actualizar mientras la revocación estaba en vuelo.
        setSavedFlags((prev) =>
          prev.map((flag) =>
            flag.key === 'bookings'
              ? {
                  ...flag,
                  roleModes: nextRoleModes,
                  status: deriveStatusFromRoleModes(nextRoleModes),
                  allowedRoles: getActiveRolesFromRoleModes(nextRoleModes),
                }
              : flag,
          ),
        );

        if (getSelectedRoles(nextRoleModes).length === 0) {
          setUsersModalOpen(false);
        }
      }

      setSavedUsersPage((prev) => ({
        ...prev,
        users: prev.users.map((u) => {
          if (u.role !== role) return u;
          const nextOverride = setRoleModeNone
            ? u.overrideEnabled === true
              ? null
              : u.overrideEnabled
            : u.overrideEnabled === true
              ? null
              : u.isAdmin || u.isBetaTester
                ? false
                : u.overrideEnabled;
          return {
            ...u,
            overrideEnabled: nextOverride,
            effectiveEnabled: false,
          };
        }),
      }));

      setKnownUserOverrides((prev) => {
        const currentKnown = { ...(prev.bookings ?? {}) };
        for (const u of savedUsersPage.users) {
          if (u.role !== role) continue;
          if (setRoleModeNone) {
            if (currentKnown[u.id] === true) currentKnown[u.id] = null;
          } else if (u.overrideEnabled === true) {
            currentKnown[u.id] = null;
          } else if (u.isAdmin || u.isBetaTester) {
            currentKnown[u.id] = false;
          }
        }
        return { ...prev, bookings: currentKnown };
      });

      setSaveMessage(
        t('revokeRoleSuccess', {
          role: t(`rolesPlural.${role}`),
          users: data.usersRevoked,
          classes: data.classesDisabled,
          bookings: data.bookingsCancelled,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t('revokeError'));
    } finally {
      setRevokingRole(null);
    }
  };

  const handleSetRoleMode = (role: FeatureFlagRole, mode: RoleAccessMode) => {
    // KYN-10: en `bookings`, apagar profesor/academia NO es un guardado directo.
    // Debe seguir yendo por el flujo transaccional de revocación; no lo conviertas
    // en un saveFlagField ni elimines este branch.
    if (
      currentFlag?.key === 'bookings' &&
      isCreatorRole(role) &&
      mode === 'none' &&
      savedBookingsFlag &&
      savedBookingsFlag.roleModes[role] !== 'none'
    ) {
      void openRoleRevokeFlow(role, true);
      return;
    }

    if (!currentFlag || migrationPending || roleModesMigrationPending) return;
    if (isFlagLocked(currentFlag.key)) return;
    if (currentFlag.roleModes[role] === mode) return;

    void saveFlagField(currentFlag, 'roleModes', mode, role);
  };

  const handleToggleAdminsAuto = () => {
    if (!currentFlag || migrationPending || isFlagLocked(currentFlag.key)) return;
    void saveFlagField(currentFlag, 'adminsAutoEnabled', !currentFlag.adminsAutoEnabled);
  };

  const handleToggleBetaTestersAuto = () => {
    if (
      !currentFlag ||
      migrationPending ||
      betaTestersMigrationPending ||
      isFlagLocked(currentFlag.key)
    ) {
      return;
    }
    void saveFlagField(currentFlag, 'betaTestersAutoEnabled', !currentFlag.betaTestersAutoEnabled);
  };

  const handleToggleUser = (user: AdminFlagUserRow) => {
    if (!currentFlag || migrationPending) return;
    const flagKey = currentFlag.key;
    if (isUserRowPending(flagKey, user.id)) return;

    const desired = !user.effectiveEnabled;
    const savedRow = savedUsersPage.users.find((row) => row.id === user.id);
    const target = savedRow ?? user;

    if (
      flagKey === 'bookings' &&
      !desired &&
      isCreatorRole(user.role) &&
      savedRow?.effectiveEnabled === true
    ) {
      void openUserRevokeFlow(
        { id: user.id, name: user.name, email: user.email, role: user.role },
        false,
      );
      return;
    }

    const nextOverride = resolveNextOverride(currentFlag, user, desired);
    void saveUserOverride(target, nextOverride);
  };

  const handleResetUserOverride = (user: AdminFlagUserRow) => {
    if (!currentFlag || migrationPending) return;
    const flagKey = currentFlag.key;
    if (isUserRowPending(flagKey, user.id)) return;

    const savedRow = savedUsersPage.users.find((row) => row.id === user.id);
    const target = savedRow ?? user;
    const nextEffective = recomputeEffective(currentFlag, user, null);

    if (
      flagKey === 'bookings' &&
      !nextEffective &&
      isCreatorRole(user.role) &&
      savedRow?.effectiveEnabled === true
    ) {
      void openUserRevokeFlow(
        { id: user.id, name: user.name, email: user.email, role: user.role },
        false,
      );
      return;
    }

    void saveUserOverride(target, null);
  };

  const handleToggleBetaTester = (tester: AdminBetaTesterRow) => {
    if (betaTestersMigrationPending || isTesterRowPending(tester.id)) return;
    const target = savedBetaTestersPage.users.find((row) => row.id === tester.id) ?? tester;
    const nextEnabled = !target.isBetaTester;

    // KYN-10: quitar del grupo a un creador que hereda acceso a reservas también
    // pasa por la revocación transaccional; no es un guardado directo.
    if (
      !nextEnabled &&
      isCreatorRole(target.role) &&
      knownBetaTesters[target.id] === true &&
      savedBookingsFlag &&
      savedBookingsFlag.roleModes[target.role] === 'selected' &&
      savedBookingsFlag.betaTestersAutoEnabled &&
      !(savedBookingsFlag.adminsAutoEnabled && target.isAdmin)
    ) {
      void openUserRevokeFlow(
        { id: target.id, name: target.name, email: target.email, role: target.role },
        true,
      );
      return;
    }

    void saveBetaTester(target, nextEnabled);
  };

  // ── Búsquedas y paginación (solo lectura) ──────────────────────────────────

  const loadUsers = (params: {
    key?: FeatureFlagKey;
    search?: string;
    role?: AdminFlagRoleFilter;
    onlyOverrides?: boolean;
    page?: number;
  }) => {
    const nextKey = params.key ?? selectedKey;
    const nextSearch = params.search ?? appliedSearch;
    const nextRole = params.role ?? roleFilter;
    const nextOnlyOverrides = params.onlyOverrides ?? onlyOverrides;
    const nextPage = params.page ?? 1;

    setError(null);
    startSearchTransition(async () => {
      try {
        const res = await searchUsersForFlag({
          key: nextKey,
          search: nextSearch,
          role: nextRole,
          onlyOverrides: nextOnlyOverrides,
          page: nextPage,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        // Refetch dirigido: conserva las filas con guardado en vuelo para no pisarlas.
        setSavedUsersPage((prev) => {
          const pending = pendingUserIdsRef.current;
          if (pending.size === 0) return res.data;
          return {
            ...res.data,
            users: res.data.users.map((row) => {
              const rowId = userOverrideRowId(nextKey, row.id);
              if (!pending.has(rowId)) return row;
              return prev.users.find((local) => local.id === row.id) ?? row;
            }),
          };
        });
        setKnownUserOverrides((prev) => ({
          ...prev,
          [nextKey]: {
            ...(prev[nextKey] ?? {}),
            ...Object.fromEntries(res.data.users.map((u) => [u.id, u.overrideEnabled])),
          },
        }));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cargar usuarios.');
      }
    });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    setAppliedSearch(cleaned);
    loadUsers({ search: cleaned, page: 1 });
  };

  const handleRoleFilterChange = (nextRole: FeatureFlagRole) => {
    if (nextRole === roleFilter) return;
    setRoleFilter(nextRole);
    loadUsers({ role: nextRole, page: 1 });
  };

  const handleOpenUsersModal = () => {
    if (!currentFlag) return;
    const selectedRoles = getSelectedRoles(currentFlag.roleModes);
    if (selectedRoles.length === 0) return;

    const nextRole = selectedRoles.includes(roleFilter) ? roleFilter : selectedRoles[0];
    if (nextRole !== roleFilter) {
      setRoleFilter(nextRole);
      loadUsers({ role: nextRole, page: 1 });
    }
    setUsersModalOpen(true);
  };

  const handleBulkToggleRole = async (desired: boolean) => {
    if (!currentFlag || bulkLoading || migrationPending) return;
    if (currentFlag.key === 'bookings' && !desired && isCreatorRole(roleFilter)) {
      void openRoleRevokeFlow(roleFilter, false);
      return;
    }
    if (isFlagLocked(currentFlag.key)) return;
    setBulkLoading(true);
    setError(null);
    setSaveMessage(null);

    try {
      const res = await listUsersForBulkFlagAction({
        key: currentFlag.key,
        role: roleFilter,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }

      const flagKey = currentFlag.key;
      const targetFlag = currentFlag;
      const fetchedBaselines: Record<string, boolean | null> = {};
      for (const u of res.data) {
        fetchedBaselines[u.id] = u.overrideEnabled;
      }

      setKnownUserOverrides((prev) => ({
        ...prev,
        [flagKey]: {
          ...(prev[flagKey] ?? {}),
          ...fetchedBaselines,
        },
      }));

      // Sin borrador global: cada fila se persiste en el momento, con su propio
      // pendiente/error. `saveUserOverride` ya hace preflight y rollback por fila.
      for (const u of res.data) {
        const target: UserOverrideTarget = {
          id: u.id,
          role: u.role,
          isAdmin: u.isAdmin,
          isBetaTester: u.isBetaTester,
          overrideEnabled: u.overrideEnabled,
        };
        const nextOverride = resolveNextOverride(targetFlag, target, desired);
        if (nextOverride === target.overrideEnabled) continue;
        await saveUserOverride(target, nextOverride);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aplicar la selección masiva.');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleOnlyOverridesToggle = () => {
    const next = !onlyOverrides;
    setOnlyOverrides(next);
    loadUsers({ onlyOverrides: next, page: 1 });
  };

  const handleSelectFlag = (key: FeatureFlagKey) => {
    if (key === selectedKey) return;
    const nextFlag = effectiveFlags.find((f) => f.key === key);
    const nextSelectedRoles = nextFlag
      ? getSelectedRoles(nextFlag.roleModes)
      : (['profesor', 'academia'] as FeatureFlagRole[]);
    const nextRole = nextSelectedRoles[0] ?? 'profesor';
    setSelectedKey(key);
    setRoleFilter(nextRole);
    setUsersModalOpen(false);
    setError(null);
    if (nextSelectedRoles.length > 0) {
      loadUsers({ key, role: nextRole, page: 1 });
    }
  };

  const loadBetaTesters = (params: {
    search?: string;
    role?: FeatureFlagRole | 'all';
    onlyTesters?: boolean;
    page?: number;
  }) => {
    const nextSearch = params.search ?? appliedTesterSearch;
    const nextRole = params.role ?? testerRoleFilter;
    const nextOnly = params.onlyTesters ?? onlyBetaTesters;
    const nextPage = params.page ?? 1;

    setTesterError(null);
    startTesterSearchTransition(async () => {
      try {
        const res = await searchBetaTesters({
          search: nextSearch,
          role: nextRole,
          onlyTesters: nextOnly,
          page: nextPage,
        });
        if (!res.ok) {
          setTesterError(res.error);
          return;
        }
        setSavedBetaTestersPage((prev) => {
          const pending = pendingTesterIdsRef.current;
          if (pending.size === 0) return res.data;
          return {
            ...res.data,
            users: res.data.users.map((row) =>
              pending.has(row.id)
                ? (prev.users.find((local) => local.id === row.id) ?? row)
                : row,
            ),
          };
        });
        setKnownBetaTesters((prev) => ({
          ...prev,
          ...Object.fromEntries(res.data.users.map((u) => [u.id, u.isBetaTester])),
        }));
      } catch (err) {
        setTesterError(err instanceof Error ? err.message : t('loadTestersError'));
      }
    });
  };

  const handleTesterSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = testerSearchInput.trim();
    setAppliedTesterSearch(cleaned);
    loadBetaTesters({ search: cleaned, page: 1 });
  };

  const statusMeta = currentFlag ? STATUS_BADGE[currentFlag.status] : STATUS_BADGE.off;

  return (
    <div className="p-6 lg:p-8 max-w-5xl">
      <div className="mb-5">
        <div className="flex items-center gap-2">
          <FlaskConical className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
          <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        </div>
        <p className="text-neutral-600 text-sm mt-1">
          {t('subtitle')}
        </p>
      </div>

      {/* Sub-tabs internos: Features | Beta testers */}
      <div
        role="tablist"
        aria-label={t('tabsAria')}
        className="inline-flex rounded-xl bg-neutral-100 p-1 mb-6"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'features'}
          onClick={() => setActiveTab('features')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
            activeTab === 'features'
              ? 'bg-white text-neutral-900 shadow-sm'
              : 'text-neutral-600 hover:text-neutral-900'
          }`}
        >
          <FlaskConical className="w-4 h-4" aria-hidden="true" />
          {t('features')}
          <span className="text-[11px] font-bold bg-neutral-100 text-neutral-600 rounded-full px-1.5 py-0.5">
            {effectiveFlags.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'testers'}
          onClick={() => setActiveTab('testers')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold transition-colors ${
            activeTab === 'testers'
              ? 'bg-white text-neutral-900 shadow-sm'
              : 'text-neutral-600 hover:text-neutral-900'
          }`}
        >
          <Users className="w-4 h-4" aria-hidden="true" />
          {t('testers')}
          <span className="text-[11px] font-bold bg-primary-bg text-primary rounded-full px-1.5 py-0.5">
            {effectiveBetaTestersCount}
          </span>
        </button>
      </div>

      {saveMessage && (
        <p
          role="status"
          className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 mb-4 flex items-center gap-2"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{saveMessage}</span>
        </p>
      )}

      {activeTab === 'features' ? (
        <>
          {migrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3 mb-5">
              {t('migrationFeatureFlags')}
            </p>
          )}
          {!migrationPending && roleModesMigrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3 mb-5">
              {t('migrationRoleModes')}
            </p>
          )}
          {!migrationPending && !roleModesMigrationPending && betaTestersMigrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3 mb-5">
              {t('migrationBetaTesters')}
            </p>
          )}

          {effectiveFlags.length > 1 && (
            <div className="flex flex-wrap gap-2 mb-5" role="tablist" aria-label={t('flagsAria')}>
              {effectiveFlags.map((f) => {
                const active = f.key === currentFlag.key;
                const dot = STATUS_BADGE[f.status].dotClass;
                return (
                  <button
                    key={f.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectFlag(f.key)}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold border transition-colors ${
                      active
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:border-neutral-400'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
                    <span>{flagName(f)}</span>
                  </button>
                );
              })}
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-red bg-red-bg border border-red rounded-xl px-4 py-2.5 mb-4">
              {error}
            </p>
          )}

          {currentFlag && (
            <>
              {/* Flag configuration card */}
              <section className="bg-white card-dash p-5 sm:p-6 mb-6 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-extrabold text-neutral-900">{flagName(currentFlag)}</h2>
                      <code className="text-xs font-mono bg-neutral-100 text-neutral-700 px-2 py-0.5 rounded-md">
                        {currentFlag.key}
                      </code>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
                      >
                        {t(`status.${currentFlag.status}`)}
                      </span>
                    </div>
                    <p className="text-sm text-neutral-600 mt-1">{flagDescription(currentFlag)}</p>
                    {currentFlag.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {currentFlag.tags.map((tag, index) => (
                          <span
                            key={tag}
                            className="bg-neutral-100 text-neutral-700 text-xs font-medium rounded-full px-2.5 py-0.5"
                          >
                            {flagTag(currentFlag, index, tag)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Acceso por rol: 3 filas compactas con selector segmentado.
                    KYN-10: en `bookings`, pasar Profesor/Academia a "Ninguno" NO es
                    un guardado directo; handleSetRoleMode lo deriva a la revocación
                    transaccional (openRoleRevokeFlow). */}
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
                    {t('roleAccess')}
                  </p>
                  <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-neutral-50/40 overflow-hidden">
                    {ALL_FEATURE_FLAG_ROLES.map((role) => {
                      const mode = currentFlag.roleModes[role];
                      const roleFieldId = flagFieldId(currentFlag.key, 'roleModes', role);
                      const isRoleSaving = Boolean(pendingFlagFields[roleFieldId]);
                      const roleFieldError = flagFieldErrors[roleFieldId];
                      const isRoleBusy = previewingRole === role || revokingRole === role;
                      return (
                        <div
                          key={role}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white/80"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-neutral-900">
                              {t(`roles.${role}`)}
                            </span>
                            {(isRoleBusy || isRoleSaving) && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-text">
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                {revokingRole === role
                                  ? t('revoking')
                                  : isRoleSaving
                                    ? t('saving')
                                    : t('previewingRevoke')}
                              </span>
                            )}
                          </div>
                          <div
                            role="radiogroup"
                            aria-label={t('roleAccessAria', { role: t(`roles.${role}`) })}
                            aria-busy={isRoleBusy || isRoleSaving}
                            className="inline-flex items-center rounded-xl bg-neutral-100 p-1 gap-0.5"
                          >
                            {ROLE_MODE_OPTIONS.map((opt) => {
                              const selected = mode === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  disabled={
                                    migrationPending ||
                                    roleModesMigrationPending ||
                                    isFlagLocked(currentFlag.key) ||
                                    isRoleBusy ||
                                    Boolean(revokingRole)
                                  }
                                  onClick={() => handleSetRoleMode(role, opt.value)}
                                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors disabled:opacity-60 ${
                                    selected
                                      ? 'bg-white text-neutral-900 font-semibold shadow-sm'
                                      : 'text-neutral-600 hover:text-neutral-900 font-medium'
                                  }`}
                                >
                                  {t(`roleModes.${opt.value}`)}
                                </button>
                              );
                            })}
                          </div>
                          {roleFieldError && (
                            <p
                              role="alert"
                              className="w-full text-xs text-red bg-red-bg border border-red rounded-lg px-2.5 py-1.5"
                            >
                              {roleFieldError}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Auto-enable switches: Admins + Beta testers */}
                <div className="grid sm:grid-cols-2 gap-3">
                  {(() => {
                    const fieldId = flagFieldId(currentFlag.key, 'adminsAutoEnabled');
                    const saving = Boolean(pendingFlagFields[fieldId]);
                    const fieldError = flagFieldErrors[fieldId];
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-neutral-900 leading-tight truncate">
                              {t('includeAdmins')}
                            </p>
                            <p className="text-xs text-neutral-500 mt-0.5 truncate">
                              {saving ? t('saving') : t('includeAdminsHelp')}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={currentFlag.adminsAutoEnabled}
                          aria-label={t('includeAdmins')}
                          aria-busy={saving}
                          disabled={migrationPending || isFlagLocked(currentFlag.key)}
                          onClick={handleToggleAdminsAuto}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
                            currentFlag.adminsAutoEnabled ? 'bg-primary' : 'bg-neutral-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              currentFlag.adminsAutoEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        {fieldError && (
                          <p
                            role="alert"
                            className="w-full text-xs text-red bg-red-bg border border-red rounded-lg px-2.5 py-1.5"
                          >
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  {(() => {
                    const fieldId = flagFieldId(currentFlag.key, 'betaTestersAutoEnabled');
                    const saving = Boolean(pendingFlagFields[fieldId]);
                    const fieldError = flagFieldErrors[fieldId];
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-neutral-900 leading-tight truncate">
                              {t('includeBetaTesters')}
                            </p>
                            <p className="text-xs text-neutral-500 mt-0.5 truncate">
                              {saving ? t('saving') : t('includeBetaTestersHelp')}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={currentFlag.betaTestersAutoEnabled}
                          aria-label={t('includeBetaTesters')}
                          aria-busy={saving}
                          disabled={
                            migrationPending ||
                            betaTestersMigrationPending ||
                            isFlagLocked(currentFlag.key)
                          }
                          onClick={handleToggleBetaTestersAuto}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
                            currentFlag.betaTestersAutoEnabled ? 'bg-primary' : 'bg-neutral-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              currentFlag.betaTestersAutoEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                        {fieldError && (
                          <p
                            role="alert"
                            className="w-full text-xs text-red bg-red-bg border border-red rounded-lg px-2.5 py-1.5"
                          >
                            {fieldError}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Compact summary block for per-user exceptions (solo roles en 'Solo elegidos') */}
                {(() => {
                  const selectedRoles = getSelectedRoles(currentFlag.roleModes);
                  const noSelectedRoles = selectedRoles.length === 0;
                  const summaryParts: string[] = [];
                  if (currentFlag.activeOverridesCount > 0) {
                    summaryParts.push(t('withAccess', { count: currentFlag.activeOverridesCount }));
                  }
                  if (currentFlag.blockedOverridesCount > 0) {
                    summaryParts.push(t('blocked', { count: currentFlag.blockedOverridesCount }));
                  }
                  const exceptionsSummary = noSelectedRoles
                    ? t('onlySelectedRoles')
                    : summaryParts.length > 0
                      ? summaryParts.join(' · ')
                      : t('noManualExceptions');

                  return (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                            <UserCog className="w-4 h-4 text-primary" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-neutral-900 leading-tight">
                                {t('perUserAccess')}
                              </p>
                            </div>
                            <p className="text-xs text-neutral-500 mt-0.5 truncate">
                              {exceptionsSummary}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={noSelectedRoles}
                          onClick={handleOpenUsersModal}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold border border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-50 transition-colors shrink-0 disabled:opacity-50 disabled:pointer-events-none"
                        >
                          {t('manageUsers')}
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </section>

              {/* Modal de Acceso por usuario */}
              {usersModalOpen && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="beta-users-modal-title"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setUsersModalOpen(false);
                  }}
                  className="fixed inset-0 z-50 bg-neutral-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
                >
                  <div className="bg-white rounded-2xl border border-neutral-200 shadow-2xl w-full max-w-2xl max-h-[85dvh] flex flex-col overflow-hidden">
                    {/* Cabecera fija: título + fila 1 (buscador) + fila 2 (roles + filtros + acciones) */}
                    <div className="shrink-0 border-b border-neutral-200 bg-white px-5 pt-4 pb-3 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3
                            id="beta-users-modal-title"
                            className="text-lg font-semibold text-neutral-900 tracking-tight leading-snug"
                          >
                            {t('perUserAccess')}
                          </h3>
                          <p className="text-xs text-neutral-500 truncate mt-0.5">
                            {flagName(currentFlag)} · {t('usersCount', { count: savedUsersPage.total })}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setUsersModalOpen(false)}
                          aria-label={t('closeModal')}
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Fila 1: buscador compacto */}
                      {error && (
                        <p role="alert" className="text-xs text-red bg-red-bg border border-red rounded-xl px-3 py-2">
                          {error}
                        </p>
                      )}
                      {saveMessage && (
                        <p
                          role="status"
                          className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{saveMessage}</span>
                        </p>
                      )}
                      <form onSubmit={handleSearchSubmit} role="search">
                        <div className="h-10 flex items-center gap-2 border border-neutral-200 rounded-xl px-3 bg-white focus-within:border-neutral-900 transition-colors">
                          <Search className="w-4 h-4 text-neutral-400 shrink-0" aria-hidden="true" />
                          <input
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder={t('searchPlaceholder')}
                            aria-label={t('searchUserAria')}
                            className="flex-1 min-w-0 text-sm outline-none bg-transparent"
                          />
                          {searchInput && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearchInput('');
                                setAppliedSearch('');
                                loadUsers({ search: '', page: 1 });
                              }}
                              aria-label={t('clearSearch')}
                              className="text-neutral-400 hover:text-neutral-700 p-0.5"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={isSearching}
                            className="text-xs font-semibold bg-neutral-900 text-white rounded-lg px-3 py-1 disabled:opacity-60"
                          >
                            {isSearching ? t('searching') : t('search')}
                          </button>
                        </div>
                      </form>

                      {/* Fila 2: roles en Solo elegidos + Solo manuales + links compactos en línea */}
                      {(() => {
                        const selectedRoles = getSelectedRoles(currentFlag.roleModes);
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex flex-wrap items-center gap-2">
                              <span className="text-xs font-medium text-neutral-500">{t('filters')}</span>
                              <div
                                role="tablist"
                                aria-label={t('filterRoleAria')}
                                className="inline-flex items-center gap-1"
                              >
                                {selectedRoles.map((role) => {
                                  const active = roleFilter === role;
                                  return (
                                    <button
                                      key={role}
                                      type="button"
                                      role="tab"
                                      aria-selected={active}
                                      onClick={() => handleRoleFilterChange(role)}
                                      className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                                        active
                                          ? 'bg-neutral-900 text-white border-neutral-900'
                                          : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
                                      }`}
                                    >
                                      {t(`rolesPlural.${role}`)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <button
                              type="button"
                              aria-pressed={onlyOverrides}
                              onClick={handleOnlyOverridesToggle}
                              className={`ml-auto px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                                onlyOverrides
                                  ? 'bg-primary-bg text-primary border-primary/40'
                                  : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
                              }`}
                            >
                              {t('onlyManual')}
                            </button>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Lista scrollable de usuarios */}
                    <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3">
                      {effectiveUsers.length === 0 ? (
                        <div className="bg-white border border-neutral-200 rounded-xl py-10 text-center">
                          <p className="text-sm text-neutral-600">
                            {t('noUsersFor')}
                            {appliedSearch ? t('forQuery', { query: appliedSearch }) : ''}
                            {onlyOverrides ? t('withManualAccess') : ''}.
                          </p>
                        </div>
                      ) : (
                        <div className="border border-neutral-200 rounded-xl bg-white overflow-hidden">
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-neutral-100 bg-neutral-50/60">
                            <span className="text-xs font-medium text-neutral-600">
                              {t(`rolesPlural.${roleFilter}`)} · {savedUsersPage.total}
                            </span>
                            <div className="inline-flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                disabled={bulkLoading || migrationPending || isFlagLocked(currentFlag.key)}
                                onClick={() => void handleBulkToggleRole(true)}
                                className="inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-neutral-950 hover:underline disabled:opacity-50"
                              >
                                {bulkLoading && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                                {t('selectAll')}
                              </button>
                              <span className="text-neutral-300" aria-hidden="true">·</span>
                              <button
                                type="button"
                                disabled={bulkLoading || migrationPending || isFlagLocked(currentFlag.key)}
                                onClick={() => void handleBulkToggleRole(false)}
                                className="font-medium text-neutral-500 hover:text-neutral-900 hover:underline disabled:opacity-50"
                              >
                                {t('removeAll')}
                              </button>
                            </div>
                          </div>
                          <ul className="divide-y divide-neutral-100">
                          {effectiveUsers.map((u) => {
                            const rowErrorId = userOverrideRowId(currentFlag.key, u.id);
                            const isRowSaving = isUserRowPending(currentFlag.key, u.id);
                            const rowError = userRowErrors[rowErrorId];
                            const userRole =
                              u.role && isFeatureFlagRole(u.role) ? u.role : null;
                            const userRoleMode: RoleAccessMode = userRole
                              ? currentFlag.roleModes[userRole]
                              : 'none';
                            const isPreviewingUser = Boolean(previewingUserIds[u.id]);
                            const isRevokingUser = Boolean(revokingUserIds[u.id]);
                            const isBusyUser = isPreviewingUser || isRevokingUser;
                            const disabledSwitch =
                              userRoleMode === 'none' ||
                              migrationPending ||
                              isRowSaving ||
                              isBusyUser ||
                              Boolean(revokingRole);

                            const inheritsViaBetaTester =
                              userRoleMode === 'selected' &&
                              currentFlag.betaTestersAutoEnabled &&
                              u.isBetaTester &&
                              u.overrideEnabled === null &&
                              !(currentFlag.adminsAutoEnabled && u.isAdmin);

                            let originLabel = t('noAccess');
                            let originClass = 'text-neutral-400';
                            if (userRoleMode === 'none') {
                              originLabel = t('roleDisabled');
                              originClass = 'text-neutral-400';
                            } else if (u.overrideEnabled === true) {
                              originLabel = t('manualAccess');
                              originClass = 'text-emerald-700 font-medium';
                            } else if (u.overrideEnabled === false) {
                              originLabel = t('blockedLabel');
                              originClass = 'text-red font-medium';
                            } else if (userRoleMode === 'all') {
                              originLabel = t('allByRole');
                              originClass = 'text-emerald-700 font-medium';
                            } else if (currentFlag.adminsAutoEnabled && u.isAdmin) {
                              originLabel = t('inheritedAdmin');
                              originClass = 'text-emerald-700 font-medium';
                            } else if (inheritsViaBetaTester) {
                              originLabel = t('inheritedBeta');
                              originClass = 'text-emerald-700 font-medium';
                            }

                            return (
                              <li
                                key={u.id}
                                className={`px-3.5 py-3 flex items-center gap-3 ${
                                  isRowSaving ? 'bg-amber-bg/20' : ''
                                }`}
                              >
                                {u.photoUrl ? (
                                  <div className="relative w-9 h-9 rounded-full overflow-hidden bg-neutral-100 shrink-0">
                                    <SmartImage src={u.photoUrl} alt="" fill sizes="36px" className="object-cover" />
                                  </div>
                                ) : (
                                  <div className="w-9 h-9 rounded-full bg-neutral-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                                    {(u.name ?? u.email ?? '?').charAt(0).toUpperCase()}
                                  </div>
                                )}

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-sm font-medium text-neutral-900 leading-snug truncate">
                                      {u.name || t('noName')}
                                    </p>
                                    {u.role && (
                                      <span
                                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                          ROLE_BADGE[u.role] ?? 'bg-neutral-100 text-neutral-600'
                                        }`}
                                      >
                                        {isFeatureFlagRole(u.role) ? t(`roles.${u.role}`) : u.role}
                                      </span>
                                    )}
                                    {u.isAdmin && (
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary-bg text-primary">
                                        Admin
                                      </span>
                                    )}
                                    {u.isBetaTester && (
                                      <span
                                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                                          inheritsViaBetaTester
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-bg text-amber-text border-amber/30'
                                        }`}
                                      >
                                        {inheritsViaBetaTester ? t('betaInherits') : t('betaTester')}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                                    {u.email && (
                                      <span className="text-xs text-neutral-500 truncate">{u.email}</span>
                                    )}
                                    <span className="text-neutral-300 text-[11px]" aria-hidden="true">·</span>
                                    <span className={`text-[11px] ${originClass}`}>
                                      {originLabel}
                                    </span>
                                  </div>
                                  {rowError && (
                                    <p role="alert" className="text-[11px] text-red mt-1">
                                      {rowError}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {(isBusyUser || isRowSaving) && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-text">
                                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                      {isRevokingUser
                                        ? t('revoking')
                                        : isRowSaving
                                          ? t('saving')
                                          : t('previewingRevoke')}
                                    </span>
                                  )}
                                  {u.overrideEnabled !== null && (
                                    <button
                                      type="button"
                                      onClick={() => handleResetUserOverride(u)}
                                      disabled={isRowSaving || isBusyUser || Boolean(revokingRole)}
                                      title={t('resetInheritance')}
                                      aria-label={t('resetOverrideAria', { user: u.name ?? u.email ?? t('noName') })}
                                      className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition-colors disabled:opacity-50"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={u.effectiveEnabled}
                                    aria-busy={isBusyUser || isRowSaving}
                                    aria-label={t('toggleFlagAria', { flag: flagName(currentFlag), user: u.name ?? u.email ?? t('noName') })}
                                    disabled={disabledSwitch}
                                    onClick={() => handleToggleUser(u)}
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                                      u.effectiveEnabled ? 'bg-primary' : 'bg-neutral-300'
                                    }`}
                                  >
                                    <span
                                      className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                                        u.effectiveEnabled ? 'translate-x-5' : 'translate-x-0'
                                      }`}
                                    />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                          </ul>
                        </div>
                      )}

                      {savedUsersPage.totalPages > 1 && (
                        <div className="flex items-center justify-between mt-4 text-sm">
                          <button
                            type="button"
                            disabled={savedUsersPage.page <= 1 || isSearching}
                            onClick={() => loadUsers({ page: savedUsersPage.page - 1 })}
                            className="font-semibold text-neutral-900 disabled:text-neutral-300 disabled:pointer-events-none"
                          >
                            {t('previous')}
                          </button>
                          <span className="text-neutral-500">
                            {t('pageOf', { page: savedUsersPage.page, totalPages: savedUsersPage.totalPages, total: savedUsersPage.total })}
                          </span>
                          <button
                            type="button"
                            disabled={savedUsersPage.page >= savedUsersPage.totalPages || isSearching}
                            onClick={() => loadUsers({ page: savedUsersPage.page + 1 })}
                            className="font-semibold text-neutral-900 disabled:text-neutral-300 disabled:pointer-events-none"
                          >
                            {t('next')}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Modal footer */}
                    <div className="px-5 py-3.5 border-t border-neutral-100 bg-neutral-50/70 flex items-center justify-between gap-3 shrink-0">
                      <p className="text-xs text-neutral-500">{t('draftHint')}</p>
                      <button
                        type="button"
                        onClick={() => setUsersModalOpen(false)}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-neutral-900 text-white hover:bg-neutral-800 transition-colors shrink-0"
                      >
                        {t('ready')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        /* Pestaña Beta testers (grupo global) */
        <section className="bg-white card-dash p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-neutral-900 tracking-tight leading-snug">
                {t('testersTitle')}
              </h2>
              <p className="text-sm text-neutral-500 mt-0.5">
                {t('testersHelp')}
              </p>
            </div>
            <span className="bg-primary-bg text-primary text-xs font-semibold px-3 py-1 rounded-full shrink-0">
              {t('testersCount', { count: effectiveBetaTestersCount })}
            </span>
          </div>

          {betaTestersMigrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3">
              {t('migrationBetaTesters')}
            </p>
          )}

          {(testerError || error) && (
            <p role="alert" className="text-sm text-red bg-red-bg border border-red rounded-xl px-4 py-2.5">
              {testerError || error}
            </p>
          )}

          {/* Buscador compacto + Fila de filtros */}
          <div className="space-y-2.5">
            <form onSubmit={handleTesterSearchSubmit} role="search">
              <div className="h-10 flex items-center gap-2 border border-neutral-200 rounded-xl px-3 bg-white focus-within:border-neutral-900 transition-colors">
                <Search className="w-4 h-4 text-neutral-400 shrink-0" aria-hidden="true" />
                <input
                  value={testerSearchInput}
                  onChange={(e) => setTesterSearchInput(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  aria-label={t('searchTesterAria')}
                  className="flex-1 min-w-0 text-sm outline-none bg-transparent"
                />
                {testerSearchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setTesterSearchInput('');
                      setAppliedTesterSearch('');
                      loadBetaTesters({ search: '', page: 1 });
                    }}
                    aria-label={t('clearTesterSearch')}
                    className="text-neutral-400 hover:text-neutral-700 p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSearchingTesters}
                  className="text-xs font-semibold bg-neutral-900 text-white rounded-lg px-3 py-1 disabled:opacity-60"
                >
                  {isSearchingTesters ? t('searching') : t('search')}
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-neutral-500">{t('filters')}</span>
                <div className="inline-flex flex-wrap items-center gap-1">
                  {(['all', 'profesor', 'academia', 'alumno'] as const).map((r) => {
                    const active = testerRoleFilter === r;
                    const label = r === 'all' ? t('all') : t(`roles.${r}`);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          setTesterRoleFilter(r);
                          loadBetaTesters({ role: r, page: 1 });
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-neutral-900 text-white border-neutral-900'
                            : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                aria-pressed={onlyBetaTesters}
                onClick={() => {
                  const next = !onlyBetaTesters;
                  setOnlyBetaTesters(next);
                  loadBetaTesters({ onlyTesters: next, page: 1 });
                }}
                className={`ml-auto px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                  onlyBetaTesters
                    ? 'bg-primary-bg text-primary border-primary/40'
                    : 'bg-white text-neutral-600 border-neutral-200 hover:border-neutral-400'
                }`}
              >
                {t('onlyBetaTesters')}
              </button>
            </div>
          </div>

          {effectiveBetaTesters.length === 0 ? (
            <div className="bg-white border border-neutral-200 rounded-xl py-10 text-center">
              <p className="text-sm text-neutral-600">
                {t('noTestersFor')}
                {appliedTesterSearch ? t('forQuery', { query: appliedTesterSearch }) : ''}
                {onlyBetaTesters ? t('inBetaGroup') : ''}.
              </p>
            </div>
          ) : (
            <div className="border border-neutral-200 rounded-xl bg-white overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-neutral-100 bg-neutral-50/60">
                <span className="text-xs font-medium text-neutral-600">
                  {t('usersCount', { count: savedBetaTestersPage.total })}
                </span>
                <span className="text-[11px] text-neutral-400">
                  {t('activeInGroup', { count: effectiveBetaTestersCount })}
                </span>
              </div>
              <ul className="divide-y divide-neutral-100">
                {effectiveBetaTesters.map((u) => {
                  const isRowSaving = isTesterRowPending(u.id);
                  const rowError = testerRowErrors[u.id];
                  const isPreviewingTester = Boolean(previewingUserIds[u.id]);
                  const isRevokingTester = Boolean(revokingUserIds[u.id]);
                  const isBusyTester = isPreviewingTester || isRevokingTester;
                  return (
                    <li
                      key={u.id}
                      className={`px-3.5 py-3 flex items-center gap-3 ${
                        isRowSaving ? 'bg-amber-bg/20' : ''
                      }`}
                    >
                      {u.photoUrl ? (
                        <div className="relative w-9 h-9 rounded-full overflow-hidden bg-neutral-100 shrink-0">
                          <SmartImage src={u.photoUrl} alt="" fill sizes="36px" className="object-cover" />
                        </div>
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-neutral-900 text-white flex items-center justify-center text-xs font-semibold shrink-0">
                          {(u.name ?? u.email ?? '?').charAt(0).toUpperCase()}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-medium text-neutral-900 leading-snug truncate">
                            {u.name || t('noName')}
                          </p>
                          {u.role && (
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                ROLE_BADGE[u.role] ?? 'bg-neutral-100 text-neutral-600'
                              }`}
                            >
                              {isFeatureFlagRole(u.role) ? t(`roles.${u.role}`) : u.role}
                            </span>
                          )}
                          {u.isAdmin && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary-bg text-primary">
                              Admin
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                          {u.email && (
                            <span className="text-xs text-neutral-500 truncate">{u.email}</span>
                          )}
                          <span className="text-neutral-300 text-[11px]" aria-hidden="true">·</span>
                          <span
                            className={`text-[11px] ${
                              u.isBetaTester
                                ? 'text-emerald-700 font-medium'
                                : 'text-neutral-400'
                            }`}
                          >
                            {u.isBetaTester ? t('betaTester') : t('unassigned')}
                          </span>
                        </div>
                        {rowError && (
                          <p role="alert" className="text-[11px] text-red mt-1">
                            {rowError}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {(isBusyTester || isRowSaving) && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-text">
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            {isRevokingTester
                              ? t('revoking')
                              : isRowSaving
                                ? t('saving')
                                : t('previewingRevoke')}
                          </span>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={u.isBetaTester}
                          aria-busy={isBusyTester || isRowSaving}
                          aria-label={t('markBetaAria', { user: u.name ?? u.email ?? t('noName') })}
                          disabled={betaTestersMigrationPending || isRowSaving || isBusyTester}
                          onClick={() => handleToggleBetaTester(u)}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                            u.isBetaTester ? 'bg-primary' : 'bg-neutral-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                              u.isBetaTester ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {savedBetaTestersPage.totalPages > 1 && (
            <div className="flex items-center justify-between mt-4 text-sm">
              <button
                type="button"
                disabled={savedBetaTestersPage.page <= 1 || isSearchingTesters}
                onClick={() => loadBetaTesters({ page: savedBetaTestersPage.page - 1 })}
                className="font-semibold text-neutral-900 disabled:text-neutral-300 disabled:pointer-events-none"
              >
                {t('previous')}
              </button>
              <span className="text-neutral-500">
                {t('pageOf', { page: savedBetaTestersPage.page, totalPages: savedBetaTestersPage.totalPages, total: savedBetaTestersPage.total })}
              </span>
              <button
                type="button"
                disabled={savedBetaTestersPage.page >= savedBetaTestersPage.totalPages || isSearchingTesters}
                onClick={() => loadBetaTesters({ page: savedBetaTestersPage.page + 1 })}
                className="font-semibold text-neutral-900 disabled:text-neutral-300 disabled:pointer-events-none"
              >
                {t('next')}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Diálogo de confirmación / bloqueo para revocación transaccional de reservas (KYN-10) */}
      {revokeDialog && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="revoke-bookings-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRevokeDialog(null);
          }}
          className="fixed inset-0 z-[60] bg-neutral-950/60 backdrop-blur-[1px] flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-neutral-200 shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-bg text-red flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="revoke-bookings-dialog-title"
                  className="text-base font-bold text-neutral-900 leading-snug"
                >
                  {revokeDialog.kind === 'user'
                    ? t('revokeDialogTitle')
                    : revokeDialog.preview.bulkAllowed
                      ? t('revokeDialogRoleTitle', {
                          role: t(`rolesPlural.${revokeDialog.role}`),
                        })
                      : t('revokeDialogBlockedTitle')}
                </h3>
                <p className="text-sm text-neutral-700 mt-1.5 leading-relaxed">
                  {revokeDialog.kind === 'user'
                    ? t('revokeDialogUserSummary', {
                        user:
                          revokeDialog.user.name ||
                          revokeDialog.user.email ||
                          t('noName'),
                        classes: revokeDialog.preview.classesCount,
                        bookings: revokeDialog.preview.bookingsCount,
                      })
                    : revokeDialog.preview.bulkAllowed
                      ? t('revokeDialogRoleSummary', {
                          role: t(`rolesPlural.${revokeDialog.role}`),
                          users: revokeDialog.preview.affectedUsers,
                          classes: revokeDialog.preview.classesCount,
                          bookings: revokeDialog.preview.bookingsCount,
                        })
                      : t('revokeDialogBlockedBody', {
                          users: revokeDialog.preview.affectedUsers,
                          bookings: revokeDialog.preview.bookingsCount,
                          maxUsers: revokeDialog.preview.maxUsers,
                          maxBookings: revokeDialog.preview.maxBookings,
                        })}
                </p>
                {(revokeDialog.kind === 'user' || revokeDialog.preview.bulkAllowed) && (
                  <p className="text-xs text-neutral-500 mt-2 leading-relaxed">
                    {t('revokeDialogDetails')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
              {revokeDialog.kind === 'role' && !revokeDialog.preview.bulkAllowed ? (
                <button
                  type="button"
                  onClick={() => setRevokeDialog(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-neutral-900 text-white hover:bg-neutral-800 transition-colors"
                >
                  {t('revokeDialogClose')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setRevokeDialog(null)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 transition-colors"
                  >
                    {t('revokeDialogCancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConfirmRevoke()}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-red text-white hover:opacity-90 transition-opacity"
                  >
                    {revokeDialog.kind === 'user'
                      ? t('revokeDialogConfirm')
                      : t('revokeDialogRoleConfirm')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
