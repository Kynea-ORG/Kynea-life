// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import esCommon from '@/messages/es/common.json';
import esDashboard from '@/messages/es/dashboard.json';
import type { DanceClass } from '@/lib/types';

vi.mock('next-intl/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl/server')>();
  return {
    ...actual,
    getMessages: vi.fn(),
    getTranslations: vi.fn(),
    setRequestLocale: vi.fn(),
  };
});
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>{children}</a>
  ),
  redirect: vi.fn(),
}));
vi.mock('@/components/SmartImage', () => ({
  default: () => null,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null }),
    })),
  })),
}));
vi.mock('@/lib/auth/getUser', () => ({
  getUser: vi.fn(),
}));
vi.mock('@/lib/profiles/queries', () => ({
  getCurrentProfile: vi.fn(),
}));
vi.mock('@/lib/auth/superuser', () => ({
  isSuperuserModeActive: vi.fn(),
}));
vi.mock('@/lib/classes/queries', () => ({
  fetchTeacherClasses: vi.fn(),
  fetchSuperuserClasses: vi.fn(),
}));
vi.mock('@/lib/bookings/queries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/bookings/queries')>();
  return {
    ...actual,
    fetchSuperuserUpcomingBookingsSummary: vi.fn(),
  };
});
vi.mock('./AcademiaConversionCard', () => ({
  default: () => null,
}));

import { getMessages, getTranslations } from 'next-intl/server';
import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { fetchTeacherClasses, fetchSuperuserClasses } from '@/lib/classes/queries';
import { fetchSuperuserUpcomingBookingsSummary } from '@/lib/bookings/queries';
import DashboardPage from './page';

function makeClass(overrides: Partial<DanceClass> = {}): DanceClass {
  return {
    id: 'cls-1',
    slug: 'salsa-basico',
    title: 'Salsa Básico',
    type: 'clase-suelta',
    style: 'Salsa',
    level: 'Principiante',
    status: 'published',
    modality: 'Presencial',
    bookingMode: 'class',
    priceType: 'Por clase',
    price: 35,
    currency: 'PEN',
    timeSlots: [{ days: ['Lunes'], startTime: '19:00', endTime: '20:00' }],
    teacher: { id: 't1', name: 'Profe Ana', role: 'profesor' },
    metrics: { views: 42, contacts: 5, saved: 3 },
    ...overrides,
  } as DanceClass;
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  const messages = { common: esCommon, dashboard: esDashboard };
  vi.mocked(getMessages).mockResolvedValue(messages);
  vi.mocked(getTranslations).mockImplementation(async (opts) => {
    const namespace = typeof opts === 'object' && opts && 'namespace' in opts ? (opts.namespace as string) : undefined;
    return createTranslator({
      locale: 'es',
      messages: messages as Record<string, unknown>,
      namespace,
    }) as unknown as Awaited<ReturnType<typeof getTranslations>>;
  });
  vi.mocked(getUser).mockResolvedValue({ id: 'u1' } as Awaited<ReturnType<typeof getUser>>);
});

describe('DashboardPage — contador de reservas solo para superusuario', () => {
  it('muestra la tarjeta KPI y el contador por clase únicamente cuando isSuperuser es true', async () => {
    const c1 = makeClass({ id: 'cls-1', title: 'Salsa Básico', bookingMode: 'class', metrics: { views: 42, contacts: 5, saved: 1 } });
    const c2 = makeClass({ id: 'cls-2', title: 'Bachata Intermedio', bookingMode: 'session', metrics: { views: 10, contacts: 2, saved: 0 } });
    const cNone = makeClass({ id: 'cls-none', title: 'Sin Reservas', bookingMode: 'none' });
    const cExt = makeClass({ id: 'cls-ext', title: 'Externo', bookingMode: 'class', externalOrganizer: { name: 'Ext', infoUrl: '' } });

    vi.mocked(getCurrentProfile).mockResolvedValue({
      id: 'u1',
      name: 'Admin',
      role: 'profesor',
      is_admin: true,
      views_count: 100,
    } as Awaited<ReturnType<typeof getCurrentProfile>>);
    vi.mocked(isSuperuserModeActive).mockResolvedValue(true);
    vi.mocked(fetchSuperuserClasses).mockResolvedValue([c1, c2, cNone, cExt]);
    vi.mocked(fetchSuperuserUpcomingBookingsSummary).mockResolvedValue({
      total: 7,
      byClassId: { 'cls-1': 5, 'cls-2': 2 },
    });

    const page = await DashboardPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    expect(fetchSuperuserUpcomingBookingsSummary).toHaveBeenCalledWith(['cls-1', 'cls-2']);
    expect(screen.getByText(esDashboard.home.metrics.upcomingBookings)).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('5 reservas')).toBeInTheDocument();
    expect(screen.getByText('2 reservas')).toBeInTheDocument();
  });

  it('oculta el contador de reservas y no consulta reservas para profesor regular', async () => {
    const c1 = makeClass({ id: 'cls-1', title: 'Salsa Básico' });

    vi.mocked(getCurrentProfile).mockResolvedValue({
      id: 'u1',
      name: 'Ana',
      role: 'profesor',
      is_admin: false,
      views_count: 15,
    } as Awaited<ReturnType<typeof getCurrentProfile>>);
    vi.mocked(isSuperuserModeActive).mockResolvedValue(false);
    vi.mocked(fetchTeacherClasses).mockResolvedValue([c1]);

    const page = await DashboardPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    expect(fetchSuperuserUpcomingBookingsSummary).not.toHaveBeenCalled();
    expect(screen.queryByText(esDashboard.home.metrics.upcomingBookings)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+ reservas?/)).not.toBeInTheDocument();
    expect(screen.getByText(esDashboard.home.metrics.profileViews)).toBeInTheDocument();
    expect(screen.getByText(esDashboard.home.metrics.yourClassViews)).toBeInTheDocument();
    expect(screen.getByText(esDashboard.home.metrics.published)).toBeInTheDocument();
  });

  it('oculta el contador de reservas y no consulta reservas para academia normal', async () => {
    const c1 = makeClass({ id: 'cls-1', title: 'Heels Open' });

    vi.mocked(getCurrentProfile).mockResolvedValue({
      id: 'u1',
      name: 'Academia Lima',
      role: 'academia',
      is_admin: false,
      views_count: 30,
    } as Awaited<ReturnType<typeof getCurrentProfile>>);
    vi.mocked(isSuperuserModeActive).mockResolvedValue(false);
    vi.mocked(fetchTeacherClasses).mockResolvedValue([c1]);

    const page = await DashboardPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    expect(fetchSuperuserUpcomingBookingsSummary).not.toHaveBeenCalled();
    expect(screen.queryByText(esDashboard.home.metrics.upcomingBookings)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d+ reservas?/)).not.toBeInTheDocument();
  });
});
