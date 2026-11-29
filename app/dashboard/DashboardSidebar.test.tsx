// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FeatureFlagsProvider } from '@/components/FeatureFlagsProvider';
import DashboardSidebar from './DashboardSidebar';

afterEach(cleanup);

let pathname = '/dashboard/mis-clases';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth: { signOut: vi.fn() } }) }));

const profile = { id: 'u1', name: 'David', role: 'profesor' as const, photo_url: null, is_admin: false };

// Las barras mobile son las que llevan `md:hidden` + `fixed` (superior/inferior).
const mobileBars = (c: HTMLElement) =>
  [...c.querySelectorAll('div')].filter(d => d.className.includes('md:hidden') && d.className.includes('fixed'));

describe('DashboardSidebar · modo enfoque en crear-clase', () => {
  it('en una ruta normal muestra la barra superior e inferior mobile', () => {
    pathname = '/dashboard/mis-clases';
    const { container } = render(<DashboardSidebar profile={profile} />);
    expect(mobileBars(container)).toHaveLength(2);
  });

  it('en /dashboard/crear-clase oculta las barras mobile (el wizard usa toda la pantalla)', () => {
    pathname = '/dashboard/crear-clase';
    const { container } = render(<DashboardSidebar profile={profile} />);
    expect(mobileBars(container)).toHaveLength(0);
  });

  it('también al editar (?edit=…, misma ruta)', () => {
    pathname = '/dashboard/crear-clase';
    const { container } = render(<DashboardSidebar profile={profile} />);
    expect(mobileBars(container)).toHaveLength(0);
  });

  it('el sidebar de desktop se mantiene en crear-clase', () => {
    pathname = '/dashboard/crear-clase';
    const { container } = render(<DashboardSidebar profile={profile} />);
    expect(container.querySelector('aside')).not.toBeNull();
  });

  it('el sidebar de desktop es sticky al viewport y hace scroll interno en la navegación', () => {
    pathname = '/dashboard/reservas';
    const { container } = render(<DashboardSidebar profile={profile} />);
    const aside = container.querySelector('aside');
    const nav = aside?.querySelector('nav');
    expect(aside?.className).toContain('sticky');
    expect(aside?.className).toContain('top-0');
    expect(aside?.className).toContain('self-start');
    expect(aside?.className).toContain('h-dvh');
    expect(nav?.className).toContain('min-h-0');
    expect(nav?.className).toContain('overflow-y-auto');
  });
});

describe('DashboardSidebar · feature flag bookings', () => {
  it('oculta "Reservas recibidas" y "Mis reservas" para profesor sin flag bookings', () => {
    pathname = '/dashboard';
    render(
      <FeatureFlagsProvider activeFlags={[]}>
        <DashboardSidebar profile={profile} />
      </FeatureFlagsProvider>,
    );
    expect(screen.queryByText('Reservas recibidas')).toBeNull();
    expect(screen.queryByText('Mis reservas')).toBeNull();
  });

  it('muestra "Reservas recibidas" y "Mis reservas" cuando bookings está activo', () => {
    pathname = '/dashboard';
    render(
      <FeatureFlagsProvider activeFlags={['bookings']}>
        <DashboardSidebar profile={profile} />
      </FeatureFlagsProvider>,
    );
    expect(screen.getByText('Reservas recibidas')).toBeTruthy();
    expect(screen.getByText('Mis reservas')).toBeTruthy();
  });

  it('oculta "Mis reservas" para alumno sin flag bookings y lo muestra cuando está activo', () => {
    pathname = '/dashboard/alumno';
    const { rerender } = render(
      <FeatureFlagsProvider activeFlags={[]}>
        <DashboardSidebar profile={{ ...profile, role: 'alumno' }} />
      </FeatureFlagsProvider>,
    );
    expect(screen.queryByText('Mis reservas')).toBeNull();

    rerender(
      <FeatureFlagsProvider activeFlags={['bookings']}>
        <DashboardSidebar profile={{ ...profile, role: 'alumno' }} />
      </FeatureFlagsProvider>,
    );
    expect(screen.getByText('Mis reservas')).toBeTruthy();
  });
});
