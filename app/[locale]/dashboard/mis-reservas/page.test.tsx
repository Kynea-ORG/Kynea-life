// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import esCommon from '@/messages/es/common.json';
import esDashboard from '@/messages/es/dashboard.json';
import esBooking from '@/messages/es/booking.json';
import type { MyBooking } from '@/lib/bookings/types';

vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
}));
vi.mock('next-intl/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl/server')>();
  return {
    ...actual,
    getMessages: vi.fn(),
    setRequestLocale: vi.fn(),
  };
});
vi.mock('@/lib/auth/getUser', () => ({
  getUser: vi.fn(),
}));
vi.mock('@/lib/profiles/queries', () => ({
  getCurrentProfile: vi.fn(),
}));
vi.mock('@/lib/bookings/queries', () => ({
  fetchMyBookings: vi.fn(),
}));
vi.mock('@/lib/flags/server', () => ({
  requireFeatureFlag: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
}));
vi.mock('@/components/SmartImage', () => ({
  default: () => null,
}));
vi.mock('@/lib/bookings/actions', () => ({
  cancelBooking: vi.fn(),
}));

import { getMessages } from 'next-intl/server';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { fetchMyBookings } from '@/lib/bookings/queries';
import { requireFeatureFlag } from '@/lib/flags/server';
import MisReservasPage from './page';

function makeBooking(): MyBooking {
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
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.mocked(getMessages).mockResolvedValue({
    common: esCommon,
    dashboard: esDashboard,
    booking: esBooking,
  });
  vi.mocked(getUser).mockResolvedValue({ id: 'u1' } as Awaited<ReturnType<typeof getUser>>);
  vi.mocked(getCurrentProfile).mockResolvedValue({ role: 'alumno' } as Awaited<ReturnType<typeof getCurrentProfile>>);
  vi.mocked(fetchMyBookings).mockResolvedValue([makeBooking()]);
  vi.mocked(requireFeatureFlag).mockResolvedValue(undefined);
});

describe('MisReservasPage', () => {
  it('provee el namespace booking (incluido booking.calendar.weekdays) a sus hijos', async () => {
    const page = await MisReservasPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    const calendarTab = screen.getByRole('tab', {
      name: esDashboard.misReservas.tabs.calendar,
    });
    fireEvent.click(calendarTab);

    expect(screen.getByText(esBooking.calendar.weekdays[0])).toBeInTheDocument();
  });
});
