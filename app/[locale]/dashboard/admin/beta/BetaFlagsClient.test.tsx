// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import esDashboard from '@/messages/es/dashboard.json';
import enDashboard from '@/messages/en/dashboard.json';
import ptDashboard from '@/messages/pt/dashboard.json';

const render = (ui: React.ReactElement) =>
  rtlRender(
    <NextIntlClientProvider locale="es" messages={{ dashboard: esDashboard }}>
      {ui}
    </NextIntlClientProvider>,
  );

const renderIn = (
  locale: 'en' | 'pt',
  messages: typeof enDashboard,
  ui: React.ReactElement,
) =>
  rtlRender(
    <NextIntlClientProvider locale={locale} messages={{ dashboard: messages }}>
      {ui}
    </NextIntlClientProvider>,
  );

const {
  mockUpdateConfig,
  mockSetUserFlag,
  mockSearchUsers,
  mockSearchBetaTesters,
  mockSetBetaTester,
  mockListBulkUsers,
} = vi.hoisted(() => ({
  mockUpdateConfig: vi.fn(),
  mockSetUserFlag: vi.fn(),
  mockSearchUsers: vi.fn(),
  mockSearchBetaTesters: vi.fn(),
  mockSetBetaTester: vi.fn(),
  mockListBulkUsers: vi.fn(),
}));

vi.mock('@/lib/admin/flagActions', () => ({
  updateFeatureFlagConfig: mockUpdateConfig,
  setUserFeatureFlag: mockSetUserFlag,
  searchUsersForFlag: mockSearchUsers,
  searchBetaTesters: mockSearchBetaTesters,
  setBetaTester: mockSetBetaTester,
  listUsersForBulkFlagAction: mockListBulkUsers,
}));

import BetaFlagsClient from './BetaFlagsClient';
import type {
  AdminBetaTestersPage,
  AdminFeatureFlagItem,
  AdminFlagUsersPage,
} from '@/lib/admin/flagTypes';

afterEach(cleanup);

const INITIAL_FLAG: AdminFeatureFlagItem = {
  key: 'bookings',
  name: 'Reservas en Kynea',
  description: 'Activar y gestionar reservas en clases.',
  tags: ['Profesores y academias', 'Gestión de reservas', 'Abierto a alumnos'],
  roleModes: { profesor: 'selected', academia: 'selected', alumno: 'all' },
  status: 'beta',
  allowedRoles: ['profesor', 'academia', 'alumno'],
  adminsAutoEnabled: true,
  betaTestersAutoEnabled: true,
  activeOverridesCount: 0,
  blockedOverridesCount: 0,
  updatedAt: null,
};

const INITIAL_USERS: AdminFlagUsersPage = {
  users: [
    {
      id: 'u2',
      name: 'Mateo Tester',
      email: 'mateo@kynea.dance',
      role: 'academia',
      photoUrl: null,
      isAdmin: false,
      isBetaTester: true,
      overrideEnabled: null,
      overrideNote: null,
      overrideUpdatedAt: null,
      effectiveEnabled: true,
    },
    {
      id: 'u1',
      name: 'Camila Profe',
      email: 'camila@kynea.dance',
      role: 'profesor',
      photoUrl: null,
      isAdmin: false,
      isBetaTester: false,
      overrideEnabled: null,
      overrideNote: null,
      overrideUpdatedAt: null,
      effectiveEnabled: false,
    },
  ],
  total: 2,
  page: 1,
  totalPages: 1,
};

const INITIAL_TESTERS: AdminBetaTestersPage = {
  users: [
    {
      id: 'u1',
      name: 'Camila Profe',
      email: 'camila@kynea.dance',
      role: 'profesor',
      photoUrl: null,
      isAdmin: false,
      isBetaTester: false,
      betaNote: null,
      grantedAt: null,
    },
    {
      id: 'u2',
      name: 'Mateo Tester',
      email: 'mateo@kynea.dance',
      role: 'academia',
      photoUrl: null,
      isAdmin: false,
      isBetaTester: true,
      betaNote: 'Piloto inicial',
      grantedAt: '2026-11-28T00:00:00Z',
    },
  ],
  total: 2,
  page: 1,
  totalPages: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUpdateConfig.mockResolvedValue({ ok: true });
  mockSetUserFlag.mockResolvedValue({ ok: true });
  mockSearchUsers.mockResolvedValue({ ok: true, data: INITIAL_USERS });
  mockSearchBetaTesters.mockResolvedValue({ ok: true, data: INITIAL_TESTERS });
  mockSetBetaTester.mockResolvedValue({ ok: true });
  mockListBulkUsers.mockResolvedValue({
    ok: true,
    data: [
      { id: 'u1', role: 'profesor', isAdmin: false, isBetaTester: false, overrideEnabled: null },
      { id: 'u2', role: 'academia', isAdmin: false, isBetaTester: true, overrideEnabled: null },
      { id: 'u3', role: 'profesor', isAdmin: false, isBetaTester: false, overrideEnabled: null },
    ],
  });
});

