'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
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
  Save,
  Undo2,
} from 'lucide-react';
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
  searchBetaTesters,
  searchUsersForFlag,
  setBetaTester,
  setUserFeatureFlag,
  updateFeatureFlagConfig,
} from '@/lib/admin/flagActions';
import type {
  AdminBetaTesterRow,
  AdminBetaTestersPage,
  AdminFeatureFlagItem,
  AdminFlagRoleFilter,
  AdminFlagUserRow,
  AdminFlagUsersPage,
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

const ROLE_LABELS: Record<FeatureFlagRole, string> = {
  profesor: 'Profesor',
  academia: 'Academia',
  alumno: 'Alumno',
};

const ROLE_PLURAL_LABELS: Record<FeatureFlagRole, string> = {
  profesor: 'Profesores',
  academia: 'Academias',
  alumno: 'Alumnos',
};

const ROLE_BADGE: Record<string, string> = {
  profesor: 'bg-neutral-100 text-neutral-700',
  academia: 'bg-pink-50 text-pink-700',
  alumno: 'bg-blue-pastel-bg text-blue-pastel-text',
};

interface FlagConfigDraft {
  roleModes: RoleAccessModes;
  adminsAutoEnabled: boolean;
  betaTestersAutoEnabled: boolean;
}

function sameRoleModes(a: RoleAccessModes, b: RoleAccessModes): boolean {
  return a.profesor === b.profesor && a.academia === b.academia && a.alumno === b.alumno;
}

function isSameFlagConfig(saved: AdminFeatureFlagItem, draft: FlagConfigDraft): boolean {
  return (
    sameRoleModes(saved.roleModes, draft.roleModes) &&
    saved.adminsAutoEnabled === draft.adminsAutoEnabled &&
    saved.betaTestersAutoEnabled === draft.betaTestersAutoEnabled
  );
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
  const [activeTab, setActiveTab] = useState<'features' | 'testers'>('features');

  // Estado guardado (fuente de verdad sincronizada con servidor)
  const [savedFlags, setSavedFlags] = useState<AdminFeatureFlagItem[]>(initialFlags);
  const [selectedKey, setSelectedKey] = useState<FeatureFlagKey>(initialSelectedKey);
  const [savedUsersPage, setSavedUsersPage] = useState<AdminFlagUsersPage>(initialUsersPage);
  const [savedBetaTestersPage, setSavedBetaTestersPage] =
    useState<AdminBetaTestersPage>(initialBetaTestersPage);
  const [savedBetaTestersCount, setSavedBetaTestersCount] =
    useState<number>(initialBetaTestersCount);

  // Baselines conocidos por usuario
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

  // Borradores locales pendientes de guardar
  const [draftFlagConfigs, setDraftFlagConfigs] = useState<
    Partial<Record<FeatureFlagKey, FlagConfigDraft>>
  >({});
  const [draftUserOverrides, setDraftUserOverrides] = useState<
    Partial<Record<FeatureFlagKey, Record<string, boolean | null>>>
  >({});
  const [draftBetaTesters, setDraftBetaTesters] = useState<Record<string, boolean>>({});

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

  // Feedback global de guardado / errores y modal
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testerError, setTesterError] = useState<string | null>(null);
  const [usersModalOpen, setUsersModalOpen] = useState(false);

  useEffect(() => {
    if (!usersModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUsersModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [usersModalOpen]);

  // Vista combinada (guardado + borradores locales)
  const effectiveFlags = useMemo<AdminFeatureFlagItem[]>(() => {
    return savedFlags.map((flag) => {
      const draft = draftFlagConfigs[flag.key];
      const overridesForFlag = draftUserOverrides[flag.key] ?? {};
      const baselineForFlag = knownUserOverrides[flag.key] ?? {};

      let deltaActive = 0;
      let deltaBlocked = 0;
      for (const [uid, nextEnabled] of Object.entries(overridesForFlag)) {
        const baseEnabled = baselineForFlag[uid] ?? null;
        deltaActive += (nextEnabled === true ? 1 : 0) - (baseEnabled === true ? 1 : 0);
        deltaBlocked += (nextEnabled === false ? 1 : 0) - (baseEnabled === false ? 1 : 0);
      }

      const roleModes = draft?.roleModes ?? flag.roleModes;

      return {
        ...flag,
        ...(draft ?? {}),
        roleModes,
        status: deriveStatusFromRoleModes(roleModes),
        allowedRoles: getActiveRolesFromRoleModes(roleModes),
        activeOverridesCount: Math.max(0, flag.activeOverridesCount + deltaActive),
        blockedOverridesCount: Math.max(0, flag.blockedOverridesCount + deltaBlocked),
      };
    });
  }, [savedFlags, draftFlagConfigs, draftUserOverrides, knownUserOverrides]);

  const currentFlag = effectiveFlags.find((f) => f.key === selectedKey) ?? effectiveFlags[0];

  // Respeta el orden global devuelto por PostgreSQL sin reordenar en cliente
  const effectiveUsers = useMemo<AdminFlagUserRow[]>(() => {
    if (!currentFlag) return savedUsersPage.users;
    const flagDrafts = draftUserOverrides[currentFlag.key] ?? {};

    return savedUsersPage.users.map((u) => {
      const isBetaTester = u.id in draftBetaTesters ? draftBetaTesters[u.id] : u.isBetaTester;
      const overrideEnabled = u.id in flagDrafts ? flagDrafts[u.id] : u.overrideEnabled;

      return {
        ...u,
        isBetaTester,
        overrideEnabled,
        effectiveEnabled: recomputeEffective(
          currentFlag,
          { ...u, isBetaTester },
          overrideEnabled,
        ),
      };
    });
  }, [currentFlag, savedUsersPage.users, draftUserOverrides, draftBetaTesters]);

  const effectiveBetaTesters = useMemo<AdminBetaTesterRow[]>(() => {
    return savedBetaTestersPage.users.map((u) => {
      if (!(u.id in draftBetaTesters)) return u;
      return {
        ...u,
        isBetaTester: draftBetaTesters[u.id],
      };
    });
  }, [savedBetaTestersPage.users, draftBetaTesters]);

  const effectiveBetaTestersCount = useMemo(() => {
    let delta = 0;
    for (const [uid, nextEnabled] of Object.entries(draftBetaTesters)) {
      const baseEnabled = knownBetaTesters[uid] ?? false;
      delta += (nextEnabled ? 1 : 0) - (baseEnabled ? 1 : 0);
    }
    return Math.max(0, savedBetaTestersCount + delta);
  }, [savedBetaTestersCount, draftBetaTesters, knownBetaTesters]);

  const pendingChangesCount = useMemo(() => {
    const flagChanges = Object.keys(draftFlagConfigs).length;
    const overrideChanges = Object.values(draftUserOverrides).reduce(
      (acc, map) => acc + (map ? Object.keys(map).length : 0),
      0,
    );
    const testerChanges = Object.keys(draftBetaTesters).length;
    return flagChanges + overrideChanges + testerChanges;
  }, [draftFlagConfigs, draftUserOverrides, draftBetaTesters]);

  const hasUnsavedChanges = pendingChangesCount > 0;

  // ── Mutaciones de borrador local (sin llamar server actions) ───────────────

  const updateDraftFlagConfig = (
    updater: (flag: AdminFeatureFlagItem) => FlagConfigDraft,
  ) => {
    if (!currentFlag || migrationPending) return;
    const saved = savedFlags.find((f) => f.key === currentFlag.key);
    if (!saved) return;

    const nextDraft = updater(currentFlag);
    setError(null);
    setSaveMessage(null);
    setDraftFlagConfigs((prev) => {
      const next = { ...prev };
      if (isSameFlagConfig(saved, nextDraft)) {
        delete next[currentFlag.key];
      } else {
        next[currentFlag.key] = nextDraft;
      }
      return next;
    });
  };

  const handleSetRoleMode = (role: FeatureFlagRole, mode: RoleAccessMode) => {
    updateDraftFlagConfig((flag) => ({
      roleModes: {
        ...flag.roleModes,
        [role]: mode,
      },
      adminsAutoEnabled: flag.adminsAutoEnabled,
      betaTestersAutoEnabled: flag.betaTestersAutoEnabled,
    }));
  };

  const setDraftUserOverride = (userId: string, nextEnabled: boolean | null) => {
    if (!currentFlag || migrationPending) return;
    const flagKey = currentFlag.key;
    const savedBaseline = knownUserOverrides[flagKey]?.[userId] ?? null;

    setError(null);
    setSaveMessage(null);
    setDraftUserOverrides((prev) => {
      const currentMap = { ...(prev[flagKey] ?? {}) };
      if (savedBaseline === nextEnabled) {
        delete currentMap[userId];
      } else {
        currentMap[userId] = nextEnabled;
      }

      const next = { ...prev };
      if (Object.keys(currentMap).length === 0) {
        delete next[flagKey];
      } else {
        next[flagKey] = currentMap;
      }
      return next;
    });
  };

  const handleToggleUser = (user: AdminFlagUserRow) => {
    if (!currentFlag) return;
    const desired = !user.effectiveEnabled;
    const nextOverride = resolveNextOverride(currentFlag, user, desired);
    setDraftUserOverride(user.id, nextOverride);
  };

  const setDraftBetaTester = (userId: string, nextEnabled: boolean) => {
    if (betaTestersMigrationPending) return;
    const savedBaseline = knownBetaTesters[userId] ?? false;

    setTesterError(null);
    setSaveMessage(null);
    setDraftBetaTesters((prev) => {
      const next = { ...prev };
      if (savedBaseline === nextEnabled) {
        delete next[userId];
      } else {
        next[userId] = nextEnabled;
      }
      return next;
    });
  };

  const handleToggleBetaTester = (tester: AdminBetaTesterRow) => {
    setDraftBetaTester(tester.id, !tester.isBetaTester);
  };

  // ── Guardado y descarte global en lote ─────────────────────────────────────

  const handleDiscardAll = () => {
    setDraftFlagConfigs({});
    setDraftUserOverrides({});
    setDraftBetaTesters({});
    setError(null);
    setTesterError(null);
    setSaveMessage(null);
  };

  const handleSaveAll = async () => {
    if (!hasUnsavedChanges || isSavingAll) return;

    setIsSavingAll(true);
    setError(null);
    setTesterError(null);
    setSaveMessage(null);

    const failures: string[] = [];
    const remainingTesterDrafts: Record<string, boolean> = { ...draftBetaTesters };
    const remainingFlagDrafts: Partial<Record<FeatureFlagKey, FlagConfigDraft>> = {
      ...draftFlagConfigs,
    };
    const remainingOverrideDrafts: Partial<
      Record<FeatureFlagKey, Record<string, boolean | null>>
    > = {};
    for (const [k, map] of Object.entries(draftUserOverrides) as [
      FeatureFlagKey,
      Record<string, boolean | null> | undefined,
    ][]) {
      if (map) remainingOverrideDrafts[k] = { ...map };
    }

    const succeededTesters: Record<string, boolean> = {};
    const succeededFlags: Partial<Record<FeatureFlagKey, FlagConfigDraft>> = {};
    const succeededOverrides: Partial<
      Record<FeatureFlagKey, Record<string, boolean | null>>
    > = {};

    try {
      // 1. Grupo global de beta testers
      for (const [userId, enabled] of Object.entries(draftBetaTesters)) {
        try {
          const res = await setBetaTester({ userId, enabled, note: null });
          if (res.ok) {
            succeededTesters[userId] = enabled;
            delete remainingTesterDrafts[userId];
          } else {
            failures.push(res.error);
          }
        } catch (err) {
          failures.push(err instanceof Error ? err.message : 'Error al guardar beta tester.');
        }
      }

      // 2. Configuración global de cada feature flag
      for (const [flagKey, draft] of Object.entries(draftFlagConfigs) as [
        FeatureFlagKey,
        FlagConfigDraft | undefined,
      ][]) {
        if (!draft) continue;
        try {
          const res = await updateFeatureFlagConfig({
            key: flagKey,
            roleModes: draft.roleModes,
            adminsAutoEnabled: draft.adminsAutoEnabled,
            betaTestersAutoEnabled: draft.betaTestersAutoEnabled,
          });
          if (res.ok) {
            succeededFlags[flagKey] = draft;
            delete remainingFlagDrafts[flagKey];
          } else {
            failures.push(res.error);
          }
        } catch (err) {
          failures.push(err instanceof Error ? err.message : 'Error al guardar configuración.');
        }
      }

      // 3. Overrides por usuario de cada feature flag
      for (const [flagKey, userMap] of Object.entries(draftUserOverrides) as [
        FeatureFlagKey,
        Record<string, boolean | null> | undefined,
      ][]) {
        if (!userMap) continue;
        for (const [userId, enabled] of Object.entries(userMap)) {
          try {
            const res = await setUserFeatureFlag({
              key: flagKey,
              userId,
              enabled,
              note: null,
            });
            if (res.ok) {
              if (!succeededOverrides[flagKey]) succeededOverrides[flagKey] = {};
              succeededOverrides[flagKey]![userId] = enabled;
              if (remainingOverrideDrafts[flagKey]) {
                delete remainingOverrideDrafts[flagKey]![userId];
                if (Object.keys(remainingOverrideDrafts[flagKey]!).length === 0) {
                  delete remainingOverrideDrafts[flagKey];
                }
              }
            } else {
              failures.push(res.error);
            }
          } catch (err) {
            failures.push(err instanceof Error ? err.message : 'Error al guardar override.');
          }
        }
      }

      // Consolidar cambios guardados en los estados base
      if (Object.keys(succeededTesters).length > 0) {
        let deltaTesters = 0;
        for (const [uid, enabled] of Object.entries(succeededTesters)) {
          const prevEnabled = knownBetaTesters[uid] ?? false;
          deltaTesters += (enabled ? 1 : 0) - (prevEnabled ? 1 : 0);
        }
        setSavedBetaTestersCount((c) => Math.max(0, c + deltaTesters));
        setKnownBetaTesters((prev) => ({ ...prev, ...succeededTesters }));
        setSavedBetaTestersPage((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id in succeededTesters
              ? { ...u, isBetaTester: succeededTesters[u.id], betaNote: null }
              : u,
          ),
        }));
      }

      const nextSavedFlags = savedFlags.map((flag) => {
        const appliedFlag = succeededFlags[flag.key];
        const appliedOverrides = succeededOverrides[flag.key] ?? {};
        const baselineMap = knownUserOverrides[flag.key] ?? {};

        let deltaActive = 0;
        let deltaBlocked = 0;
        for (const [uid, enabled] of Object.entries(appliedOverrides)) {
          const prevEnabled = baselineMap[uid] ?? null;
          deltaActive += (enabled === true ? 1 : 0) - (prevEnabled === true ? 1 : 0);
          deltaBlocked += (enabled === false ? 1 : 0) - (prevEnabled === false ? 1 : 0);
        }

        const nextRoleModes = appliedFlag?.roleModes ?? flag.roleModes;

        return {
          ...flag,
          ...(appliedFlag ?? {}),
          roleModes: nextRoleModes,
          status: deriveStatusFromRoleModes(nextRoleModes),
          allowedRoles: getActiveRolesFromRoleModes(nextRoleModes),
          activeOverridesCount: Math.max(0, flag.activeOverridesCount + deltaActive),
          blockedOverridesCount: Math.max(0, flag.blockedOverridesCount + deltaBlocked),
        };
      });

      if (
        Object.keys(succeededFlags).length > 0 ||
        Object.keys(succeededOverrides).length > 0
      ) {
        setSavedFlags(nextSavedFlags);
      }

      if (Object.keys(succeededOverrides).length > 0) {
        setKnownUserOverrides((prev) => {
          const next = { ...prev };
          for (const [fk, map] of Object.entries(succeededOverrides) as [
            FeatureFlagKey,
            Record<string, boolean | null> | undefined,
          ][]) {
            if (!map) continue;
            next[fk] = { ...(next[fk] ?? {}), ...map };
          }
          return next;
        });
      }

      if (
        Object.keys(succeededTesters).length > 0 ||
        Object.keys(succeededFlags).length > 0 ||
        Object.keys(succeededOverrides).length > 0
      ) {
        const updatedCurrentSavedFlag =
          nextSavedFlags.find((f) => f.key === selectedKey) ?? nextSavedFlags[0];
        const appliedForSelected = succeededOverrides[selectedKey] ?? {};

        setSavedUsersPage((prev) => ({
          ...prev,
          users: prev.users.map((u) => {
            const nextIsBeta =
              u.id in succeededTesters ? succeededTesters[u.id] : u.isBetaTester;
            const nextOverrideEnabled =
              u.id in appliedForSelected ? appliedForSelected[u.id] : u.overrideEnabled;

            return {
              ...u,
              isBetaTester: nextIsBeta,
              overrideEnabled: nextOverrideEnabled,
              overrideNote: u.id in appliedForSelected ? null : u.overrideNote,
              effectiveEnabled: updatedCurrentSavedFlag
                ? recomputeEffective(
                    updatedCurrentSavedFlag,
                    { ...u, isBetaTester: nextIsBeta },
                    nextOverrideEnabled,
                  )
                : u.effectiveEnabled,
            };
          }),
        }));
      }

      setDraftBetaTesters(remainingTesterDrafts);
      setDraftFlagConfigs(remainingFlagDrafts);
      setDraftUserOverrides(remainingOverrideDrafts);

      if (failures.length > 0) {
        setError(failures[0]);
      } else {
        setSaveMessage('Cambios guardados correctamente.');
      }
    } finally {
      setIsSavingAll(false);
    }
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
        setSavedUsersPage(res.data);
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
    if (!currentFlag || bulkLoading || isSavingAll || migrationPending) return;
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

      setDraftUserOverrides((prev) => {
        const currentMap = { ...(prev[flagKey] ?? {}) };
        for (const u of res.data) {
          const isBetaTester = u.id in draftBetaTesters ? draftBetaTesters[u.id] : u.isBetaTester;
          const nextOverride = resolveNextOverride(
            currentFlag,
            { role: u.role, isAdmin: u.isAdmin, isBetaTester },
            desired,
          );
          const baseline = u.overrideEnabled;
          if (baseline === nextOverride) {
            delete currentMap[u.id];
          } else {
            currentMap[u.id] = nextOverride;
          }
        }
        const next = { ...prev };
        if (Object.keys(currentMap).length === 0) {
          delete next[flagKey];
        } else {
          next[flagKey] = currentMap;
        }
        return next;
      });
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
        setSavedBetaTestersPage(res.data);
        setKnownBetaTesters((prev) => ({
          ...prev,
          ...Object.fromEntries(res.data.users.map((u) => [u.id, u.isBetaTester])),
        }));
      } catch (err) {
        setTesterError(err instanceof Error ? err.message : 'No se pudo cargar beta testers.');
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
          <h1 className="text-2xl font-black text-neutral-900">Beta y Feature Flags</h1>
        </div>
        <p className="text-neutral-600 text-sm mt-1">
          Controla qué roles y usuarios tienen acceso a cada función. Las betas nuevas aparecen aquí automáticamente.
        </p>
      </div>

      {/* Sub-tabs internos: Features | Beta testers */}
      <div
        role="tablist"
        aria-label="Secciones de Beta"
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
          Features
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
          Beta testers
          <span className="text-[11px] font-bold bg-primary-bg text-primary rounded-full px-1.5 py-0.5">
            {effectiveBetaTestersCount}
          </span>
        </button>
      </div>

      {saveMessage && !hasUnsavedChanges && (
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
              Falta aplicar la migración 80 (<code>feature_flags</code>) en esta base de datos antes de guardar cambios.
            </p>
          )}
          {!migrationPending && roleModesMigrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3 mb-5">
              Falta aplicar la migración 84 (<code>role_modes</code>) en esta base de datos antes de guardar modos por rol.
            </p>
          )}
          {!migrationPending && !roleModesMigrationPending && betaTestersMigrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3 mb-5">
              Falta aplicar la migración 81 (<code>beta_testers</code>) en esta base de datos para habilitar la herencia automática de beta testers.
            </p>
          )}

          {effectiveFlags.length > 1 && (
            <div className="flex flex-wrap gap-2 mb-5" role="tablist" aria-label="Feature flags">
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
                    <span>{f.name}</span>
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
                      <h2 className="text-lg font-extrabold text-neutral-900">{currentFlag.name}</h2>
                      <code className="text-xs font-mono bg-neutral-100 text-neutral-700 px-2 py-0.5 rounded-md">
                        {currentFlag.key}
                      </code>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                    <p className="text-sm text-neutral-600 mt-1">{currentFlag.description}</p>
                    {currentFlag.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {currentFlag.tags.map((tag) => (
                          <span
                            key={tag}
                            className="bg-neutral-100 text-neutral-700 text-xs font-medium rounded-full px-2.5 py-0.5"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Acceso por rol: 3 filas compactas con selector segmentado */}
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
                    Acceso por rol
                  </p>
                  <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-neutral-50/40 overflow-hidden">
                    {ALL_FEATURE_FLAG_ROLES.map((role) => {
                      const mode = currentFlag.roleModes[role];
                      return (
                        <div
                          key={role}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white/80"
                        >
                          <span className="text-sm font-medium text-neutral-900">
                            {ROLE_LABELS[role]}
                          </span>
                          <div
                            role="radiogroup"
                            aria-label={`Acceso para ${ROLE_LABELS[role]}`}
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
                                  disabled={migrationPending || roleModesMigrationPending || isSavingAll}
                                  onClick={() => handleSetRoleMode(role, opt.value)}
                                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors disabled:opacity-60 ${
                                    selected
                                      ? 'bg-white text-neutral-900 font-semibold shadow-sm'
                                      : 'text-neutral-600 hover:text-neutral-900 font-medium'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Auto-enable switches: Admins + Beta testers */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-neutral-900 leading-tight truncate">
                          Incluir admins
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5 truncate">
                          Acceso automático para administradores
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={currentFlag.adminsAutoEnabled}
                      aria-label="Incluir admins"
                      disabled={migrationPending || isSavingAll}
                      onClick={() =>
                        updateDraftFlagConfig((f) => ({
                          roleModes: f.roleModes,
                          adminsAutoEnabled: !f.adminsAutoEnabled,
                          betaTestersAutoEnabled: f.betaTestersAutoEnabled,
                        }))
                      }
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
                  </div>

                  <div className="flex items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-neutral-900 leading-tight truncate">
                          Incluir beta testers
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5 truncate">
                          Acceso automático para tu grupo beta
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={currentFlag.betaTestersAutoEnabled}
                      aria-label="Incluir beta testers"
                      disabled={migrationPending || betaTestersMigrationPending || isSavingAll}
                      onClick={() =>
                        updateDraftFlagConfig((f) => ({
                          roleModes: f.roleModes,
                          adminsAutoEnabled: f.adminsAutoEnabled,
                          betaTestersAutoEnabled: !f.betaTestersAutoEnabled,
                        }))
                      }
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
                  </div>
                </div>

                {/* Compact summary block for per-user exceptions (solo roles en 'Solo elegidos') */}
                {(() => {
                  const selectedRoles = getSelectedRoles(currentFlag.roleModes);
                  const noSelectedRoles = selectedRoles.length === 0;
                  const flagPendingOverridesCount = Object.keys(
                    draftUserOverrides[currentFlag.key] ?? {},
                  ).length;
                  const summaryParts: string[] = [];
                  if (currentFlag.activeOverridesCount > 0) {
                    summaryParts.push(`${currentFlag.activeOverridesCount} con acceso`);
                  }
                  if (currentFlag.blockedOverridesCount > 0) {
                    summaryParts.push(
                      `${currentFlag.blockedOverridesCount} bloqueado${currentFlag.blockedOverridesCount !== 1 ? 's' : ''}`,
                    );
                  }
                  const exceptionsSummary = noSelectedRoles
                    ? 'Solo disponible para roles en Solo elegidos'
                    : summaryParts.length > 0
                      ? summaryParts.join(' · ')
                      : 'Sin excepciones manuales';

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
                                Acceso por usuario
                              </p>
                              {flagPendingOverridesCount > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-bg text-amber-text">
                                  {flagPendingOverridesCount} sin guardar
                                </span>
                              )}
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
                          Gestionar usuarios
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
                            Acceso por usuario
                          </h3>
                          <p className="text-xs text-neutral-500 truncate mt-0.5">
                            {currentFlag.name} · {savedUsersPage.total} usuario{savedUsersPage.total !== 1 ? 's' : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setUsersModalOpen(false)}
                          aria-label="Cerrar modal"
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Fila 1: buscador compacto */}
                      <form onSubmit={handleSearchSubmit} role="search">
                        <div className="h-10 flex items-center gap-2 border border-neutral-200 rounded-xl px-3 bg-white focus-within:border-neutral-900 transition-colors">
                          <Search className="w-4 h-4 text-neutral-400 shrink-0" aria-hidden="true" />
                          <input
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                            placeholder="Buscar por nombre o email…"
                            aria-label="Buscar usuario por nombre o email"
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
                              aria-label="Limpiar búsqueda"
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
                            {isSearching ? 'Buscando…' : 'Buscar'}
                          </button>
                        </div>
                      </form>

                      {/* Fila 2: roles en Solo elegidos + Solo manuales + links compactos en línea */}
                      {(() => {
                        const selectedRoles = getSelectedRoles(currentFlag.roleModes);
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="inline-flex flex-wrap items-center gap-2">
                              <span className="text-xs font-medium text-neutral-500">Filtros</span>
                              <div
                                role="tablist"
                                aria-label="Filtrar por rol"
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
                                      {ROLE_PLURAL_LABELS[role]}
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
                              Solo manuales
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
                            No encontramos usuarios
                            {appliedSearch ? ` para «${appliedSearch}»` : ''}
                            {onlyOverrides ? ' con acceso manual' : ''}.
                          </p>
                        </div>
                      ) : (
                        <div className="border border-neutral-200 rounded-xl bg-white overflow-hidden">
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-neutral-100 bg-neutral-50/60">
                            <span className="text-xs font-medium text-neutral-600">
                              {ROLE_PLURAL_LABELS[roleFilter]} · {savedUsersPage.total}
                            </span>
                            <div className="inline-flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                disabled={bulkLoading || isSavingAll || migrationPending}
                                onClick={() => void handleBulkToggleRole(true)}
                                className="inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-neutral-950 hover:underline disabled:opacity-50"
                              >
                                {bulkLoading && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                                Seleccionar todos
                              </button>
                              <span className="text-neutral-300" aria-hidden="true">·</span>
                              <button
                                type="button"
                                disabled={bulkLoading || isSavingAll || migrationPending}
                                onClick={() => void handleBulkToggleRole(false)}
                                className="font-medium text-neutral-500 hover:text-neutral-900 hover:underline disabled:opacity-50"
                              >
                                Quitar todos
                              </button>
                            </div>
                          </div>
                          <ul className="divide-y divide-neutral-100">
                          {effectiveUsers.map((u) => {
                            const hasRowDraft = u.id in (draftUserOverrides[currentFlag.key] ?? {});
                            const userRole =
                              u.role && isFeatureFlagRole(u.role) ? u.role : null;
                            const userRoleMode: RoleAccessMode = userRole
                              ? currentFlag.roleModes[userRole]
                              : 'none';
                            const disabledSwitch =
                              userRoleMode === 'none' || migrationPending || isSavingAll;

                            const inheritsViaBetaTester =
                              userRoleMode === 'selected' &&
                              currentFlag.betaTestersAutoEnabled &&
                              u.isBetaTester &&
                              u.overrideEnabled === null &&
                              !(currentFlag.adminsAutoEnabled && u.isAdmin);

                            let originLabel = 'Sin acceso';
                            let originClass = 'text-neutral-400';
                            if (userRoleMode === 'none') {
                              originLabel = 'Rol desactivado';
                              originClass = 'text-neutral-400';
                            } else if (u.overrideEnabled === true) {
                              originLabel = 'Acceso manual';
                              originClass = 'text-emerald-700 font-medium';
                            } else if (u.overrideEnabled === false) {
                              originLabel = 'Bloqueado';
                              originClass = 'text-red font-medium';
                            } else if (userRoleMode === 'all') {
                              originLabel = 'Todos (por rol)';
                              originClass = 'text-emerald-700 font-medium';
                            } else if (currentFlag.adminsAutoEnabled && u.isAdmin) {
                              originLabel = 'Heredado (admin)';
                              originClass = 'text-emerald-700 font-medium';
                            } else if (inheritsViaBetaTester) {
                              originLabel = 'Heredado (beta tester)';
                              originClass = 'text-emerald-700 font-medium';
                            }

                            return (
                              <li
                                key={u.id}
                                className={`px-3.5 py-3 flex items-center gap-3 ${
                                  hasRowDraft ? 'bg-amber-bg/30' : ''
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
                                      {u.name || 'Sin nombre'}
                                    </p>
                                    {u.role && (
                                      <span
                                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                          ROLE_BADGE[u.role] ?? 'bg-neutral-100 text-neutral-600'
                                        }`}
                                      >
                                        {ROLE_LABELS[u.role as FeatureFlagRole] ?? u.role}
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
                                        {inheritsViaBetaTester ? 'Beta tester · hereda' : 'Beta tester'}
                                      </span>
                                    )}
                                    {hasRowDraft && (
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-bg text-amber-text">
                                        Sin guardar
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
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {u.overrideEnabled !== null && (
                                    <button
                                      type="button"
                                      onClick={() => setDraftUserOverride(u.id, null)}
                                      disabled={isSavingAll}
                                      title="Restablecer herencia"
                                      aria-label={`Restablecer override de ${u.name ?? u.email ?? 'usuario'}`}
                                      className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 hover:bg-neutral-100 transition-colors"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={u.effectiveEnabled}
                                    aria-label={`Activar ${currentFlag.name} para ${u.name ?? u.email ?? 'usuario'}`}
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
                            ← Anterior
                          </button>
                          <span className="text-neutral-500">
                            Página {savedUsersPage.page} de {savedUsersPage.totalPages} · {savedUsersPage.total} usuarios
                          </span>
                          <button
                            type="button"
                            disabled={savedUsersPage.page >= savedUsersPage.totalPages || isSearching}
                            onClick={() => loadUsers({ page: savedUsersPage.page + 1 })}
                            className="font-semibold text-neutral-900 disabled:text-neutral-300 disabled:pointer-events-none"
                          >
                            Siguiente →
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Modal footer */}
                    <div className="px-5 py-3.5 border-t border-neutral-100 bg-neutral-50/70 flex items-center justify-between gap-3 shrink-0">
                      <p className="text-xs text-neutral-500">
                        {Object.keys(draftUserOverrides[currentFlag.key] ?? {}).length > 0
                          ? `${Object.keys(draftUserOverrides[currentFlag.key] ?? {}).length} cambio(s) en borrador · pulsa Guardar al terminar`
                          : 'Los cambios se acumulan en el borrador hasta pulsar Guardar.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setUsersModalOpen(false)}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-neutral-900 text-white hover:bg-neutral-800 transition-colors shrink-0"
                      >
                        Listo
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
                Grupo global de Beta testers
              </h2>
              <p className="text-sm text-neutral-500 mt-0.5">
                Heredan acceso automático en cualquier rol configurado en Solo elegidos.
              </p>
            </div>
            <span className="bg-primary-bg text-primary text-xs font-semibold px-3 py-1 rounded-full shrink-0">
              {effectiveBetaTestersCount} beta tester{effectiveBetaTestersCount !== 1 ? 's' : ''}
            </span>
          </div>

          {betaTestersMigrationPending && (
            <p className="text-sm text-amber-text bg-amber-bg border border-amber rounded-xl px-4 py-3">
              Falta aplicar la migración 81 (<code>beta_testers</code>) en esta base de datos antes de gestionar beta testers.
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
                  placeholder="Buscar por nombre o email…"
                  aria-label="Buscar beta tester por nombre o email"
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
                    aria-label="Limpiar búsqueda de beta testers"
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
                  {isSearchingTesters ? 'Buscando…' : 'Buscar'}
                </button>
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-neutral-500">Filtros</span>
                <div className="inline-flex flex-wrap items-center gap-1">
                  {(['all', 'profesor', 'academia', 'alumno'] as const).map((r) => {
                    const active = testerRoleFilter === r;
                    const label = r === 'all' ? 'Todos' : ROLE_LABELS[r];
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
                Solo beta testers
              </button>
            </div>
          </div>

          {effectiveBetaTesters.length === 0 ? (
            <div className="bg-white border border-neutral-200 rounded-xl py-10 text-center">
              <p className="text-sm text-neutral-600">
                No encontramos usuarios
                {appliedTesterSearch ? ` para «${appliedTesterSearch}»` : ''}
                {onlyBetaTesters ? ' en el grupo de beta testers' : ''}.
              </p>
            </div>
          ) : (
            <div className="border border-neutral-200 rounded-xl bg-white overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-neutral-100 bg-neutral-50/60">
                <span className="text-xs font-medium text-neutral-600">
                  {savedBetaTestersPage.total} usuario{savedBetaTestersPage.total !== 1 ? 's' : ''}
                </span>
                <span className="text-[11px] text-neutral-400">
                  {effectiveBetaTestersCount} activo{effectiveBetaTestersCount !== 1 ? 's' : ''} en el grupo
                </span>
              </div>
              <ul className="divide-y divide-neutral-100">
                {effectiveBetaTesters.map((u) => {
                  const hasRowDraft = u.id in draftBetaTesters;
                  return (
                    <li
                      key={u.id}
                      className={`px-3.5 py-3 flex items-center gap-3 ${
                        hasRowDraft ? 'bg-amber-bg/30' : ''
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
                            {u.name || 'Sin nombre'}
                          </p>
                          {u.role && (
                            <span
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                                ROLE_BADGE[u.role] ?? 'bg-neutral-100 text-neutral-600'
                              }`}
                            >
                              {ROLE_LABELS[u.role as FeatureFlagRole] ?? u.role}
                            </span>
                          )}
                          {u.isAdmin && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary-bg text-primary">
                              Admin
                            </span>
                          )}
                          {hasRowDraft && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-bg text-amber-text">
                              Sin guardar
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
                            {u.isBetaTester ? 'Beta tester' : 'Sin asignar'}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={u.isBetaTester}
                        aria-label={`Marcar a ${u.name ?? u.email ?? 'usuario'} como beta tester`}
                        disabled={betaTestersMigrationPending || isSavingAll}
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
                ← Anterior
              </button>
              <span className="text-neutral-500">
                Página {savedBetaTestersPage.page} de {savedBetaTestersPage.totalPages} · {savedBetaTestersPage.total} usuarios
              </span>
              <button
                type="button"
                disabled={savedBetaTestersPage.page >= savedBetaTestersPage.totalPages || isSearchingTesters}
                onClick={() => loadBetaTesters({ page: savedBetaTestersPage.page + 1 })}
                className="font-semibold text-neutral-900 disabled:text-neutral-300 disabled:pointer-events-none"
              >
                Siguiente →
              </button>
            </div>
          )}
        </section>
      )}

      {/* Barra sticky de guardado explícito (Guardar / Deshacer) */}
      {hasUnsavedChanges && (
        <div
          role="region"
          aria-label="Cambios pendientes"
          className="sticky bottom-4 z-30 mt-6 bg-white/95 backdrop-blur border border-neutral-200 shadow-lg rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-sm">
            <span className="w-2 h-2 rounded-full bg-amber shrink-0" aria-hidden="true" />
            <span className="font-bold text-neutral-900">
              {pendingChangesCount} cambio{pendingChangesCount !== 1 ? 's' : ''} sin guardar
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSavingAll}
              onClick={handleDiscardAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 transition-colors disabled:opacity-50"
            >
              <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
              Deshacer
            </button>
            <button
              type="button"
              disabled={isSavingAll}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary-dark transition-colors disabled:opacity-60"
            >
              {isSavingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isSavingAll ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
