'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { LOCALES, type AppLocale } from '@/i18n/routing';
import { useAuth } from '@/components/AuthProvider';
import { updatePreferredLocale } from '@/lib/profiles/actions';

function useLocationHash(): string {
  const [hash, setHash] = useState('');
  useEffect(() => {
    const sync = () => setHash(window.location.hash || '');
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return hash;
}

function useSafeLocaleAndPath(includeSearch: boolean): { locale: AppLocale; href: string } {
  const rawLocale = useLocale();
  const locale = (LOCALES as readonly string[]).includes(rawLocale)
    ? (rawLocale as AppLocale)
    : 'es';
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const hash = useLocationHash();
  const qs = includeSearch ? (searchParams?.toString() ?? '') : '';
  const base = qs ? `${pathname}?${qs}` : pathname;
  return { locale, href: hash ? `${base}${hash}` : base };
}

function useSafeLocaleAndPathNoSearch(): { locale: AppLocale; href: string } {
  const rawLocale = useLocale();
  const locale = (LOCALES as readonly string[]).includes(rawLocale)
    ? (rawLocale as AppLocale)
    : 'es';
  const pathname = usePathname() || '/';
  const hash = useLocationHash();
  return { locale, href: hash ? `${pathname}${hash}` : pathname };
}

function usePersistLocaleSelection(currentLocale: AppLocale) {
  const { isLoggedIn } = useAuth();
  return (nextLocale: AppLocale) => {
    if (isLoggedIn && nextLocale !== currentLocale) {
      updatePreferredLocale(nextLocale).catch(() => {});
    }
  };
}

function HeaderLanguageSwitcherBase({
  overHero = false,
  locale,
  href,
}: {
  overHero?: boolean;
  locale: AppLocale;
  href: string;
}) {
  const t = useTranslations('common.language');
  const persistLocale = usePersistLocaleSelection(locale);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        aria-label={t('label')}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`font-sans inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[13px] font-bold tracking-wide border transition-colors cursor-pointer active:scale-[0.97] ${
          overHero
            ? 'border-white/30 text-white/90 hover:bg-white/10 hover:text-white'
            : 'border-neutral-200 text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900'
        }`}
      >
        <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{t(`short.${locale}`)}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('label')}
          className="absolute right-0 top-full mt-2 w-40 bg-white border border-neutral-200 rounded-xl shadow-lg py-1 z-50"
        >
          {LOCALES.map(loc => {
            const isActive = loc === locale;
            const languageName = t(`names.${loc}`);
            return (
              <Link
                key={loc}
                href={href}
                locale={loc}
                prefetch={false}
                role="menuitem"
                aria-current={isActive ? 'true' : undefined}
                aria-label={t('switchTo', { language: languageName })}
                onClick={() => {
                  persistLocale(loc);
                  setOpen(false);
                }}
                className={`font-sans flex items-center justify-between px-3.5 py-2 text-[13.5px] transition-colors ${
                  isActive
                    ? 'font-bold text-neutral-900 bg-neutral-50'
                    : 'font-medium text-neutral-700 hover:bg-neutral-50 hover:text-neutral-900'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 w-5">
                    {t(`short.${loc}`)}
                  </span>
                  <span>{languageName}</span>
                </span>
                {isActive && <Check className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HeaderLanguageSwitcherInner({ overHero = false }: { overHero?: boolean }) {
  const { locale, href } = useSafeLocaleAndPath(true);
  return <HeaderLanguageSwitcherBase overHero={overHero} locale={locale} href={href} />;
}

function HeaderLanguageSwitcherFallback({ overHero = false }: { overHero?: boolean }) {
  const { locale, href } = useSafeLocaleAndPathNoSearch();
  return <HeaderLanguageSwitcherBase overHero={overHero} locale={locale} href={href} />;
}

export function HeaderLanguageSwitcher({ overHero = false }: { overHero?: boolean }) {
  return (
    <Suspense fallback={<HeaderLanguageSwitcherFallback overHero={overHero} />}>
      <HeaderLanguageSwitcherInner overHero={overHero} />
    </Suspense>
  );
}

function MobileLanguageSwitcherBase({
  onSelect,
  locale,
  href,
}: {
  onSelect?: () => void;
  locale: AppLocale;
  href: string;
}) {
  const t = useTranslations('common.language');
  const persistLocale = usePersistLocaleSelection(locale);

  return (
    <div className="px-5 py-3 border-t border-neutral-100 flex items-center justify-between gap-3">
      <span className="font-sans inline-flex items-center gap-2 text-[13px] font-medium text-neutral-600">
        <Globe className="w-4 h-4 text-neutral-500 shrink-0" aria-hidden="true" />
        {t('label')}
      </span>
      <nav aria-label={t('label')} className="inline-flex items-center gap-1">
        {LOCALES.map(loc => {
          const isActive = loc === locale;
          const languageName = t(`names.${loc}`);
          return (
            <Link
              key={loc}
              href={href}
              locale={loc}
              prefetch={false}
              aria-current={isActive ? 'true' : undefined}
              aria-label={t('switchTo', { language: languageName })}
              onClick={() => {
                persistLocale(loc);
                onSelect?.();
              }}
              className={`font-sans px-2.5 py-1 rounded-lg text-[12.5px] font-bold tracking-wide transition-colors ${
                isActive
                  ? 'bg-neutral-900 text-white'
                  : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
              }`}
            >
              {t(`short.${loc}`)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function MobileLanguageSwitcherInner({ onSelect }: { onSelect?: () => void }) {
  const { locale, href } = useSafeLocaleAndPath(true);
  return <MobileLanguageSwitcherBase onSelect={onSelect} locale={locale} href={href} />;
}

function MobileLanguageSwitcherFallback({ onSelect }: { onSelect?: () => void }) {
  const { locale, href } = useSafeLocaleAndPathNoSearch();
  return <MobileLanguageSwitcherBase onSelect={onSelect} locale={locale} href={href} />;
}

export function MobileLanguageSwitcher({ onSelect }: { onSelect?: () => void }) {
  return (
    <Suspense fallback={<MobileLanguageSwitcherFallback onSelect={onSelect} />}>
      <MobileLanguageSwitcherInner onSelect={onSelect} />
    </Suspense>
  );
}

function FooterLanguageLinksBase({ locale, href }: { locale: AppLocale; href: string }) {
  const t = useTranslations('common.language');
  const persistLocale = usePersistLocaleSelection(locale);

  return (
    <nav aria-label={t('label')} className="inline-flex items-center gap-2.5">
      <Globe className="w-3.5 h-3.5 text-neutral-400 shrink-0" aria-hidden="true" />
      <ul className="inline-flex items-center gap-3">
        {LOCALES.map(loc => {
          const isActive = loc === locale;
          const languageName = t(`names.${loc}`);
          return (
            <li key={loc}>
              <Link
                href={href}
                locale={loc}
                prefetch={false}
                aria-current={isActive ? 'page' : undefined}
                aria-label={t('switchTo', { language: languageName })}
                onClick={() => persistLocale(loc)}
                className={`font-sans text-[13px] transition-colors ${
                  isActive
                    ? 'text-white font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {languageName}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function FooterLanguageLinksInner() {
  const { locale, href } = useSafeLocaleAndPath(true);
  return <FooterLanguageLinksBase locale={locale} href={href} />;
}

function FooterLanguageLinksFallback() {
  const { locale, href } = useSafeLocaleAndPathNoSearch();
  return <FooterLanguageLinksBase locale={locale} href={href} />;
}

export function FooterLanguageLinks() {
  return (
    <Suspense fallback={<FooterLanguageLinksFallback />}>
      <FooterLanguageLinksInner />
    </Suspense>
  );
}
