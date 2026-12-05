'use client';
import { useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { X, Sparkles, Music } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { trackAuthCtaClick } from '@/lib/analytics';

const TOP_DISMISS_KEY = 'kynea_dismissed_top_ribbon';
const BOTTOM_DISMISS_KEY = 'kynea_dismissed_bottom_ribbon';

function useIsDismissed(key: string): [boolean, () => void] {
  const isDismissed = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener('storage', onStoreChange);
      return () => window.removeEventListener('storage', onStoreChange);
    },
    () => typeof window !== 'undefined' && localStorage.getItem(key) === '1',
    () => false
  );

  const [dismissedLocally, setDismissedLocally] = useState(false);

  const dismiss = () => {
    localStorage.setItem(key, '1');
    setDismissedLocally(true);
  };

  return [isDismissed || dismissedLocally, dismiss];
}

// Visible only to logged-in users, inviting them back to browse classes —
// scrolls with the page (not fixed), sits above the header.
export function TopAnnouncementRibbon() {
  const t = useTranslations('home');
  const { isLoggedIn, loading } = useAuth();
  const [dismissed, handleDismiss] = useIsDismissed(TOP_DISMISS_KEY);

  if (loading || !isLoggedIn || dismissed) return null;

  return (
    <div className="relative bg-[#FFF3B0] border-b border-neutral-200 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] starting:-translate-y-full">
      <div className="max-w-[1200px] mx-auto px-10 py-2.5 text-center">
        <p className="font-sans text-[14px] font-semibold text-neutral-900">
          <Sparkles className="inline w-4 h-4 mr-1.5 text-primary align-[-2px]" aria-hidden="true" />
          {t('ribbons.topWelcome')}{' '}
          <Link href="/clases" prefetch={false} className="font-sans text-pink-600 underline underline-offset-2 hover:text-pink-800">
            {t('ribbons.topCta')}
          </Link>
        </p>
      </div>
      <button
        onClick={handleDismiss}
        aria-label={t('ribbons.close')}
        className="absolute left-3 top-1/2 -translate-y-1/2 p-1.5 rounded-md hover:bg-black/5 active:scale-90 transition-[background-color,transform]"
      >
        <X className="w-4 h-4 text-neutral-900" />
      </button>
    </div>
  );
}

// Visible only to logged-out users, inviting them to sign up — fixed to the
// bottom of the viewport, disappears for good once dismissed or once they log in.
export function BottomSignupRibbon() {
  const t = useTranslations('home');
  const { isLoggedIn, loading } = useAuth();
  const [dismissed, handleDismiss] = useIsDismissed(BOTTOM_DISMISS_KEY);

  if (loading || isLoggedIn || dismissed) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-pink-100 border-t border-neutral-200 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] starting:translate-y-full">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-3 sm:py-3.5 flex flex-col sm:flex-row items-center gap-3 sm:gap-4">
        <button
          onClick={handleDismiss}
          aria-label={t('ribbons.close')}
          className="self-start sm:self-center shrink-0 order-first p-1.5 rounded-md hover:bg-black/10 active:scale-90 transition-[background-color,transform]"
        >
          <X className="w-4 h-4 text-neutral-900" />
        </button>
        <div className="flex items-center gap-3 w-full sm:w-auto sm:flex-1 min-w-0">
          <span className="hidden sm:flex w-10 h-10 rounded-full bg-white/80 items-center justify-center shrink-0 text-pink-600" aria-hidden="true">
            <Music className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <p className="font-sans text-[15px] font-bold text-neutral-900 leading-snug">{t('ribbons.bottomTitle')}</p>
            <p className="font-figtree text-[13px] text-pink-600 leading-snug">
              {t('ribbons.bottomSubtitle')}
            </p>
          </div>
        </div>
        <Link
          href="/registro"
          prefetch={false}
          onClick={() => trackAuthCtaClick({ action: 'registro', location: 'home_bottom_ribbon' })}
          className="font-sans w-full sm:w-auto text-center text-[14px] font-bold text-white bg-neutral-900 border border-neutral-900 rounded-full px-5 py-2.5 hover:bg-neutral-800 transition-colors active:scale-[0.97] whitespace-nowrap"
        >
          {t('ribbons.bottomCta')}
        </Link>
      </div>
    </div>
  );
}
