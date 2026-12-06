// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import commonEs from '@/messages/es/common.json';
import commonEn from '@/messages/en/common.json';
import {
  FooterLanguageLinks,
  HeaderLanguageSwitcher,
  MobileLanguageSwitcher,
} from './LanguageSwitcher';

let mockPathname = '/clases';
let mockSearchParams = new URLSearchParams();
let mockIsLoggedIn = false;
const mockUpdatePreferredLocale = vi.fn().mockResolvedValue(undefined);

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({ isLoggedIn: mockIsLoggedIn }),
}));

vi.mock('@/lib/profiles/actions', () => ({
  updatePreferredLocale: (...args: unknown[]) => mockUpdatePreferredLocale(...args),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

afterEach(() => {
  cleanup();
  mockPathname = '/clases';
  mockSearchParams = new URLSearchParams();
  mockIsLoggedIn = false;
  mockUpdatePreferredLocale.mockClear();
  window.location.hash = '';
});

describe('LanguageSwitcher', () => {
  it('renders compact ES/EN/PT dropdown in desktop Header without emojis', () => {
    render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <HeaderLanguageSwitcher />
      </NextIntlClientProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Idioma' });
    expect(trigger).toHaveTextContent('ES');

    fireEvent.click(trigger);

    const esLink = screen.getByRole('menuitem', { name: 'Cambiar idioma a Español' });
    const enLink = screen.getByRole('menuitem', { name: 'Cambiar idioma a English' });
    const ptLink = screen.getByRole('menuitem', { name: 'Cambiar idioma a Português' });

    // Con localePrefix: 'as-needed', next-intl usa /es/... al cambiar explícitamente
    // de idioma para que el middleware actualice la cookie NEXT_LOCALE y redirija a /clases.
    expect(esLink).toHaveAttribute('href', '/es/clases');
    expect(enLink).toHaveAttribute('href', '/en/clases');
    expect(ptLink).toHaveAttribute('href', '/pt/clases');
    expect(esLink).toHaveAttribute('aria-current', 'true');
  });

  it('renders compact ES/EN/PT segmented links in mobile drawer', () => {
    mockPathname = '/en/clases';
    const onSelect = vi.fn();

    render(
      <NextIntlClientProvider locale="en" messages={{ common: commonEn }}>
        <MobileLanguageSwitcher onSelect={onSelect} />
      </NextIntlClientProvider>,
    );

    const links = screen.getAllByRole('link');
    expect(links.map(l => l.textContent)).toEqual(['ES', 'EN', 'PT']);
    expect(links[0]).toHaveAttribute('href', '/es/clases');
    expect(links[1]).toHaveAttribute('href', '/en/clases');
    expect(links[2]).toHaveAttribute('href', '/pt/clases');
    expect(links[1]).toHaveAttribute('aria-current', 'true');
  });

  it('renders plain language links in Footer', () => {
    render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <FooterLanguageLinks />
      </NextIntlClientProvider>,
    );

    const links = screen.getAllByRole('link');
    expect(links.map(l => l.textContent)).toEqual(['Español', 'English', 'Português']);
    expect(links[0]).toHaveAttribute('href', '/es/clases');
    expect(links[1]).toHaveAttribute('href', '/en/clases');
    expect(links[2]).toHaveAttribute('href', '/pt/clases');
  });

  it('preserves query params across language links', () => {
    mockPathname = '/resultados';
    mockSearchParams = new URLSearchParams('q=salsa&city=Lima');

    render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <FooterLanguageLinks />
      </NextIntlClientProvider>,
    );

    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/es/resultados?q=salsa&city=Lima');
    expect(links[1]).toHaveAttribute('href', '/en/resultados?q=salsa&city=Lima');
    expect(links[2]).toHaveAttribute('href', '/pt/resultados?q=salsa&city=Lima');
  });

  it('preserves location #hash across language links', () => {
    mockPathname = '/clases';
    window.location.hash = '#horarios';

    render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <FooterLanguageLinks />
      </NextIntlClientProvider>,
    );

    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', '/es/clases#horarios');
    expect(links[1]).toHaveAttribute('href', '/en/clases#horarios');
    expect(links[2]).toHaveAttribute('href', '/pt/clases#horarios');
  });

  it('calls updatePreferredLocale when authenticated user switches language', () => {
    mockIsLoggedIn = true;

    render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <FooterLanguageLinks />
      </NextIntlClientProvider>,
    );

    const enLink = screen.getByRole('link', { name: 'Cambiar idioma a English' });
    fireEvent.click(enLink);

    expect(mockUpdatePreferredLocale).toHaveBeenCalledWith('en');
  });
});
