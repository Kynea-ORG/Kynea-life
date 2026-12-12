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
  mockFetchFlagSnapshot,
  mockFetchUserSnapshot,
  mockFetchTesterSnapshot,
  mockRefresh,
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
  mockFetchFlagSnapshot: vi.fn(),
  mockFetchUserSnapshot: vi.fn(),
  mockFetchTesterSnapshot: vi.fn(),
  mockRefresh: vi.fn(),
}));

vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: mockRefresh }),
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

vi.mock('@/lib/admin/flagConcurrency', () => ({
  fetchFlagRowSnapshot: mockFetchFlagSnapshot,
  fetchUserOverrideSnapshot: mockFetchUserSnapshot,
  fetchBetaTesterSnapshot: mockFetchTesterSnapshot,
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
  updatedAt: '2026-12-01T00:00:00.000Z',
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

// Dos profesores sin herencia (admin/beta) para probar saves directos y errores
// sin que el flujo transaccional de KYN-10 intercepte el switch.
const USERS_WITHOUT_INHERITANCE: AdminFlagUsersPage = {
  users: [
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
    {
      id: 'u3',
      name: 'Diego Profe',
      email: 'diego@kynea.dance',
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

// "Servidor" en memoria para que el preflight de concurrencia vea lo que las
// acciones realmente persisten (o lo que otro admin cambió).
const serverState = {
  flags: {} as Record<string, {
    roleModes: { profesor: string; academia: string; alumno: string };
    adminsAutoEnabled: boolean;
    betaTestersAutoEnabled: boolean;
    updatedAt: string | null;
  }>,
  overrides: {} as Record<string, {
    hasOverride: boolean;
    enabled: boolean | null;
    updatedAt: string | null;
  }>,
  testers: {} as Record<string, boolean>,
};

let clock = 0;
const nextTimestamp = () => new Date(Date.UTC(2026, 11, 1, 0, 0, clock++)).toISOString();

const overrideKey = (key: string, userId: string) => `${key}:${userId}`;

const seedServerState = () => {
  clock = 0;
  serverState.flags = {
    bookings: {
      roleModes: { ...INITIAL_FLAG.roleModes },
      adminsAutoEnabled: INITIAL_FLAG.adminsAutoEnabled,
      betaTestersAutoEnabled: INITIAL_FLAG.betaTestersAutoEnabled,
      updatedAt: INITIAL_FLAG.updatedAt,
    },
  };
  serverState.overrides = {};
  for (const user of INITIAL_USERS.users) {
    serverState.overrides[overrideKey('bookings', user.id)] = {
      hasOverride: user.overrideEnabled !== null,
      enabled: user.overrideEnabled,
      updatedAt: user.overrideEnabled === null ? null : nextTimestamp(),
    };
  }
  serverState.testers = Object.fromEntries(
    INITIAL_TESTERS.users.map((user) => [user.id, user.isBetaTester]),
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  seedServerState();

  mockUpdateConfig.mockImplementation(async (input) => {
    serverState.flags[input.key] = {
      roleModes: { ...input.roleModes },
      adminsAutoEnabled: input.adminsAutoEnabled,
      betaTestersAutoEnabled: input.betaTestersAutoEnabled,
      updatedAt: nextTimestamp(),
    };
    return { ok: true };
  });
  mockSetUserFlag.mockImplementation(async ({ key, userId, enabled }) => {
    serverState.overrides[overrideKey(key, userId)] = {
      hasOverride: enabled !== null,
      enabled,
      updatedAt: enabled === null ? null : nextTimestamp(),
    };
    return { ok: true };
  });
  mockSearchUsers.mockResolvedValue({ ok: true, data: INITIAL_USERS });
  mockSearchBetaTesters.mockResolvedValue({ ok: true, data: INITIAL_TESTERS });
  mockSetBetaTester.mockImplementation(async ({ userId, enabled }) => {
    serverState.testers[userId] = enabled;
    return { ok: true };
  });
  mockFetchFlagSnapshot.mockImplementation(async (key: string) => ({
    ok: true,
    data: { ...serverState.flags[key] },
  }));
  mockFetchUserSnapshot.mockImplementation(async (key: string, userId: string) => ({
    ok: true,
    data: {
      ...(serverState.overrides[overrideKey(key, userId)] ?? {
        hasOverride: false,
        enabled: null,
        updatedAt: null,
      }),
    },
  }));
  mockFetchTesterSnapshot.mockImplementation(async (userId: string) => ({
    ok: true,
    data: { isBetaTester: Boolean(serverState.testers[userId]) },
  }));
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
  it('muestra "Acceso por rol" con 3 selectores y deshabilita "Gestionar usuarios" si ningún rol está en Solo elegidos', async () => {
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

    // Cada switch guarda al instante; hay que esperar a que termine el anterior.
    fireEvent.click(profGroup.getByRole('radio', { name: 'Todos' }));
    await waitFor(() => {
      expect(mockUpdateConfig).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(acadGroup.getByRole('radio', { name: 'Todos' }));
    await waitFor(() => {
      expect(mockUpdateConfig).toHaveBeenCalledTimes(2);
    });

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

    // Al pasar Alumno a Solo elegidos (save directo), aparecen los 3 roles.
    const alumGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Alumno' }));
    fireEvent.click(alumGroup.getByRole('radio', { name: 'Solo elegidos' }));
    await waitFor(() => {
      expect(mockUpdateConfig).toHaveBeenCalledWith({
        key: 'bookings',
        roleModes: { profesor: 'selected', academia: 'selected', alumno: 'selected' },
        adminsAutoEnabled: true,
        betaTestersAutoEnabled: true,
      });
    });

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

  it('KYN-11: cada switch guarda con su propia acción y no toca las demás filas', async () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    // 1) Modo de rol: solo updateFeatureFlagConfig.
    const alumGroup = within(screen.getByRole('radiogroup', { name: 'Acceso para Alumno' }));
    fireEvent.click(alumGroup.getByRole('radio', { name: 'Ninguno' }));
    await waitFor(() => {
      expect(mockUpdateConfig).toHaveBeenCalledWith({
        key: 'bookings',
        roleModes: { profesor: 'selected', academia: 'selected', alumno: 'none' },
        adminsAutoEnabled: true,
        betaTestersAutoEnabled: true,
      });
    });
    expect(mockSetUserFlag).not.toHaveBeenCalled();
    expect(mockSetBetaTester).not.toHaveBeenCalled();

    // 2) Override de usuario: solo setUserFeatureFlag para esa fila.
    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('switch', { name: /Camila Profe/i }));
    await waitFor(() => {
      expect(mockSetUserFlag).toHaveBeenCalledWith({
        key: 'bookings',
        userId: 'u1',
        enabled: true,
        note: null,
      });
    });
    expect(mockUpdateConfig).toHaveBeenCalledTimes(1);
    expect(mockSetBetaTester).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Listo' }));

    // 3) Pertenencia beta: solo setBetaTester para esa fila.
    fireEvent.click(screen.getByRole('tab', { name: /Beta testers/i }));
    fireEvent.click(screen.getByRole('switch', { name: /Camila Profe/i }));
    await waitFor(() => {
      expect(mockSetBetaTester).toHaveBeenCalledWith({
        userId: 'u1',
        enabled: true,
        note: null,
      });
    });
    expect(mockUpdateConfig).toHaveBeenCalledTimes(1);
    expect(mockSetUserFlag).toHaveBeenCalledTimes(1);
  });

  it('KYN-11: si un switch falla, hace rollback y muestra el error solo en esa fila', async () => {
    mockSetUserFlag.mockImplementationOnce(async () => ({
      ok: false,
      error: 'Error remoto',
    }));

    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={USERS_WITHOUT_INHERITANCE}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');

    const camila = within(dialog).getByRole('switch', { name: /Camila Profe/i }) as HTMLButtonElement;
    fireEvent.click(camila);

    await waitFor(() => {
      expect(within(dialog).getByRole('alert').textContent).toContain('Error remoto');
      expect(camila.getAttribute('aria-checked')).toBe('false');
    });

    // El resto de la tabla sigue operativo: Diego se guarda sin tocar el error de Camila.
    const diego = within(dialog).getByRole('switch', { name: /Diego Profe/i }) as HTMLButtonElement;
    fireEvent.click(diego);

    await waitFor(() => {
      expect(diego.getAttribute('aria-checked')).toBe('true');
      expect(mockSetUserFlag).toHaveBeenLastCalledWith({
        key: 'bookings',
        userId: 'u3',
        enabled: true,
        note: null,
      });
    });
    expect(camila.getAttribute('aria-checked')).toBe('false');
    expect(within(dialog).getByRole('alert').textContent).toContain('Error remoto');
  });

  it('KYN-11: conflicto de versión en un override avisa, recarga esa fila y no pisa el cambio ajeno', async () => {
    mockSearchUsers.mockResolvedValue({ ok: true, data: USERS_WITHOUT_INHERITANCE });
    // Otro admin ya activó el override de Camila después de que cargáramos la página.
    serverState.overrides[overrideKey('bookings', 'u1')] = {
      hasOverride: true,
      enabled: true,
      updatedAt: nextTimestamp(),
    };

    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={USERS_WITHOUT_INHERITANCE}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Gestionar usuarios' }));
    const dialog = screen.getByRole('dialog');

    fireEvent.click(within(dialog).getByRole('switch', { name: /Camila Profe/i }));

    await waitFor(() => {
      expect(within(dialog).getByRole('alert').textContent).toContain('Otra persona cambió');
      expect(mockSearchUsers).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'bookings', page: 1 }),
      );
    });
    expect(mockSetUserFlag).not.toHaveBeenCalled();
    expect(serverState.overrides[overrideKey('bookings', 'u1')].enabled).toBe(true);

    // Las demás filas siguen operativas después del conflicto.
    fireEvent.click(within(dialog).getByRole('switch', { name: /Diego Profe/i }));
    await waitFor(() => {
      expect(serverState.overrides[overrideKey('bookings', 'u3')].enabled).toBe(true);
    });
    expect(serverState.overrides[overrideKey('bookings', 'u1')].enabled).toBe(true);
  });

  it('KYN-11: conflicto de versión en un campo del flag recarga con router.refresh y no reescribe', async () => {
    // Otro admin cambió Alumno a "Solo elegidos" después de cargar la consola.
    serverState.flags.bookings.roleModes.alumno = 'selected';
    serverState.flags.bookings.updatedAt = '2026-12-02T00:00:00.000Z';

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

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalled();
      expect(screen.getAllByText(/Otra persona cambió/).length).toBeGreaterThan(0);
    });
    expect(mockUpdateConfig).not.toHaveBeenCalled();
    expect(alumGroup.getByRole('radio', { name: 'Todos' }).getAttribute('aria-checked')).toBe('true');
  });

  it('KYN-11: ya no existe el borrador global ni el botón Guardar', () => {
    render(
      <BetaFlagsClient
        initialFlags={[INITIAL_FLAG]}
        initialSelectedKey="bookings"
        initialUsersPage={INITIAL_USERS}
        initialBetaTestersPage={INITIAL_TESTERS}
        initialBetaTestersCount={1}
      />,
    );

    expect(screen.queryByRole('button', { name: /^Guardar$/i })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Cambios pendientes' })).toBeNull();
    expect(screen.queryByText(/cambios sin guardar/i)).toBeNull();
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

    // Reactivación posterior: no dispara previsualización ni revocación; se guarda directo.
    fireEvent.click(mateoSwitch);
    await waitFor(() => {
      expect(mockSetUserFlag).toHaveBeenCalledWith({
        key: 'bookings',
        userId: 'u2',
        enabled: null,
        note: null,
      });
    });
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
