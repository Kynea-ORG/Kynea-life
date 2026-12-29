'use client';

import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { InstagramIcon, TikTokIcon, SpotifyIcon, YouTubeIcon } from '@/components/icons/SocialIcons';
import { FooterLanguageLinks } from '@/components/LanguageSwitcher';
import { useFeaturedStyles, type FooterDanceStyle } from '@/components/FeaturedStylesProvider';
import { translateStyleName } from '@/lib/i18n/catalog';
import type { DbDanceStyle } from '@/lib/types';

// Redes oficiales de Kynea. Las que tengan href vacío no se renderizan
// (ver SOCIAL_LINKS.filter abajo) para no publicar enlaces muertos.
const SOCIAL_LINKS = [
  { label: 'Instagram', href: 'https://www.instagram.com/kynea.dance/', Icon: InstagramIcon },
  { label: 'YouTube', href: 'https://www.youtube.com/@kynea-dance', Icon: YouTubeIcon },
  { label: 'TikTok', href: 'https://www.tiktok.com/@kynea.dance', Icon: TikTokIcon },
  { label: 'Spotify', href: 'https://open.spotify.com/show/5vXXsP2kPsyxzUdeArxyJf', Icon: SpotifyIcon },
];

function FooterColumn({ title, links }: { title: string; links: { label: string; href: string }[] }) {
  if (links.length === 0) return null;
  return (
    <div>
      <h3 className="font-sans text-[13px] font-bold uppercase tracking-wide text-neutral-400 mb-4">{title}</h3>
      <ul className="space-y-2.5">
        {links.map(l => (
          <li key={l.href}>
            <Link href={l.href} prefetch={false} className="font-sans text-[14px] text-neutral-300 hover:text-white transition-colors">
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Footer({
  featuredStyles,
}: {
  featuredStyles?: (DbDanceStyle | FooterDanceStyle)[];
} = {}) {
  const t = useTranslations('common');
  const locale = useLocale();
  const contextStyles = useFeaturedStyles();

  const popularStyles = (() => {
    if (featuredStyles && featuredStyles.length > 0) {
      const featured = featuredStyles.filter(s => ('is_featured' in s ? s.is_featured === true : true));
      return (featured.length > 0 ? featured : featuredStyles).slice(0, 6);
    }
    return contextStyles.slice(0, 6);
  })();

  const exploreLinks = [
    { label: t('footer.links.exploreClasses'), href: '/clases' },
    { label: t('footer.links.blog'), href: '/blog' },
    { label: t('footer.links.teachers'), href: '/profesores' },
    { label: t('footer.links.academies'), href: '/academias' },
    { label: t('footer.links.classMap'), href: '/mapa' },
  ];

  const professionalLinks = [
    { label: t('footer.links.becomeTeacher'), href: '/unete/beneficios' },
    { label: t('footer.links.haveAcademy'), href: '/academias/unete' },
  ];

  const legalLinks = [
    { label: t('footer.links.terms'), href: '/terminos' },
    { label: t('footer.links.publishingRules'), href: '/terminos-publicacion' },
    { label: t('footer.links.privacy'), href: '/privacidad' },
    { label: t('footer.links.cookies'), href: '/cookies' },
  ];

  return (
    <footer className="bg-neutral-900">
      <div className="max-w-[1200px] mx-auto px-6 py-14">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-x-8 gap-y-10">
          <div className="col-span-2 sm:col-span-3 md:col-span-1">
            <Image src="/logo-white.png" alt="Kynea" width={100} height={34} style={{ width: '100px', height: 'auto' }} />
            <p className="font-figtree text-[13.5px] text-neutral-400 leading-relaxed mt-4 max-w-[220px]">
              {t('tagline')}
            </p>
            {SOCIAL_LINKS.some(s => s.href) && (
              <ul className="flex items-center gap-2.5 mt-5">
                {SOCIAL_LINKS.filter(s => s.href).map(({ label, href, Icon }) => (
                  <li key={label}>
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t('footer.socialAria', { network: label })}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-neutral-400 hover:text-white hover:border-white/30 transition-colors"
                    >
                      <Icon className="h-4 w-4" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <FooterColumn title={t('footer.explore')} links={exploreLinks} />
          <FooterColumn
            title={t('footer.popularStyles')}
            links={popularStyles.map(style => ({
              label: translateStyleName(style, locale),
              href: `/categorias/${style.slug}`,
            }))}
          />
          <FooterColumn title={t('footer.forProfessionals')} links={professionalLinks} />
          <FooterColumn title={t('footer.legal')} links={legalLinks} />
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-12 pt-8 border-t border-white/10">
          <p className="font-sans text-[13px] text-neutral-400">
            {t('footer.rights', { year: new Date().getFullYear() })}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <FooterLanguageLinks />
            <a href="mailto:hola@kynea.pe" className="font-sans text-[13px] text-neutral-400 hover:text-white transition-colors">
              hola@kynea.pe
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
