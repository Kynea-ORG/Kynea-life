// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import esDashboard from '@/messages/es/dashboard.json';
import esBooking from '@/messages/es/booking.json';
import type { MyBooking } from '@/lib/bookings/types';

const render = (ui: React.ReactElement) =>
  rtlRender(
    <NextIntlClientProvider locale="es" messages={{ dashboard: esDashboard, booking: esBooking }}>
      {ui}
    </NextIntlClientProvider>,
  );

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('@/components/SmartImage', () => ({
  default: () => null,
}));
vi.mock('@/lib/bookings/actions', () => ({
  cancelBooking: vi.fn(),
}));

import MisReservasClient from './MisReservasClient';

function makeBooking(over: Partial<MyBooking> = {}): MyBooking {
  return {
    id: 'b1',
    status: 'confirmed',
    seats: 1,
    priceAmount: 35,
    currency: 'PEN',
    paymentMethod: 'pay_at_venue',
    note: undefined,
    createdAt: '2026-11-20T12:00:00Z',
    class: {
      id: 'c1',
      title: 'Contemporáneo & Floorwork — Sábados',
      slug: 'contempo',
      type: 'clase-suelta',
      styleSlug: 'contemporaneo',
      modality: 'Presencial',
      startDate: '2026-11-21',
      endDate: undefined,
      startTime: '10:30',
      endTime: '12:00',
      days: [5],
      cancellationPolicy: 'flexible',
      contactMode: 'whatsapp',
      coverImage: undefined,
      footwear: [],
      clothing: undefined,
      toBring: [],
      requirements: [],
      teacherName: 'José',
      teacherWhatsapp: '+51933839178',
      teacherInstagram: undefined,
      teacherShowWhatsapp: true,
      venueName: 'Estudio',
      address: 'Av. 123',
      reference: undefined,
      mapsUrl: undefined,
    },
    session: {
      id: 's1',
      date: '2026-11-21',
      startTime: '10:30',
      endTime: '12:00',
      status: 'open',
    },
    ...over,
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MisReservasClient', () => {
  it('muestra Confirmada junto a "Es mañana", contacto con el profesor y solo el monto', () => {
    render(<MisReservasClient bookings={[makeBooking({ status: 'confirmed' })]} today="2026-11-20" />);
    expect(screen.getAllByText('Es mañana').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Confirmada').length).toBeGreaterThan(0);
    expect(screen.getByText(/1 cupo · PEN 35/)).toBeInTheDocument();
    expect(screen.queryByText(/coordinas el pago con el profesor/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Escribir por WhatsApp/i })).toBeInTheDocument();
  });

  it('muestra Pendiente de confirmación, filtro Por confirmar y nota de pago con "total" cuando seats > 1', () => {
    render(
      <MisReservasClient
        bookings={[makeBooking({ seats: 2, priceAmount: 90, status: 'pending_confirmation', session: { id: 's2', date: '2026-11-28', startTime: '10:30', endTime: '12:00' } })]}
        today="2026-11-20"
      />,
    );
    expect(screen.getAllByText('Faltan 8 días').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pendiente de confirmación').length).toBeGreaterThan(0);
    expect(screen.getByText(/2 cupos · PEN 90 total \(coordinas el pago con el profesor\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Por confirmar \(1\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar solicitud' })).toBeInTheDocument();
  });

  it('abre en Historial cuando solo hay reservas pasadas/canceladas y muestra motivo + Volver a reservar', () => {
    render(
      <MisReservasClient
        bookings={[
          makeBooking({
            status: 'cancelled',
            cancelReason: 'Fecha cancelada por el profesor',
            session: { id: 's-c', date: '2026-11-21', startTime: '10:30', endTime: '12:00', status: 'cancelled' },
          }),
        ]}
        today="2026-11-20"
      />,
    );
    expect(screen.queryByText('Es mañana')).not.toBeInTheDocument();
    expect(screen.getAllByText('Cancelada').length).toBeGreaterThan(0);
    expect(screen.getByText(/Cancelada por el profesor: Fecha cancelada por el profesor/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Volver a reservar/i })).toBeInTheDocument();
  });

  it('muestra "Asistencia por registrar", "Asististe" y "No asististe" en Historial y permite abrir el 3er tab Calendario', () => {
    const pending = makeBooking({
      id: 'b-p',
      status: 'pending_confirmation',
      session: { id: 's-fut', date: '2026-11-25', startTime: '10:30', endTime: '12:00' },
    });
    const pastConfirmed = makeBooking({
      id: 'b-old',
      status: 'confirmed',
      session: { id: 's-old', date: '2026-11-19', startTime: '10:30', endTime: '12:00' },
    });
    const attended = makeBooking({
      id: 'b-att',
      status: 'attended',
      session: { id: 's-att', date: '2026-11-15', startTime: '10:30', endTime: '12:00' },
    });
    const noShow = makeBooking({
      id: 'b-ns',
      status: 'no_show',
      session: { id: 's-ns', date: '2026-11-10', startTime: '10:30', endTime: '12:00' },
    });

    render(<MisReservasClient bookings={[pending, pastConfirmed, attended, noShow]} today="2026-11-20" />);

    fireEvent.click(screen.getByRole('tab', { name: /Historial/i }));
    expect(screen.getAllByText('Asistencia por registrar').length).toBeGreaterThan(0);
    expect(screen.getByText('Asististe')).toBeInTheDocument();
    expect(screen.getByText('No asististe')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Calendario/i }));
    expect(screen.getByRole('button', { name: 'Hoy' })).toBeInTheDocument();
  });
});
