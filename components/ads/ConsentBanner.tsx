'use client';
import { Link, usePathname } from '@/i18n/navigation';
import { useAdsConfig } from '@/lib/ads/client-context';
import { writeConsent } from '@/lib/consent';
import { useAdConsent } from '@/lib/useAdConsent';

export interface ConsentBannerLabels {
  ariaLabel: string;
  message: string;
  policyLabel: string;
  accept: string;
  reject: string;
}

/** Rutas donde el aviso estorba o no aplica (panel privado, login y la propia política). */
export function isConsentBannerHidden(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === '/cookies' ||
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/')
  );
}

/** Aviso de cookies publicitarias. Solo aparece si hay anuncios configurados y aún no eligió. */
export default function ConsentBanner({ labels }: { labels: ConsentBannerLabels }) {
  const adsConfig = useAdsConfig();
  const consent = useAdConsent();
  const pathname = usePathname();
  if (!adsConfig.enabled || consent !== null || isConsentBannerHidden(pathname)) return null;
  return (
    <section
      aria-label={labels.ariaLabel}
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-[640px] rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_12px_40px_rgba(17,17,17,0.18)] sm:p-5"
    >
      <p className="text-[13.5px] leading-relaxed text-neutral-700">
        {labels.message}{' '}
        <Link href="/cookies" className="font-semibold text-primary underline">{labels.policyLabel}</Link>.
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => writeConsent('denied')} className="rounded-full border border-neutral-300 px-4 py-2 text-[13px] font-semibold text-neutral-700 hover:border-neutral-400">
          {labels.reject}
        </button>
        <button type="button" onClick={() => writeConsent('granted')} className="rounded-full bg-neutral-900 px-4 py-2 text-[13px] font-semibold text-white hover:bg-neutral-800">
          {labels.accept}
        </button>
      </div>
    </section>
  );
}
