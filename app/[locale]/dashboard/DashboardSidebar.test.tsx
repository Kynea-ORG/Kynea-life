// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import esDashboard from '@/messages/es/dashboard.json';
import { FeatureFlagsProvider } from '@/components/FeatureFlagsProvider';
import DashboardSidebar from './DashboardSidebar';

afterEach(cleanup);

let pathname = '/dashboard/mis-clases';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: vi.fn() } }) }));

const renderSidebar = (ui: React.ReactElement, activeFlags: 'bookings'[] = []) =>
  render(
    <NextIntlClientProvider locale="es" messages={{ dashboard: esDashboard }}>
      <FeatureFlagsProvider activeFlags={activeFlags}>{ui}</FeatureFlagsProvider>
    </NextIntlClientProvider>,
  );

const profile = { id: 'u1', name: 'David', role: 'profesor' as const, photo_url: null, is_admin: false };

// Las barras mobile son las que llevan `md:hidden` + `fixed` (superior/inferior).
const mobileBars = (c: HTMLElement) =>
  [...c.querySelectorAll('div')].filter(d => d.className.includes('md:hidden') && d.className.includes('fixed'));

describe('DashboardSidebar · modo enfoque en crear-clase', () => {
  it('en una ruta normal muestra la barra superior e inferior mobile', () => {
    pathname = '/dashboard/mis-clases';
    const { container } = renderSidebar(<DashboardSidebar profile={profile} />);
    expect(mobileBars(container)).toHaveLength(2);
  });

  it('en /dashboard/crear-clase oculta las barras mobile (el wizard usa toda la pantalla)', () => {
    pathname = '/dashboard/crear-clase';
    const { container } = renderSidebar(<DashboardSidebar profile={profile} />);
    expect(mobileBars(container)).toHaveLength(0);
  });

  it('también al editar (?edit=…, misma ruta)', () => {
    pathname = '/dashboard/crear-clase';
    const { container } = renderSidebar(<DashboardSidebar profile={profile} />);
    expect(mobileBars(container)).toHaveLength(0);
  });

  it('el sidebar de desktop se mantiene en crear-clase', () => {
    pathname = '/dashboard/crear-clase';
    const { container } = renderSidebar(<DashboardSidebar profile={profile} />);
    expect(container.querySelector('aside')).not.toBeNull();
  });

  it('el sidebar de desktop es sticky y su navegación hace scroll interno', () => {
    pathname = '/dashboard/reservas';
    const { container } = renderSidebar(<DashboardSidebar profile={profile} />, ['bookings']);
    const aside = container.querySelector('aside');
    expect(aside?.className).toContain('sticky');
    expect(aside?.className).toContain('top-0');
    expect(aside?.className).toContain('self-start');
    expect(aside?.className).toContain('overflow-y-auto');
  });
});

describe('DashboardSidebar · feature flag bookings', () => {
  it('oculta "Reservas recibidas" y "Mis reservas" para profesor sin flag bookings', () => {
    pathname = '/dashboard';
    renderSidebar(<DashboardSidebar profile={profile} />);
    expect(screen.queryByText('Reservas recibidas')).toBeNull();
    expect(screen.queryByText('Mis reservas')).toBeNull();
  });

  it('muestra "Reservas recibidas" y "Mis reservas" cuando bookings está activo', () => {
    pathname = '/dashboard';
    renderSidebar(<DashboardSidebar profile={profile} />, ['bookings']);
    expect(screen.getByText('Reservas recibidas')).toBeTruthy();
    expect(screen.getByText('Mis reservas')).toBeTruthy();
  });

  it('oculta "Mis reservas" para alumno sin flag y lo muestra cuando está activo', () => {
    pathname = '/dashboard/alumno';
    const alumno = { ...profile, role: 'alumno' as const };
    const { rerender } = renderSidebar(<DashboardSidebar profile={alumno} />);
    expect(screen.queryByText('Mis reservas')).toBeNull();

    rerender(
      <NextIntlClientProvider locale="es" messages={{ dashboard: esDashboard }}>
        <FeatureFlagsProvider activeFlags={['bookings']}>
          <DashboardSidebar profile={alumno} />
        </FeatureFlagsProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText('Mis reservas')).toBeTruthy();
  });
});
