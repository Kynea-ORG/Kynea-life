// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import esBooking from '@/messages/es/booking.json';
import enBooking from '@/messages/en/booking.json';
import ptBooking from '@/messages/pt/booking.json';
import type { ActionTokenBookingView } from '@/lib/bookings/tokens';
import AccionReservaClient from './AccionReservaClient';

const mockSubmitBookingTokenAction = vi.fn();

vi.mock('./actions', () => ({
  submitBookingTokenAction: (...args: unknown[]) => mockSubmitBookingTokenAction(...args),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

const MESSAGES_BY_LOCALE = {
  es: { booking: esBooking },
  en: { booking: enBooking },
  pt: { booking: ptBooking },
} as const;

function makeBooking(overrides: Partial<ActionTokenBookingView> = {}): ActionTokenBookingView {
  return {
    bookingId: 'b1',
    teacherId: 't1',
    status: 'pending_confirmation',
    seats: 1,
    priceAmount: 45,
    currency: 'PEN',
    classTitle: 'Bachata Sensual',
    modality: 'Presencial',
    date: '2026-11-23',
    startTime: '19:00',
    endTime: '20:00',
    studentName: 'Valentina Pérez',
    studentWhatsapp: '+51 987 654 321',
    ...overrides,
  };
}

function renderClient(
  props: { booking: ActionTokenBookingView; initialUsed?: boolean },
  locale: 'es' | 'en' | 'pt' = 'es',
) {
  return rtlRender(
    <NextIntlClientProvider locale={locale} messages={MESSAGES_BY_LOCALE[locale]}>
      <AccionReservaClient
        token="abcdefghijklmnopqrstuvwxyz123456"
        booking={props.booking}
        initialUsed={props.initialUsed ?? false}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(cleanup);

describe('AccionReservaClient', () => {
  it('mantiene el nombre del alumno tras confirmar incluso cuando el re-render RSC omite studentName', async () => {
    mockSubmitBookingTokenAction.mockResolvedValue({
      ok: true,
      outcome: 'confirmed',
      currentStatus: 'confirmed',
    });

    const initialBooking = makeBooking({ studentName: 'Valentina Pérez' });
    const { rerender } = renderClient({ booking: initialBooking });

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reserva' }));

    await waitFor(() => {
      expect(screen.getByText('¡Reserva confirmada!')).toBeInTheDocument();
    });

    // Simula la revalidación RSC de Next.js tras marcar `used_at`: loadBookingActionByToken ya no envía PII.
    rerender(
      <NextIntlClientProvider locale="es" messages={MESSAGES_BY_LOCALE.es}>
        <AccionReservaClient
          token="abcdefghijklmnopqrstuvwxyz123456"
          booking={makeBooking({ status: 'confirmed', studentName: undefined, studentWhatsapp: undefined })}
          initialUsed={true}
        />
      </NextIntlClientProvider>,
    );

    const banner = screen.getByText(
      'Le enviamos un correo a Valentina Pérez avisándole que su cupo está asegurado.',
    );
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).not.toContain('  ');
  });

  it.each([undefined, '', '   '])('usa fallback limpio sin doble espacio cuando studentName es %j', async (emptyName) => {
    mockSubmitBookingTokenAction.mockResolvedValue({
      ok: true,
      outcome: 'confirmed',
      currentStatus: 'confirmed',
    });

    renderClient({ booking: makeBooking({ studentName: emptyName }) });

    // Contacto 1-clic sin nombre
    expect(screen.getByText('Contactar en 1 clic')).toBeInTheDocument();

    // Confirmación de liberación sin nombre
    fireEvent.click(screen.getByRole('button', { name: 'Liberar cupo' }));
    const releaseText = screen.getByText(
      '¿Seguro que quieres liberar este cupo? Se cancelará la solicitud y recibirá un correo de aviso.',
    );
    expect(releaseText.textContent).not.toContain('  ');

    // Confirmación de reserva sin nombre
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reserva' }));
    await waitFor(() => {
      const confirmed = screen.getByText(
        'Le enviamos un correo avisándole que su cupo está asegurado.',
      );
      expect(confirmed).toBeInTheDocument();
      expect(confirmed.textContent).not.toContain('  ');
    });
  });

  it.each([
    ['en', 'We emailed the student to let them know their spot is secured.'],
    ['pt', 'Enviamos um e-mail avisando que a vaga está garantida.'],
  ] as const)('usa fallback limpio en %s cuando studentName está vacío', async (locale, expected) => {
    mockSubmitBookingTokenAction.mockResolvedValue({
      ok: true,
      outcome: 'confirmed',
      currentStatus: 'confirmed',
    });

    renderClient({ booking: makeBooking({ studentName: undefined }) }, locale);
    const confirmLabel = MESSAGES_BY_LOCALE[locale].booking.accionPage.confirmCta;
    fireEvent.click(screen.getByRole('button', { name: confirmLabel }));

    await waitFor(() => {
      const confirmed = screen.getByText(expected);
      expect(confirmed).toBeInTheDocument();
      expect(confirmed.textContent).not.toContain('  ');
    });
  });
});
