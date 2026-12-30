// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import esDashboard from '@/messages/es/dashboard.json';
import MisClasesClient from './MisClasesClient';
import { deleteClass, updateClass } from '@/lib/classes/actions';
import type { DanceClass } from '@/lib/types';

afterEach(cleanup);

beforeEach(() => {
  vi.mocked(deleteClass).mockReset();
  vi.mocked(updateClass).mockReset();
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const renderMisClases = (ui: React.ReactElement) =>
  render(
    <NextIntlClientProvider locale="es" messages={{ dashboard: esDashboard }}>
      {ui}
    </NextIntlClientProvider>,
  );

vi.mock('@/lib/classes/actions', () => ({
  updateClass: vi.fn(),
  deleteClass: vi.fn(),
  duplicateClass: vi.fn(),
  cancelAutoPublish: vi.fn(),
}));

function makeClass(overrides: Partial<DanceClass> = {}): DanceClass {
  return {
    id: 'cls-1',
    type: 'taller',
    title: 'Salsa Casino Intermedio',
    slug: 'salsa-casino-intermedio',
    style: 'Salsa',
    styleSlug: 'salsa',
    level: 'Intermedio',
    shortDescription: 'Descripción corta',
    fullDescription: 'Descripción completa',
    startDate: '2026-11-01',
    recurrence: 'mensual',
    timeSlots: [{ days: ['Lunes'], startTime: '19:00', endTime: '20:30' }],
    priceType: 'Mensual',
    price: 120,
    currency: 'PEN',
    maxSpots: 20,
    availableSpots: 12,
    modality: 'Presencial',
    city: 'Lima',
    district: 'Miraflores',
    coverImage: '',
    coverImagePosition: '50% 50%',
    coverImageZoom: 1,
    status: 'published',
    teacher: {
      id: 'teacher-1',
      slug: 'ana-torres',
      name: 'Ana Torres',
      type: 'profesor',
      photo: '',
      photoPosition: '50% 50%',
      photoZoom: 1,
      bio: '',
      experience: 5,
      styles: ['Salsa'],
      whatsapp: '999999999',
      showSpots: true,
      email: 'ana@kynea.dance',
    },
    metrics: { views: 42, contacts: 5, saved: 3 },
    createdAt: '2026-10-01T12:00:00Z',
    ...overrides,
  };
}

describe('MisClasesClient · vistas en modo superusuario', () => {
  it('muestra columna y valor de vistas en desktop y contador en mobile cuando isSuperuser=true', () => {
    const classes = [
      makeClass({ id: 'c1', title: 'Salsa Casino', metrics: { views: 128, contacts: 4, saved: 2 } }),
      makeClass({ id: 'c2', title: 'Bachata Sensual', status: 'draft', metrics: { views: 1, contacts: 0, saved: 0 } }),
      makeClass({ id: 'c3', title: 'Marinera Norteña', status: 'archived', metrics: { views: 0, contacts: 0, saved: 0 } }),
    ];

    renderMisClases(<MisClasesClient initialClasses={classes} isSuperuser />);

    const table = screen.getByRole('table', { name: 'Mis clases' });
    expect(within(table).getByRole('columnheader', { name: 'Vistas' })).toBeInTheDocument();

    // Desktop cells
    expect(within(table).getByRole('cell', { name: '128 vistas' })).toHaveTextContent('128');
    expect(within(table).getByRole('cell', { name: '1 vista' })).toHaveTextContent('1');
    expect(within(table).getByRole('cell', { name: '0 vistas' })).toHaveTextContent('0');

    // Mobile cards
    expect(screen.getByText('128 vistas')).toBeInTheDocument();
    expect(screen.getByText('1 vista')).toBeInTheDocument();
    expect(screen.getByText('0 vistas')).toBeInTheDocument();
  });

  it('mantiene las vistas visibles al filtrar por pestaña de estado en modo superusuario', () => {
    const classes = [
      makeClass({ id: 'c1', title: 'Clase Publicada', status: 'published', metrics: { views: 75, contacts: 2, saved: 1 } }),
      makeClass({ id: 'c2', title: 'Clase Borrador', status: 'draft', metrics: { views: 0, contacts: 0, saved: 0 } }),
    ];

    renderMisClases(<MisClasesClient initialClasses={classes} isSuperuser />);

    fireEvent.click(screen.getByRole('button', { name: /Publicadas/ }));

    const table = screen.getByRole('table', { name: 'Mis clases' });
    expect(within(table).getByRole('columnheader', { name: 'Vistas' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '75 vistas' })).toHaveTextContent('75');
    expect(within(table).queryByRole('cell', { name: '0 vistas' })).not.toBeInTheDocument();
  });

  it('no muestra la columna ni el indicador de vistas cuando isSuperuser=false', () => {
    const classes = [
      makeClass({ id: 'c1', title: 'Salsa Casino', metrics: { views: 128, contacts: 4, saved: 2 } }),
    ];

    renderMisClases(<MisClasesClient initialClasses={classes} isSuperuser={false} />);

    const table = screen.getByRole('table', { name: 'Mis clases' });
    expect(within(table).queryByRole('columnheader', { name: 'Vistas' })).not.toBeInTheDocument();
    expect(within(table).queryByRole('cell', { name: '128 vistas' })).not.toBeInTheDocument();
    expect(screen.queryByText('128 vistas')).not.toBeInTheDocument();
  });
});

describe('MisClasesClient · reservas próximas en modo superusuario', () => {
  it('muestra columna y contador de reservas en desktop y mobile cuando isSuperuser=true', () => {
    const classes = [
      makeClass({ id: 'c1', title: 'Salsa Casino' }),
      makeClass({ id: 'c2', title: 'Bachata Sensual', status: 'draft' }),
      makeClass({ id: 'c3', title: 'Marinera Norteña', status: 'archived' }),
    ];

    renderMisClases(
      <MisClasesClient
        initialClasses={classes}
        isSuperuser
        upcomingBookingsByClassId={{ c1: 5, c2: 1 }}
      />,
    );

    const table = screen.getByRole('table', { name: 'Mis clases' });
    expect(within(table).getByRole('columnheader', { name: 'Reservas' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '5 reservas' })).toHaveTextContent('5');
    expect(within(table).getByRole('cell', { name: '1 reserva' })).toHaveTextContent('1');
    expect(within(table).getByRole('cell', { name: '0 reservas' })).toHaveTextContent('0');

    // Mobile cards
    expect(screen.getByText('5 reservas')).toBeInTheDocument();
    expect(screen.getByText('1 reserva')).toBeInTheDocument();
    expect(screen.getByText('0 reservas')).toBeInTheDocument();
  });

  it('no muestra la columna ni el contador de reservas cuando isSuperuser=false', () => {
    const classes = [makeClass({ id: 'c1', title: 'Salsa Casino' })];

    renderMisClases(
      <MisClasesClient
        initialClasses={classes}
        isSuperuser={false}
        upcomingBookingsByClassId={{ c1: 5 }}
      />,
    );

    const table = screen.getByRole('table', { name: 'Mis clases' });
    expect(within(table).queryByRole('columnheader', { name: 'Reservas' })).not.toBeInTheDocument();
    expect(within(table).queryByRole('cell', { name: '5 reservas' })).not.toBeInTheDocument();
    expect(screen.queryByText('5 reservas')).not.toBeInTheDocument();
  });
});

describe('MisClasesClient · acciones que fallan', () => {
  it('muestra el error de eliminar, mantiene la fila y ofrece Archivar', async () => {
    const message = 'No se puede eliminar: la clase tiene reservas. Archívala para que deje de mostrarse.';
    vi.mocked(deleteClass).mockResolvedValue({ ok: false, code: 'HAS_BOOKINGS_HISTORY', message });
    vi.mocked(updateClass).mockResolvedValue({ ok: true, classId: 'c1' });

    renderMisClases(<MisClasesClient initialClasses={[makeClass({ id: 'c1', title: 'Salsa Casino' })]} />);

    const table = screen.getByRole('table', { name: 'Mis clases' });
    fireEvent.click(within(table).getByTitle('Eliminar'));
    fireEvent.click(within(table).getByText('Sí, eliminar'));

    expect(await within(table).findByRole('alert')).toHaveTextContent(message);
    // La fila sigue ahí: no se simula un borrado exitoso.
    expect(within(table).getByText('Salsa Casino')).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Archivar' })).toBeInTheDocument();
  });

  it('archiva desde el error de borrado y actualiza el estado', async () => {
    vi.mocked(deleteClass).mockResolvedValue({
      ok: false,
      code: 'HAS_BOOKINGS_HISTORY',
      message: 'No se puede eliminar: la clase tiene reservas. Archívala para que deje de mostrarse.',
    });
    vi.mocked(updateClass).mockResolvedValue({ ok: true, classId: 'c1' });

    renderMisClases(<MisClasesClient initialClasses={[makeClass({ id: 'c1', title: 'Salsa Casino' })]} />);

    const table = screen.getByRole('table', { name: 'Mis clases' });
    fireEvent.click(within(table).getByTitle('Eliminar'));
    fireEvent.click(within(table).getByText('Sí, eliminar'));

    // El botón aparece dentro de la transición async de handleDelete con `disabled={isPending}`.
    // En CI, MutationObserver puede resolver findByRole antes de que `isPending` pase a false,
    // haciendo que el click se ignore por botón deshabilitado. Esperamos a que esté habilitado
    // y re-consultamos el nodo antes de disparar el click.
    await waitFor(
      () => {
        expect(within(table).getByRole('button', { name: 'Archivar' })).toBeEnabled();
      },
      { timeout: 3000 },
    );
    fireEvent.click(within(table).getByRole('button', { name: 'Archivar' }));

    await waitFor(
      () => {
        expect(updateClass).toHaveBeenCalledWith('c1', { status: 'archived' });
        expect(within(table).getByText('Archivada')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    // Al archivar con éxito, el error inline de la fila desaparece.
    expect(within(table).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('muestra el error al ocultar y deja la clase publicada', async () => {
    const message = 'Esta clase tiene reservas activas: cancélalas antes de archivarla o pasarla a borrador.';
    vi.mocked(updateClass).mockResolvedValue({ ok: false, error: { code: 'VALIDATION', message } });

    renderMisClases(<MisClasesClient initialClasses={[makeClass({ id: 'c1', title: 'Salsa Casino', status: 'published' })]} />);

    const table = screen.getByRole('table', { name: 'Mis clases' });
    fireEvent.click(within(table).getByRole('button', { name: /Ocultar/ }));

    expect(await within(table).findByRole('alert')).toHaveTextContent(message);
    expect(within(table).getByText('Publicada')).toBeInTheDocument();
  });
});
