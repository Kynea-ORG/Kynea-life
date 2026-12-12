import type {
  FeatureFlagKey,
  FeatureFlagRole,
  FeatureFlagStatus,
  RoleAccessModes,
} from '@/lib/flags/registry';

export const ADMIN_FLAG_USERS_PAGE_SIZE = 20;

export type AdminFlagRoleFilter = FeatureFlagRole | 'creators' | 'all';

export interface AdminFeatureFlagItem {
  key: FeatureFlagKey;
  name: string;
  description: string;
  tags: string[];
  roleModes: RoleAccessModes;
  status: FeatureFlagStatus;
  allowedRoles: FeatureFlagRole[];
  adminsAutoEnabled: boolean;
  betaTestersAutoEnabled: boolean;
  activeOverridesCount: number;
  blockedOverridesCount: number;
  updatedAt: string | null;
}

export interface AdminFlagUserRow {
  id: string;
  name: string | null;
  email: string | null;
  role: FeatureFlagRole | string | null;
  photoUrl: string | null;
  isAdmin: boolean;
  isBetaTester: boolean;
  overrideEnabled: boolean | null;
  overrideNote: string | null;
  overrideUpdatedAt: string | null;
  effectiveEnabled: boolean;
}

export interface AdminFlagUsersPage {
  users: AdminFlagUserRow[];
  total: number;
  page: number;
  totalPages: number;
}

export interface AdminBetaTesterRow {
  id: string;
  name: string | null;
  email: string | null;
  role: FeatureFlagRole | string | null;
  photoUrl: string | null;
  isAdmin: boolean;
  isBetaTester: boolean;
  betaNote: string | null;
  grantedAt: string | null;
}

export interface AdminBetaTestersPage {
  users: AdminBetaTesterRow[];
  total: number;
  page: number;
  totalPages: number;
}

export interface BulkFlagUserTarget {
  id: string;
  role: FeatureFlagRole;
  isAdmin: boolean;
  isBetaTester: boolean;
  overrideEnabled: boolean | null;
}
