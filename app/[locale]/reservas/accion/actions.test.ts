import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockExecuteBookingActionByToken = vi.fn();
const mockEnqueueBookingApprovedEmail = vi.fn();
const mockEnqueueCancellationEmails = vi.fn();
const mockDispatchOutbox = vi.fn();
const mockRevalidateLocalizedPath = vi.fn();
const mockSafeRevalidateTag = vi.fn();

vi.mock('next/server', () => ({
  after: vi.fn((fn: () => void) => fn),
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: vi.fn(() => ({})),
}));

vi.mock('@/lib/bookings/tokens', () => ({
  executeBookingActionByToken: (...args: unknown[]) => mockExecuteBookingActionByToken(...args),
}));

vi.mock('@/lib/email/confirmations', () => ({
  enqueueBookingApprovedEmail: (...args: unknown[]) => mockEnqueueBookingApprovedEmail(...args),
}));

vi.mock('@/lib/email/cancellations', () => ({
  enqueueCancellationEmails: (...args: unknown[]) => mockEnqueueCancellationEmails(...args),
}));

vi.mock('@/lib/email/send', () => ({
  dispatchOutbox: (...args: unknown[]) => mockDispatchOutbox(...args),
}));

vi.mock('@/lib/cache', () => ({
  revalidateLocalizedPath: (...args: unknown[]) => mockRevalidateLocalizedPath(...args),
  safeRevalidateTag: (...args: unknown[]) => mockSafeRevalidateTag(...args),
}));

vi.mock('@/lib/i18n/actionLocale', () => ({
  getActionLocale: vi.fn(async () => 'es'),
}));

import { submitBookingTokenAction } from './actions';
import { tServerError } from '@/lib/i18n/actionErrors';

describe('submitBookingTokenAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna error genérico (booking.UNKNOWN) sin encolar correos cuando hay db_error', async () => {
    mockExecuteBookingActionByToken.mockResolvedValue({ ok: false, reason: 'db_error' });

    const res = await submitBookingTokenAction('abcdefghijklmnopqrstuvwxyz123456', 'confirm');

    expect(res).toEqual({
      ok: false,
      message: tServerError('booking.UNKNOWN', undefined, 'es'),
    });
    expect(mockEnqueueBookingApprovedEmail).not.toHaveBeenCalled();
    expect(mockEnqueueCancellationEmails).not.toHaveBeenCalled();
    expect(mockRevalidateLocalizedPath).not.toHaveBeenCalled();
  });

  it('mapea expired e invalid a sus mensajes específicos', async () => {
    mockExecuteBookingActionByToken.mockResolvedValueOnce({ ok: false, reason: 'expired' });
    expect(await submitBookingTokenAction('abcdefghijklmnopqrstuvwxyz123456', 'confirm')).toEqual({
      ok: false,
      message: tServerError('booking.tokenExpired', undefined, 'es'),
    });

    mockExecuteBookingActionByToken.mockResolvedValueOnce({ ok: false, reason: 'invalid' });
    expect(await submitBookingTokenAction('abcdefghijklmnopqrstuvwxyz123456', 'confirm')).toEqual({
      ok: false,
      message: tServerError('booking.tokenUnavailable', undefined, 'es'),
    });
  });
});
