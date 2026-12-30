// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import dashboardMessages from '@/messages/es/dashboard.json';
import commonMessages from '@/messages/es/common.json';

const mockUpdateProfile = vi.fn();
const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

vi.mock('@/lib/profiles/actions', () => ({
  updateProfile: (...args: unknown[]) => mockUpdateProfile(...args),
}));

vi.mock('@/lib/profiles/imageActions', () => ({
  uploadProfileImage: vi.fn(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { signOut: vi.fn() },
    storage: { from: () => ({ remove: vi.fn() }) },
  }),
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

import PerfilClient from './PerfilClient';

const messages = { dashboard: dashboardMessages, common: commonMessages };
function render(ui: React.ReactElement) {
  return rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const baseProfile = {
  name: 'Camila',
  bio: 'Bailarina',
  nationality: 'Perú',
  years_experience: 3,
  ruc: null,
  whatsapp: '+51987654321',
  instagram: 'camila.dance',
  tiktok: null,
  youtube: null,
  website: null,
  photo_url: null,
  photo_position: null,
  photo_zoom: null,
  team_size: null,
  branch_count: null,
  cover_image_url: null,
  cover_image_position: null,
  cover_image_zoom: null,
  profile_styles: null,
};

describe('PerfilClient WhatsApp validation across all roles', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateProfile.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
  });

  it.each(['alumno', 'profesor', 'academia'] as const)(
    'blocks clearing or saving invalid WhatsApp for %s and saves valid numbers',
    async role => {
      render(
        <PerfilClient
          role={role}
          profile={baseProfile}
          primaryVenue={null}
          danceStyles={[]}
        />,
      );

      const waInput = screen.getByLabelText(/WhatsApp/i) as HTMLInputElement;
      expect(waInput.value).toBe('987654321');

      // Clearing WhatsApp must be blocked even when Instagram is filled
      fireEvent.change(waInput, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));
      expect(screen.getByText(/Ingresa tu número de WhatsApp/i)).toBeDefined();
      expect(mockUpdateProfile).not.toHaveBeenCalled();

      // Short invalid number must be blocked
      fireEvent.change(waInput, { target: { value: '123' } });
      fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));
      expect(screen.getByText(/7 y 15/i)).toBeDefined();
      expect(mockUpdateProfile).not.toHaveBeenCalled();

      // Valid number saves with dial code
      fireEvent.change(waInput, { target: { value: '912345678' } });
      fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));
      await waitFor(() => {
        expect(mockUpdateProfile).toHaveBeenCalledWith(
          expect.objectContaining({ whatsapp: '+51912345678' }),
        );
      });
    },
  );

  it('marks only WhatsApp as required (not Instagram) and shows updated requiredNote copy', () => {
    render(
      <PerfilClient
        role="profesor"
        profile={baseProfile}
        primaryVenue={null}
        danceStyles={[]}
      />,
    );

    expect(screen.getByText(/WhatsApp es obligatorio/i)).toBeDefined();
    expect(screen.queryByText(/Al menos WhatsApp o Instagram/i)).toBeNull();

    const waLabel = screen.getByLabelText(/WhatsApp/i).closest('div')?.parentElement?.querySelector('label');
    expect(waLabel?.textContent).toContain('*');

    const igInput = screen.getByLabelText(/^Instagram$/i);
    const igLabel = igInput.closest('div')?.parentElement?.querySelector('label');
    expect(igLabel?.textContent?.trim()).toBe('Instagram');
    expect(igLabel?.textContent).not.toContain('*');
  });

  it('shows updated student WhatsApp privacy notice without mentioning reservas', () => {
    render(
      <PerfilClient
        role="alumno"
        profile={baseProfile}
        primaryVenue={null}
        danceStyles={[]}
      />,
    );

    expect(screen.getByText(/comunicaciones importantes de Kynea/i)).toBeDefined();
    expect(screen.queryByText(/reservas/i)).toBeNull();
  });
});
