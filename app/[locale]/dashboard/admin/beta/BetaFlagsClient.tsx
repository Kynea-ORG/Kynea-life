'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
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
  Save,
  Undo2,
  AlertTriangle,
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

  const savedBookingsFlag = savedFlags.find((f) => f.key === 'bookings');

  const openUserRevokeFlow = async (
    user: { id: string; name: string | null; email: string | null; role: BookingsCreatorRole },
    removeBetaTester: boolean,
  ) => {
    if (previewingUserIds[user.id] || revokingUserIds[user.id] || isSavingAll) return;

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
        setDraftBetaTester(user.id, false);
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
    if (previewingRole || revokingRole || isSavingAll || migrationPending) return;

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

        setDraftUserOverrides((prev) => {
          const currentMap = prev.bookings ? { ...prev.bookings } : null;
          if (!currentMap || !(user.id in currentMap)) return prev;
          delete currentMap[user.id];
          const next = { ...prev };
          if (Object.keys(currentMap).length === 0) {
            delete next.bookings;
          } else {
            next.bookings = currentMap;
          }
          return next;
        });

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
          setDraftBetaTesters((prev) => {
            if (!(user.id in prev)) return prev;
            const next = { ...prev };
            delete next[user.id];
            return next;
          });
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
        const nextSavedFlags = savedFlags.map((flag) => {
          if (flag.key !== 'bookings') return flag;
          const nextRoleModes: RoleAccessModes = {
            ...flag.roleModes,
            [role]: 'none',
          };
          return {
            ...flag,
            roleModes: nextRoleModes,
            status: deriveStatusFromRoleModes(nextRoleModes),
            allowedRoles: getActiveRolesFromRoleModes(nextRoleModes),
          };
        });
        setSavedFlags(nextSavedFlags);

        const updatedSavedBookings = nextSavedFlags.find((f) => f.key === 'bookings');
        setDraftFlagConfigs((prev) => {
          const draft = prev.bookings;
          if (!draft) return prev;
          const nextDraft: FlagConfigDraft = {
            ...draft,
            roleModes: {
              ...draft.roleModes,
              [role]: 'none',
            },
          };
          const next = { ...prev };
          if (updatedSavedBookings && isSameFlagConfig(updatedSavedBookings, nextDraft)) {
            delete next.bookings;
          } else {
            next.bookings = nextDraft;
          }
          return next;
        });

        if (updatedSavedBookings && getSelectedRoles(updatedSavedBookings.roleModes).length === 0) {
          setUsersModalOpen(false);
        }
      }

      setDraftUserOverrides((prev) => {
        const currentMap = prev.bookings ? { ...prev.bookings } : null;
        if (!currentMap) return prev;
        const roleUserIds = new Set(
          savedUsersPage.users.filter((u) => u.role === role).map((u) => u.id),
        );
        let changed = false;
        for (const uid of roleUserIds) {
          if (uid in currentMap) {
            delete currentMap[uid];
            changed = true;
          }
        }
        if (!changed) return prev;
        const next = { ...prev };
        if (Object.keys(currentMap).length === 0) delete next.bookings;
        else next.bookings = currentMap;
        return next;
      });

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
    const savedRow = savedUsersPage.users.find((row) => row.id === user.id);

    if (
      currentFlag.key === 'bookings' &&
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
    setDraftUserOverride(user.id, nextOverride);
  };

  const handleResetUserOverride = (user: AdminFlagUserRow) => {
    if (!currentFlag) return;
    const savedRow = savedUsersPage.users.find((row) => row.id === user.id);
    const nextEffective = recomputeEffective(currentFlag, user, null);

    if (
      currentFlag.key === 'bookings' &&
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

    setDraftUserOverride(user.id, null);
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
    const nextEnabled = !tester.isBetaTester;
    if (
      !nextEnabled &&
      isCreatorRole(tester.role) &&
      knownBetaTesters[tester.id] === true &&
      savedBookingsFlag &&
      savedBookingsFlag.roleModes[tester.role] === 'selected' &&
      savedBookingsFlag.betaTestersAutoEnabled &&
      !(savedBookingsFlag.adminsAutoEnabled && tester.isAdmin)
    ) {
      void openUserRevokeFlow(
        { id: tester.id, name: tester.name, email: tester.email, role: tester.role },
        true,
      );
      return;
    }
    setDraftBetaTester(tester.id, nextEnabled);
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
          failures.push(err instanceof Error ? err.message : t('saveTesterError'));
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
          failures.push(err instanceof Error ? err.message : t('saveConfigError'));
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
            failures.push(err instanceof Error ? err.message : t('saveOverrideError'));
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
    if (currentFlag.key === 'bookings' && !desired && isCreatorRole(roleFilter)) {
      void openRoleRevokeFlow(roleFilter, false);
      return;
    }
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

                {/* Acceso por rol: 3 filas compactas con selector segmentado */}
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
                    {t('roleAccess')}
                  </p>
                  <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-neutral-50/40 overflow-hidden">
                    {ALL_FEATURE_FLAG_ROLES.map((role) => {
                      const mode = currentFlag.roleModes[role];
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
                            {isRoleBusy && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-text">
                                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                {revokingRole === role ? t('revoking') : t('previewingRevoke')}
                              </span>
                            )}
                          </div>
                          <div
                            role="radiogroup"
                            aria-label={t('roleAccessAria', { role: t(`roles.${role}`) })}
                            aria-busy={isRoleBusy}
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
                                    isSavingAll ||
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
                          {t('includeAdmins')}
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5 truncate">
                          {t('includeAdminsHelp')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={currentFlag.adminsAutoEnabled}
                      aria-label={t('includeAdmins')}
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
                          {t('includeBetaTesters')}
                        </p>
                        <p className="text-xs text-neutral-500 mt-0.5 truncate">
                          {t('includeBetaTestersHelp')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={currentFlag.betaTestersAutoEnabled}
                      aria-label={t('includeBetaTesters')}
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
                              {flagPendingOverridesCount > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-bg text-amber-text">
                                  {t('unsaved', { count: flagPendingOverridesCount })}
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
                      {saveMessage && !hasUnsavedChanges && (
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
                                disabled={bulkLoading || isSavingAll || migrationPending}
                                onClick={() => void handleBulkToggleRole(true)}
                                className="inline-flex items-center gap-1 font-medium text-neutral-700 hover:text-neutral-950 hover:underline disabled:opacity-50"
                              >
                                {bulkLoading && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                                {t('selectAll')}
                              </button>
                              <span className="text-neutral-300" aria-hidden="true">·</span>
                              <button
                                type="button"
                                disabled={bulkLoading || isSavingAll || migrationPending}
                                onClick={() => void handleBulkToggleRole(false)}
                                className="font-medium text-neutral-500 hover:text-neutral-900 hover:underline disabled:opacity-50"
                              >
                                {t('removeAll')}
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
                            const isPreviewingUser = Boolean(previewingUserIds[u.id]);
                            const isRevokingUser = Boolean(revokingUserIds[u.id]);
                            const isBusyUser = isPreviewingUser || isRevokingUser;
                            const disabledSwitch =
                              userRoleMode === 'none' ||
                              migrationPending ||
                              isSavingAll ||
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
                                    {hasRowDraft && (
                                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-bg text-amber-text">
                                        {t('unsavedShort')}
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
                                  {isBusyUser && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-text">
                                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                      {isRevokingUser ? t('revoking') : t('previewingRevoke')}
                                    </span>
                                  )}
                                  {u.overrideEnabled !== null && (
                                    <button
                                      type="button"
                                      onClick={() => handleResetUserOverride(u)}
                                      disabled={isSavingAll || isBusyUser || Boolean(revokingRole)}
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
                                    aria-busy={isBusyUser}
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
                      <p className="text-xs text-neutral-500">
                        {Object.keys(draftUserOverrides[currentFlag.key] ?? {}).length > 0
                          ? t('draftChanges', { count: Object.keys(draftUserOverrides[currentFlag.key] ?? {}).length })
                          : t('draftHint')}
                      </p>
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
                  const hasRowDraft = u.id in draftBetaTesters;
                  const isPreviewingTester = Boolean(previewingUserIds[u.id]);
                  const isRevokingTester = Boolean(revokingUserIds[u.id]);
                  const isBusyTester = isPreviewingTester || isRevokingTester;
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
                          {hasRowDraft && (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-bg text-amber-text">
                              {t('unsavedShort')}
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
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isBusyTester && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-text">
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            {isRevokingTester ? t('revoking') : t('previewingRevoke')}
                          </span>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={u.isBetaTester}
                          aria-busy={isBusyTester}
                          aria-label={t('markBetaAria', { user: u.name ?? u.email ?? t('noName') })}
                          disabled={betaTestersMigrationPending || isSavingAll || isBusyTester}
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

      {/* Barra sticky de guardado explícito (Guardar / Deshacer) */}
      {hasUnsavedChanges && (
        <div
          role="region"
          aria-label={t('pendingChanges')}
          className="sticky bottom-4 z-30 mt-6 bg-white/95 backdrop-blur border border-neutral-200 shadow-lg rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-sm">
            <span className="w-2 h-2 rounded-full bg-amber shrink-0" aria-hidden="true" />
            <span className="font-bold text-neutral-900">
              {t('unsavedCount', { count: pendingChangesCount })}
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
              {t('undo')}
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
              {isSavingAll ? t('saving') : t('save')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
