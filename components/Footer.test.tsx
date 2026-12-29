// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import commonEs from '@/messages/es/common.json';
import Footer from './Footer';

vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} />,
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, prefetch, ...props }: { href: string; children: React.ReactNode; prefetch?: boolean }) => {
    void prefetch;
    return <a href={href} {...props}>{children}</a>;
  },
}));

vi.mock('@/components/LanguageSwitcher', () => ({
  FooterLanguageLinks: () => null,
}));

afterEach(cleanup);

const SOCIAL_URLS = {
  instagram: 'https://www.instagram.com/kynea.dance/',
  youtube: 'https://www.youtube.com/@kynea-dance',
  tiktok: 'https://www.tiktok.com/@kynea.dance',
  spotify: 'https://open.spotify.com/show/5vXXsP2kPsyxzUdeArxyJf',
};

describe('Footer', () => {
  it('renders Instagram, YouTube, TikTok and Spotify social links', () => {
    const { container } = render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <Footer />
      </NextIntlClientProvider>,
    );

    const socialLinks = Array.from(container.querySelectorAll('a[target="_blank"]'));
    const hrefs = socialLinks.map(a => a.getAttribute('href'));

    expect(hrefs).toEqual([
      SOCIAL_URLS.instagram,
      SOCIAL_URLS.youtube,
      SOCIAL_URLS.tiktok,
      SOCIAL_URLS.spotify,
    ]);
    expect(socialLinks.map(a => a.getAttribute('aria-label'))).toEqual([
      'Kynea en Instagram',
      'Kynea en YouTube',
      'Kynea en TikTok',
      'Kynea en Spotify',
    ]);
  });

  it('does not render Facebook', () => {
    const { container } = render(
      <NextIntlClientProvider locale="es" messages={{ common: commonEs }}>
        <Footer />
      </NextIntlClientProvider>,
    );

    const hrefs = Array.from(container.querySelectorAll('a')).map(a => a.getAttribute('href') ?? '');
    expect(hrefs.some(href => href.includes('facebook.com'))).toBe(false);
    expect(container.textContent).not.toMatch(/Facebook/);
  });
});
