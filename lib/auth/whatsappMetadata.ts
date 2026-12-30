/**
 * Version of the `whatsapp_completed` flag in Supabase `user_metadata`.
 * Bumped to 2 so existing `is_admin` accounts that previously received
 * `whatsapp_completed: true` without having `profiles.whatsapp` are
 * re-checked once against `profiles` in `proxy.ts`.
 */
export const WHATSAPP_METADATA_VERSION = 2;

export function isWhatsAppMetadataVerified(
  metadata: Record<string, unknown> | undefined | null,
): boolean {
  return (
    metadata?.whatsapp_completed === true &&
    metadata?.whatsapp_completed_v === WHATSAPP_METADATA_VERSION
  );
}

export function buildWhatsAppVerifiedMetadata(
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...extra,
    whatsapp_completed: true,
    whatsapp_completed_v: WHATSAPP_METADATA_VERSION,
  };
}

/**
 * Computes the minimal `user_metadata` patch to keep `onboarding_done` and
 * `whatsapp_completed` in sync with `profiles`.
 *
 * - `whatsapp_completed: true` is ONLY set when `hasWhatsapp` is true (never just for `isAdmin`).
 * - Stale `whatsapp_completed: true` (from previous admin exemption) is reset to `false` when `!hasWhatsapp`.
 * - `isAdmin` remains exempt from `onboarding_done !== true`.
 */
export function buildProfileAuthMetadataSync(params: {
  userMetadata: Record<string, unknown> | undefined | null;
  hasWhatsapp: boolean;
  isAdmin: boolean;
}): Record<string, unknown> | null {
  const { userMetadata, hasWhatsapp, isAdmin } = params;
  const data: Record<string, unknown> = {};

  if (hasWhatsapp && !isWhatsAppMetadataVerified(userMetadata)) {
    data.whatsapp_completed = true;
    data.whatsapp_completed_v = WHATSAPP_METADATA_VERSION;
  } else if (!hasWhatsapp && userMetadata?.whatsapp_completed === true) {
    data.whatsapp_completed = false;
  }

  if (isAdmin && userMetadata?.onboarding_done !== true) {
    data.onboarding_done = true;
  }

  return Object.keys(data).length > 0 ? data : null;
}
