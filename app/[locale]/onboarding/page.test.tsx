// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import authMessages from '@/messages/es/auth.json';
import commonMessages from '@/messages/es/common.json';

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockUpdateProfile = vi.fn();
const mockUpdateUser = vi.fn();
const mockGetUser = vi.fn();
const mockProfileSingle = vi.fn();
const mockStylesOrder = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

vi.mock('@/lib/profiles/actions', () => ({
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
  upgradeToProfesor: vi.fn(),
}));

vi.mock('@/lib/profiles/imageActions', () => ({
  uploadProfileImage: vi.fn(),
}));

vi.mock('@/lib/analytics', () => ({
  trackSignUp: vi.fn(),
  trackOnboardingStepComplete: vi.fn(),
  trackOnboardingComplete: vi.fn(),
}));

vi.mock('@/components/CountrySelect', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <input aria-label="Nacionalidad" value={value} onChange={e => onChange(e.target.value)} />
  ),
}));

vi.mock('@/components/PhoneCountrySelect', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <select aria-label="Prefijo" value={value} onChange={e => onChange(e.target.value)}>
      <option value="+51">+51</option>
    </select>
  ),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: {
      getUser: (...args: unknown[]) => mockGetUser(...args),
      updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    },
    from: (table: string) => {
      if (table === 'dance_styles') {
        return {
          select: () => ({
            is: () => ({
              order: () => mockStylesOrder(),
            }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: () => mockProfileSingle(),
            }),
          }),
        };
      }
      return {};
    },
  }),
}));

import OnboardingPage from './page';

const messages = { auth: authMessages, common: commonMessages };
function render(ui: React.ReactElement) {
  return rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe('OnboardingPage ([B1] show_whatsapp default & [M3] updateUser error)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'teacher-1', user_metadata: {}, app_metadata: { provider: 'email' } } },
    });
    mockStylesOrder.mockResolvedValue({
      data: [{ name: 'Salsa', translations: null }],
    });
    mockProfileSingle.mockResolvedValue({
      data: {
        role: 'profesor',
        name: 'Profe Ana',
        bio: null,
        whatsapp: null,
        show_whatsapp: null,
        instagram: null,
        tiktok: null,
        youtube: null,
        website: null,
        years_experience: null,
        nationality: 'Perú',
        photo_url: null,
        photo_position: null,
        photo_zoom: null,
      },
    });
    mockUpdateProfile.mockResolvedValue(undefined);
    mockUpdateUser.mockResolvedValue({ data: {}, error: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('defaults showWhatsappPublic to unchecked (false) for profesor even when DB has legacy show_whatsapp=true with whatsapp=null, and blocks redirect if updateUser fails', async () => {
    mockProfileSingle.mockResolvedValue({
      data: {
        role: 'profesor',
        name: 'Profe Ana',
        bio: null,
        whatsapp: null,
        show_whatsapp: true,
        instagram: null,
        tiktok: null,
        youtube: null,
        website: null,
        years_experience: null,
        nationality: 'Perú',
        photo_url: null,
        photo_position: null,
        photo_zoom: null,
      },
    });
    mockUpdateUser.mockResolvedValue({ data: null, error: { message: 'update failed' } });
    render(<OnboardingPage />);

    // Step 0 -> Step 1
    const nextBtn = await screen.findByRole('button', { name: /Continuar/i });
    fireEvent.click(nextBtn);

    // Step 1: verify showWhatsappPublic checkbox starts unchecked (false)
    const checkbox = (await screen.findByRole('checkbox')) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(screen.getByText(/comunicaciones importantes de Kynea/i)).toBeDefined();
    expect(screen.queryByText(/reservas/i)).toBeNull();

    const waInput = screen.getByPlaceholderText('999 999 999');
    fireEvent.change(waInput, { target: { value: '987654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    // Step 2: select style -> Step 3
    fireEvent.click(await screen.findByRole('button', { name: 'Salsa' }));
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    // Step 3: accept rules and finish
    const rulesCheckbox = await screen.findByRole('checkbox');
    fireEvent.click(rulesCheckbox);
    fireEvent.click(screen.getByRole('button', { name: /Guardar y entrar/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          whatsapp: '+51987654321',
          show_whatsapp: false,
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText(/actualizar tu sesión/i)).toBeDefined();
    });
    expect(mockUpdateUser).toHaveBeenCalledTimes(2);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('renders CompleteWhatsAppView for an is_admin user without WhatsApp (even with onboarding_done=false and legacy show_whatsapp=true) with checkbox unchecked and avoids redirect loops', async () => {
    mockGetUser.mockResolvedValue({
      data: { user: { id: 'admin-1', user_metadata: { onboarding_done: false }, app_metadata: { provider: 'email' } } },
    });
    mockProfileSingle.mockResolvedValue({
      data: {
        role: 'profesor',
        is_admin: true,
        name: 'José Admin',
        bio: null,
        whatsapp: null,
        show_whatsapp: true,
        instagram: null,
        tiktok: null,
        youtube: null,
        website: null,
        years_experience: null,
        nationality: null,
        photo_url: null,
        photo_position: null,
        photo_zoom: null,
      },
    });

    render(<OnboardingPage />);

    const waInput = await screen.findByLabelText(/^WhatsApp/i);
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(mockReplace).not.toHaveBeenCalled();

    fireEvent.change(waInput, { target: { value: '987654321' } });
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
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
  });
});
