// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import authMessages from '@/messages/es/auth.json';
import commonMessages from '@/messages/es/common.json';

const mockPush = vi.fn();
const mockUpdateProfile = vi.fn();
const mockUpdateUser = vi.fn();
const mockTrackOnboardingComplete = vi.fn();

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock('@/lib/profiles/actions', () => ({
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
  }),
}));

vi.mock('@/lib/analytics', () => ({
  trackOnboardingComplete: (...args: unknown[]) => mockTrackOnboardingComplete(...args),
}));

import AlumnoWelcome from './AlumnoWelcome';

const messages = { auth: authMessages, common: commonMessages };
function render(ui: React.ReactElement) {
  return rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe('AlumnoWelcome', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpdateUser.mockResolvedValue({ data: {}, error: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('jumps to the mandatory WhatsApp step on Omitir without finishing onboarding', () => {
    render(<AlumnoWelcome redirectTo="/clases" />);

    fireEvent.click(screen.getByRole('button', { name: /Omitir/i }));

    expect(screen.getByText(/Agrega tu WhatsApp/i)).toBeDefined();
    expect(screen.getByText(/Tu número es privado/i)).toBeDefined();
    expect(screen.getByText(/comunicaciones importantes de Kynea/i)).toBeDefined();
    expect(screen.queryByRole('button', { name: /Omitir/i })).toBeNull();
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('blocks submission when WhatsApp is empty or invalid', async () => {
    render(<AlumnoWelcome redirectTo="/clases" />);
    fireEvent.click(screen.getByRole('button', { name: /Omitir/i }));

    fireEvent.click(screen.getByRole('button', { name: /Guardar y explorar clases/i }));
    expect(screen.getByRole('alert').textContent).toContain('WhatsApp');
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();

    const input = screen.getByLabelText(/WhatsApp/i);
    fireEvent.change(input, { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y explorar clases/i }));
    expect(screen.getByRole('alert').textContent).toContain('7 y 15');
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });

  it('saves WhatsApp with show_whatsapp=false, marks onboarding_done and whatsapp_completed, and redirects', async () => {
    render(<AlumnoWelcome redirectTo="/clases/salsa-1" />);
    fireEvent.click(screen.getByRole('button', { name: /Omitir/i }));

    const input = screen.getByLabelText(/WhatsApp/i);
    fireEvent.change(input, { target: { value: '999888777' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y explorar clases/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith({
        whatsapp: '+51999888777',
        show_whatsapp: false,
      });
    });
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { onboarding_done: true, whatsapp_completed: true, whatsapp_completed_v: 2 },
    });
    expect(mockTrackOnboardingComplete).toHaveBeenCalledWith({ role: 'alumno', skipped: true });
    expect(mockPush).toHaveBeenCalledWith('/clases/salsa-1');
  });

  it('shows error and does not redirect when supabase.auth.updateUser fails', async () => {
    mockUpdateUser.mockResolvedValue({ data: null, error: { message: 'auth failure' } });
    render(<AlumnoWelcome redirectTo="/clases" />);
    fireEvent.click(screen.getByRole('button', { name: /Omitir/i }));

    fireEvent.change(screen.getByLabelText(/WhatsApp/i), { target: { value: '999888777' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y explorar clases/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('actualizar tu sesión');
    });
    expect(mockUpdateUser).toHaveBeenCalledTimes(2);
    expect(mockTrackOnboardingComplete).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
