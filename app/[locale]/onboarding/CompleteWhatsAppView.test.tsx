// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import authMessages from '@/messages/es/auth.json';
import commonMessages from '@/messages/es/common.json';

const mockPush = vi.fn();
const mockUpdateProfile = vi.fn();
const mockUpdateUser = vi.fn();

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

import CompleteWhatsAppView from './CompleteWhatsAppView';

const messages = { auth: authMessages, common: commonMessages };
function render(ui: React.ReactElement) {
  return rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe('CompleteWhatsAppView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpdateUser.mockResolvedValue({ data: {}, error: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('for alumno, enforces show_whatsapp=false and does not show public toggle', async () => {
    render(<CompleteWhatsAppView role="alumno" redirectTo="/clases" />);

    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/Tu número es privado/i)).toBeDefined();

    fireEvent.change(screen.getByLabelText(/WhatsApp/i), { target: { value: '987654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y continuar/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith({
        whatsapp: '+51987654321',
        show_whatsapp: false,
      });
    });
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { onboarding_done: true, whatsapp_completed: true, whatsapp_completed_v: 2 },
    });
    expect(mockPush).toHaveBeenCalledWith('/clases');
  });

  it('for profesor, defaults show_whatsapp=false (opt-in) and allows opting in via checkbox', async () => {
    render(<CompleteWhatsAppView role="profesor" redirectTo="/dashboard" />);

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(screen.getByText(/comunicaciones importantes de Kynea/i)).toBeDefined();

    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);

    fireEvent.change(screen.getByLabelText(/^WhatsApp/i), { target: { value: '912345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y continuar/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith({
        whatsapp: '+51912345678',
        show_whatsapp: true,
      });
    });
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });

  it('for profesor with initialShowWhatsapp=true, does not overwrite show_whatsapp to false', async () => {
    render(<CompleteWhatsAppView role="profesor" redirectTo="/dashboard" initialShowWhatsapp={true} />);

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.change(screen.getByLabelText(/^WhatsApp/i), { target: { value: '912345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y continuar/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith({
        whatsapp: '+51912345678',
        show_whatsapp: true,
      });
    });
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });

  it('shows error and does not redirect when supabase.auth.updateUser fails', async () => {
    mockUpdateUser.mockResolvedValue({ data: null, error: { message: 'session sync failed' } });
    render(<CompleteWhatsAppView role="academia" redirectTo="/dashboard" />);

    fireEvent.change(screen.getByLabelText(/^WhatsApp/i), { target: { value: '912345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar y continuar/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('actualizar tu sesión');
    });
    expect(mockUpdateUser).toHaveBeenCalledTimes(2);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('rejects empty WhatsApp without saving', () => {
    render(<CompleteWhatsAppView role="academia" redirectTo="/dashboard" />);

    fireEvent.click(screen.getByRole('button', { name: /Guardar y continuar/i }));
    expect(screen.getByRole('alert').textContent).toContain('WhatsApp');
    expect(mockUpdateProfile).not.toHaveBeenCalled();
  });
});
