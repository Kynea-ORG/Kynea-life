import { hasLocale } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { DEFAULT_LOCALE, routing, type AppLocale } from '@/i18n/routing';
import {
  fetchAdminBetaTesters,
  fetchAdminFeatureFlags,
  fetchAdminFlagUsers,
} from '@/lib/admin/flagQueries';
import type { AdminFlagRoleFilter } from '@/lib/admin/flagTypes';
import {
  ALL_FEATURE_FLAG_ROLES,
  FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  isFeatureFlagKey,
  type FeatureFlagKey,
} from '@/lib/flags/registry';
import BetaFlagsClient from './BetaFlagsClient';

export const dynamic = 'force-dynamic';

export default async function AdminBetaPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ flag?: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale: AppLocale = hasLocale(routing.locales, rawLocale) ? rawLocale : DEFAULT_LOCALE;
  setRequestLocale(locale);

  const { flag: rawFlag } = await searchParams;
  const selectedKey: FeatureFlagKey =
    rawFlag && isFeatureFlagKey(rawFlag) ? rawFlag : FEATURE_FLAG_KEYS[0];

  const [flagsResult, initialBetaTesters] = await Promise.all([
    fetchAdminFeatureFlags(),
    fetchAdminBetaTesters({ page: 1 }),
  ]);

  const selectedFlag = flagsResult.flags.find((f) => f.key === selectedKey);
  const roleModes = selectedFlag?.roleModes ?? FEATURE_FLAGS[selectedKey].defaultRoleModes;
  const selectedRoles = ALL_FEATURE_FLAG_ROLES.filter((role) => roleModes[role] === 'selected');
  const initialRole: AdminFlagRoleFilter = selectedRoles[0] ?? 'profesor';

  const initialUsers =
    selectedRoles.length > 0
      ? await fetchAdminFlagUsers({
          flagKey: selectedKey,
          role: initialRole,
          page: 1,
        })
      : { users: [], total: 0, page: 1, totalPages: 1 };

  return (
    <BetaFlagsClient
      initialFlags={flagsResult.flags}
      initialSelectedKey={selectedKey}
      initialUsersPage={initialUsers}
      initialBetaTestersPage={initialBetaTesters}
      initialBetaTestersCount={flagsResult.betaTestersCount}
      migrationPending={flagsResult.migrationPending || Boolean(initialUsers.migrationPending)}
      betaTestersMigrationPending={
        flagsResult.betaTestersMigrationPending || Boolean(initialBetaTesters.migrationPending)
      }
      roleModesMigrationPending={flagsResult.roleModesMigrationPending}
    />
  );
}
