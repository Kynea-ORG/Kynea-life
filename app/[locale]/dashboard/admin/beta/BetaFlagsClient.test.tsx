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
  mockPreviewRevoke,
  mockRevokeAccess,
  mockPreviewRoleRevoke,
  mockRevokeRoleAccess,
} = vi.hoisted(() => ({
  mockUpdateConfig: vi.fn(),
  mockSetUserFlag: vi.fn(),
  mockSearchUsers: vi.fn(),
  mockSearchBetaTesters: vi.fn(),
  mockSetBetaTester: vi.fn(),
  mockListBulkUsers: vi.fn(),
  mockPreviewRevoke: vi.fn(),
  mockRevokeAccess: vi.fn(),
  mockPreviewRoleRevoke: vi.fn(),
  mockRevokeRoleAccess: vi.fn(),
}));

vi.mock('@/lib/admin/flagActions', () => ({
  updateFeatureFlagConfig: mockUpdateConfig,
  setUserFeatureFlag: mockSetUserFlag,
  searchUsersForFlag: mockSearchUsers,
  searchBetaTesters: mockSearchBetaTesters,
  setBetaTester: mockSetBetaTester,
  listUsersForBulkFlagAction: mockListBulkUsers,
  previewBookingsRevocation: mockPreviewRevoke,
  revokeBookingsAccess: mockRevokeAccess,
  previewRoleBookingsRevocation: mockPreviewRoleRevoke,
  revokeRoleBookingsAccess: mockRevokeRoleAccess,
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
  mockPreviewRevoke.mockResolvedValue({
    ok: true,
    data: { userId: 'u2', userRole: 'academia', hasAccess: true, classesCount: 2, bookingsCount: 3 },
  });
  mockRevokeAccess.mockResolvedValue({
    ok: true,
    data: {
      auditId: 'aud-1',
      userId: 'u2',
      classesDisabled: 2,
      bookingsCancelled: 3,
      emailsEnqueued: 3,
      accessAction: 'override_false',
      overrideEnabled: false,
      isBetaTester: true,
      effectiveEnabled: false,
    },
  });
  mockPreviewRoleRevoke.mockResolvedValue({
    ok: true,
    data: {
      role: 'profesor',
      affectedUsers: 2,
      classesCount: 4,
      bookingsCount: 7,
      bulkAllowed: true,
      maxUsers: 200,
      maxBookings: 2000,
    },
  });
  mockRevokeRoleAccess.mockResolvedValue({
    ok: true,
    data: {
      role: 'profesor',
      usersRevoked: 2,
      classesDisabled: 4,
      bookingsCancelled: 7,
      emailsEnqueued: 7,
    },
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

  it('acumula cambios en borrador (roleModes + switches + modal) y Deshacer los descarta', () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    const alumGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Alumno' }));
    fireEvent.click(alumGroup.getByRole('radio', { name: 'Ninguno' }));

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('switch', { name: /Camila Profe/i }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    expect(screen.getByText('2 cambios sin guardar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Deshacer/i }));

    expect(screen.queryByRole('region', { name: 'Cambios pendientes' })).toBeNull();
    expect(alumGroup.getByRole('radio', { name: 'Todos' }).getAttribute('aria-checked')).toBe('true');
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

  it('KYN-10: revocar a una academia pide previsualización, deshabilita en "Revocando…" y solo apaga al terminar bien', async () => {
    let resolveRevoke!: (value: unknown) => void;
    mockRevokeAccess.mockImplementationOnce(
      () => new Promise((resolve) => { resolveRevoke = resolve; }),
    );
    mockPreviewRevoke.mockResolvedValueOnce({
      ok: true,
      data: { userId: 'u2', userRole: 'academia', hasAccess: true, classesCount: 3, bookingsCount: 5 },
    });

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
    const mateoSwitch = within(dialog).getByRole('switch', { name: /Mateo Tester/i }) as HTMLButtonElement;
    expect(mateoSwitch.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(mateoSwitch);

    const confirmDialog = await screen.findByRole('alertdialog');
    expect(mockPreviewRevoke).toHaveBeenCalledWith({ userId: 'u2' });
    expect(confirmDialog.textContent).toContain('3 clases');
    expect(confirmDialog.textContent).toContain('5 reservas vigentes');

    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Revocar acceso' }));

    // Durante el proceso: switch deshabilitado en estado revocando y todavía encendido
    await waitFor(() => {
      expect(mateoSwitch.disabled).toBe(true);
      expect(mateoSwitch.getAttribute('aria-checked')).toBe('true');
      expect(within(dialog).getByText('Revocando…')).toBeTruthy();
    });

    resolveRevoke({
      ok: true,
      data: {
        auditId: 'aud-9',
        userId: 'u2',
        classesDisabled: 3,
        bookingsCancelled: 5,
        emailsEnqueued: 5,
        accessAction: 'override_false',
        overrideEnabled: false,
        isBetaTester: true,
        effectiveEnabled: false,
      },
    });

    await waitFor(() => {
      expect(mateoSwitch.disabled).toBe(false);
      expect(mateoSwitch.getAttribute('aria-checked')).toBe('false');
      expect(within(dialog).getByRole('status').textContent).toContain('3 clases actualizadas');
    });

    // Reactivación posterior: no dispara previsualización ni revocación, solo borrador para volver a habilitar
    fireEvent.click(mateoSwitch);
    expect(mockPreviewRevoke).toHaveBeenCalledTimes(1);
    expect(mateoSwitch.getAttribute('aria-checked')).toBe('true');
  });

  it('KYN-10 rollback: si falla revokeBookingsAccess, el switch vuelve encendido y muestra error', async () => {
    mockPreviewRevoke.mockResolvedValueOnce({
      ok: true,
      data: { userId: 'u2', userRole: 'academia', hasAccess: true, classesCount: 1, bookingsCount: 2 },
    });
    mockRevokeAccess.mockResolvedValueOnce({ ok: false, error: 'Error transaccional en DB' });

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
    const mateoSwitch = within(dialog).getByRole('switch', { name: /Mateo Tester/i }) as HTMLButtonElement;
    fireEvent.click(mateoSwitch);

    const confirmDialog = await screen.findByRole('alertdialog');
    expect(confirmDialog.textContent).toContain('1 clase');
    expect(confirmDialog.textContent).toContain('2 reservas vigentes');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Revocar acceso' }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert').textContent).toContain('Error transaccional en DB');
      expect(mateoSwitch.disabled).toBe(false);
      expect(mateoSwitch.getAttribute('aria-checked')).toBe('true');
    });
  });

  it('KYN-10 cambio masivo por rol: muestra totales y ejecuta en lote si es viable; bloquea si supera el límite', async () => {
    // 1. Caso no viable: bloquea el cambio masivo y exige revocación individual
    mockPreviewRoleRevoke.mockResolvedValueOnce({
      ok: true,
      data: {
        role: 'profesor',
        affectedUsers: 250,
        classesCount: 400,
        bookingsCount: 2500,
        bulkAllowed: false,
        maxUsers: 200,
        maxBookings: 2000,
      },
    });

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

    const blockedDialog = await screen.findByRole('alertdialog');
    expect(blockedDialog.textContent).toContain('Revocación masiva no viable');
    expect(within(blockedDialog).queryByRole('button', { name: 'Confirmar y revocar' })).toBeNull();
    fireEvent.click(within(blockedDialog).getByRole('button', { name: 'Entendido' }));
    expect(profGroup.getByRole('radio', { name: 'Solo elegidos' }).getAttribute('aria-checked')).toBe('true');
    expect(mockRevokeRoleAccess).not.toHaveBeenCalled();

    // 2. Caso viable: Academia -> Ninguno confirma totales y actualiza rol al terminar bien
    mockPreviewRoleRevoke.mockResolvedValueOnce({
      ok: true,
      data: {
        role: 'academia',
        affectedUsers: 2,
        classesCount: 5,
        bookingsCount: 9,
        bulkAllowed: true,
        maxUsers: 200,
        maxBookings: 2000,
      },
    });
    mockRevokeRoleAccess.mockResolvedValueOnce({
      ok: true,
      data: {
        role: 'academia',
        usersRevoked: 2,
        classesDisabled: 5,
        bookingsCancelled: 9,
        emailsEnqueued: 9,
      },
    });

    const acadGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Academia' }));
    fireEvent.click(acadGroup.getByRole('radio', { name: 'Ninguno' }));

    const confirmRoleDialog = await screen.findByRole('alertdialog');
    expect(confirmRoleDialog.textContent).toContain('2 cuentas');
    expect(confirmRoleDialog.textContent).toContain('5 clases');
    expect(confirmRoleDialog.textContent).toContain('9 reservas vigentes');
    fireEvent.click(within(confirmRoleDialog).getByRole('button', { name: 'Confirmar y revocar' }));

    await waitFor(() => {
      expect(mockRevokeRoleAccess).toHaveBeenCalledWith({
        role: 'academia',
        setRoleModeNone: true,
        adminsAutoEnabled: true,
        betaTestersAutoEnabled: true,
      });
      expect(acadGroup.getByRole('radio', { name: 'Ninguno' }).getAttribute('aria-checked')).toBe('true');
    });
  });
});
