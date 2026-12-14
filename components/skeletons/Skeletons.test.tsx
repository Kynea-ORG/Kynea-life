// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render as rtlRender, cleanup } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { readdirSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ComponentType } from 'react';
import commonMessages from '@/messages/es/common.json';
import headerMessages from '@/messages/es/header.json';
import esDashboard from '@/messages/es/dashboard.json';
import enDashboard from '@/messages/en/dashboard.json';
import ptDashboard from '@/messages/pt/dashboard.json';
import * as skeletonExports from './index';
import { ClassCardSkeleton, MarketingLandingSkeleton } from './index';

const messages = {
  common: commonMessages,
  header: headerMessages,
  dashboard: esDashboard,
};
const render = (ui: React.ReactElement) =>
  rtlRender(
    <NextIntlClientProvider locale="es" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/',
  redirect: vi.fn(),
  permanentRedirect: vi.fn(),
}));

vi.mock('@/components/AuthProvider', () => ({
  useAuth: () => ({ profile: null, loading: false, signOut: vi.fn() }),
}));

const skeletonEntries = Object.entries(skeletonExports) as [string, ComponentType][];

describe('Contextual Skeletons', () => {
  afterEach(cleanup);

  it.each(skeletonEntries)('renders %s with aria-busy="true"', (_name, Skeleton) => {
    const { container } = render(createElement(Skeleton));
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('renders ClassCardSkeleton for desktop and mobile layouts', () => {
    const { container: carousel } = render(<ClassCardSkeleton mobileLayout="carousel" />);
    expect(carousel.querySelector('[aria-busy="true"]')).not.toBeNull();

    const { container: row } = render(<ClassCardSkeleton mobileLayout="row" />);
    expect(row.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('renders the marketing variant of MarketingLandingSkeleton', () => {
    const { container } = render(<MarketingLandingSkeleton variant="marketing" />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('keeps the dashboard skeleton messages in sync across locales', () => {
    const keys = Object.keys(esDashboard.skeletons).sort();
    expect(Object.keys(enDashboard.skeletons).sort()).toEqual(keys);
    expect(Object.keys(ptDashboard.skeletons).sort()).toEqual(keys);
    for (const key of keys) {
      const value = (esDashboard.skeletons as Record<string, string>)[key];
      expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  it('exports every skeleton component in this folder from index.ts', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const componentFiles = readdirSync(dir)
      .filter(file => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
      .map(file => basename(file, '.tsx'));
    const exported = new Set(Object.keys(skeletonExports));

    for (const file of componentFiles) {
      expect(exported.has(file), `falta exportar ${file} en components/skeletons/index.ts`).toBe(true);
    }
  });
});
