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

export type BookingsCreatorRole = 'profesor' | 'academia';

export interface BookingsRevocationPreview {
  userId: string;
  userRole: string | null;
  hasAccess: boolean;
  classesCount: number;
  bookingsCount: number;
}

export interface BookingsRevocationResult {
  auditId: string;
  userId: string;
  classesDisabled: number;
  bookingsCancelled: number;
  emailsEnqueued: number;
  accessAction: string;
  overrideEnabled: boolean | null;
  isBetaTester: boolean;
  effectiveEnabled: boolean;
}

export interface RoleBookingsRevocationPreview {
  role: BookingsCreatorRole;
  affectedUsers: number;
  classesCount: number;
  bookingsCount: number;
  bulkAllowed: boolean;
  maxUsers: number;
  maxBookings: number;
}

export interface RoleBookingsRevocationResult {
  role: BookingsCreatorRole;
  usersRevoked: number;
  classesDisabled: number;
  bookingsCancelled: number;
  emailsEnqueued: number;
}
