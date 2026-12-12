import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

interface LegalNavProps {
  current: 'terminos' | 'terminos-publicacion' | 'privacidad' | 'cookies';
}

const LEGAL_TABS = [
  { id: 'terminos', labelKey: 'terminos', href: '/terminos' },
  { id: 'terminos-publicacion', labelKey: 'terminosPublicacion', href: '/terminos-publicacion' },
  { id: 'privacidad', labelKey: 'privacidad', href: '/privacidad' },
  { id: 'cookies', labelKey: 'cookies', href: '/cookies' },
] as const;

export default async function LegalNav({ current }: LegalNavProps) {
  const t = await getTranslations('legal.nav');

  return (
    <nav aria-label={t('ariaLabel')} className="flex items-center gap-1 sm:gap-2 border-b border-neutral-200 mb-8 overflow-x-auto">
      {LEGAL_TABS.map(tab => {
        const active = tab.id === current;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`pb-3 px-3 text-[13.5px] sm:text-[14px] font-medium transition-colors border-b-2 whitespace-nowrap ${
              active
                ? 'border-primary text-primary font-bold'
                : 'border-transparent text-neutral-500 hover:text-neutral-900'
            }`}
          >
            {t(tab.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
