// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { DanceClass } from '@/lib/types';

const capturedProps = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}));

vi.mock('next-intl/server', () => ({
  setRequestLocale: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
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
vi.mock('@/components/skeletons/DashboardTableSkeleton', () => ({
  default: () => null,
}));
vi.mock('./MisClasesClient', () => ({
  default: (props: Record<string, unknown>) => {
    capturedProps.current = props;
    return null;
  },
}));

import { getUser } from '@/lib/auth/getUser';
import { getCurrentProfile } from '@/lib/profiles/queries';
import { isSuperuserModeActive } from '@/lib/auth/superuser';
import { fetchTeacherClasses, fetchSuperuserClasses } from '@/lib/classes/queries';
import { fetchSuperuserUpcomingBookingsSummary } from '@/lib/bookings/queries';
import MisClasesPage from './page';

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
  capturedProps.current = undefined;
  vi.mocked(getUser).mockResolvedValue({ id: 'u1' } as Awaited<ReturnType<typeof getUser>>);
});

describe('MisClasesPage — contador de reservas solo para superusuario', () => {
  it('consulta y pasa el mapa de reservas próximas cuando isSuperuser es true', async () => {
    const c1 = makeClass({ id: 'cls-1', bookingMode: 'class' });
    const c2 = makeClass({ id: 'cls-2', bookingMode: 'session' });
    const cNone = makeClass({ id: 'cls-none', bookingMode: 'none' });
    const cExt = makeClass({ id: 'cls-ext', bookingMode: 'class', externalOrganizer: { name: 'Ext', infoUrl: '' } });

    vi.mocked(getCurrentProfile).mockResolvedValue({
      id: 'u1',
      name: 'Admin',
      role: 'profesor',
      is_admin: true,
    } as Awaited<ReturnType<typeof getCurrentProfile>>);
    vi.mocked(isSuperuserModeActive).mockResolvedValue(true);
    vi.mocked(fetchSuperuserClasses).mockResolvedValue([c1, c2, cNone, cExt]);
    vi.mocked(fetchSuperuserUpcomingBookingsSummary).mockResolvedValue({
      total: 7,
      byClassId: { 'cls-1': 5, 'cls-2': 2 },
    });

    const page = await MisClasesPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    expect(fetchSuperuserUpcomingBookingsSummary).toHaveBeenCalledWith(['cls-1', 'cls-2']);
    expect(capturedProps.current?.isSuperuser).toBe(true);
    expect(capturedProps.current?.upcomingBookingsByClassId).toEqual({ 'cls-1': 5, 'cls-2': 2 });
  });

  it('no consulta reservas ni pasa el mapa para profesor regular', async () => {
    const c1 = makeClass({ id: 'cls-1' });

    vi.mocked(getCurrentProfile).mockResolvedValue({
      id: 'u1',
      name: 'Ana',
      role: 'profesor',
      is_admin: false,
    } as Awaited<ReturnType<typeof getCurrentProfile>>);
    vi.mocked(isSuperuserModeActive).mockResolvedValue(false);
    vi.mocked(fetchTeacherClasses).mockResolvedValue([c1]);

    const page = await MisClasesPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    expect(fetchSuperuserUpcomingBookingsSummary).not.toHaveBeenCalled();
    expect(capturedProps.current?.isSuperuser).toBe(false);
    expect(capturedProps.current?.upcomingBookingsByClassId).toBeUndefined();
  });

  it('no consulta reservas ni pasa el mapa para academia regular', async () => {
    const c1 = makeClass({ id: 'cls-1' });

    vi.mocked(getCurrentProfile).mockResolvedValue({
      id: 'u1',
      name: 'Academia Lima',
      role: 'academia',
      is_admin: false,
      academia_approved_at: '2026-01-01T00:00:00Z',
    } as Awaited<ReturnType<typeof getCurrentProfile>>);
    vi.mocked(isSuperuserModeActive).mockResolvedValue(false);
    vi.mocked(fetchTeacherClasses).mockResolvedValue([c1]);

    const page = await MisClasesPage({ params: Promise.resolve({ locale: 'es' }) });
    render(page);

    expect(fetchSuperuserUpcomingBookingsSummary).not.toHaveBeenCalled();
    expect(capturedProps.current?.isSuperuser).toBe(false);
    expect(capturedProps.current?.upcomingBookingsByClassId).toBeUndefined();
  });
});