describe('BetaFlagsClient', () => {
  it('muestra "Acceso por rol" con 3 selectores y deshabilita "Gestionar usuarios" si ningún rol está en Solo elegidos', () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    const profGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Profesor' }));
    const acadGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Academia' }));
    const alumGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Alumno' }));

    expect(profGroup.getByRole('radio', { name: 'Solo elegidos' }).getAttribute('aria-checked')).toBe('true');
    expect(acadGroup.getByRole('radio', { name: 'Solo elegidos' }).getAttribute('aria-checked')).toBe('true');
    expect(alumGroup.getByRole('radio', { name: 'Todos' }).getAttribute('aria-checked')).toBe('true');

    // Al pasar Profesor y Academia a Todos (ya no queda ningún rol en Solo elegidos), el modal se deshabilita
    fireEvent.click(profGroup.getByRole('radio', { name: 'Todos' }));
    fireEvent.click(acadGroup.getByRole('radio', { name: 'Todos' }));

    expect(screen.getByText('Global')).toBeTruthy();
    expect(screen.getByText('Solo disponible para roles en Solo elegidos')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Gestionar usuarios' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('en el modal solo muestra roles en Solo elegidos (oculta Alumnos cuando Alumno está en Todos)', async () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    // Con bookings default (profesor/academia = selected, alumno = all), Alumnos NO aparece en el modal
    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    let dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('tab', { name: 'Alumnos' })).toBeNull();
    expect(within(dialog).getByRole('tab', { name: 'Profesores' }).getAttribute('aria-selected')).toBe('true');
    expect(within(dialog).getByRole('tab', { name: 'Academias' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Listo' }));

    // Al pasar Alumno a Solo elegidos, aparecen los 3 roles separados en una sola fila
    const alumGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Alumno' }));
    fireEvent.click(alumGroup.getByRole('radio', { name: 'Solo elegidos' }));

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('tab', { name: 'Profesores' })).toBeTruthy();
    expect(within(dialog).getByRole('tab', { name: 'Academias' })).toBeTruthy();
    const alumnosTab = within(dialog).getByRole('tab', { name: 'Alumnos' });

    fireEvent.click(alumnosTab);
    await waitFor(() => {
      expect(mockSearchUsers).toHaveBeenCalledWith(expect.objectContaining({ role: 'alumno', page: 1 }));
    });
  });

  it('Seleccionar todos y Quitar todos aplican cambios masivos en borrador abarcando todas las páginas y se guardan con Guardar', async () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');

    // Seleccionar todos marca u1 y u3 del rol activo (profesor); u2 ya hereda como beta tester
    fireEvent.click(within(dialog).getByRole('button', { name: 'Seleccionar todos' }));

    await waitFor(() => {
      expect(mockListBulkUsers).toHaveBeenCalledWith({ key: 'bookings', role: 'profesor' });
    });

    // Camila (u1) pasa a activa en borrador, y además u3 (página 2) entra al borrador => 2 cambios
    expect(within(dialog).getByRole('switch', { name: /Camila Profe/i }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('2 cambios sin guardar')).toBeTruthy();

    // Ahora apaga puntualmente a Camila (vuelve a su baseline null -> queda solo u3 en borrador)
    fireEvent.click(within(dialog).getByRole('switch', { name: /Camila Profe/i }));
    expect(screen.getByText('1 cambio sin guardar')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Listo' }));
    expect(mockSetUserFlag).not.toHaveBeenCalled();

    // Al pulsar Guardar persiste u3
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));
    await waitFor(() => {
      expect(mockSetUserFlag).toHaveBeenCalledWith({
        key: 'bookings',
        userId: 'u3',
        enabled: true,
        note: null,
      });
    });
  });

  it('acumula cambios en borrador (roleModes + switches + modal + beta testers) y Deshacer los descarta', () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    const profGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Profesor' }));
    fireEvent.click(profGroup.getByRole('radio', { name: 'Ninguno' }));

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('switch', { name: /Mateo Tester/i }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    expect(screen.getByText('2 cambios sin guardar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Deshacer/i }));

    expect(screen.queryByRole('region', { name: 'Cambios pendientes' })).toBeNull();
    expect(profGroup.getByRole('radio', { name: 'Solo elegidos' }).getAttribute('aria-checked')).toBe('true');
    expect(mockUpdateConfig).not.toHaveBeenCalled();
    expect(mockSetUserFlag).not.toHaveBeenCalled();
  });

  it('traduce nombre, descripción y tags del flag en inglés', () => {
    renderIn(
      'en',
      enDashboard,
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Bookings on Kynea' })).toBeTruthy();
    expect(screen.getByText('Enable and manage class bookings.')).toBeTruthy();
    expect(screen.getByText('Teachers and academies')).toBeTruthy();
    expect(screen.getByText('Booking management')).toBeTruthy();
    expect(screen.queryByText('Reservas en Kynea')).toBeNull();
  });

  it('traduce nombre, descripción y tags del flag en portugués', () => {
    renderIn(
      'pt',
      ptDashboard,
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Reservas na Kynea' })).toBeTruthy();
    expect(screen.getByText('Ative e gerencie reservas em aulas.')).toBeTruthy();
    expect(screen.getByText('Professores e academias')).toBeTruthy();
    expect(screen.getByText('Gestão de reservas')).toBeTruthy();
    expect(screen.queryByText('Reservas en Kynea')).toBeNull();
  });

  it('si falla Guardar, muestra alerta y conserva el borrador pendiente', async () => {
    mockSetUserFlag.mockResolvedValueOnce({ ok: false, error: 'Error remoto' });
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('switch', { name: /Camila Profe/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Listo' }));

    expect(screen.getByText('1 con acceso')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Error remoto');
      expect(screen.getByText('1 cambio sin guardar')).toBeTruthy();
    });
  });
});
