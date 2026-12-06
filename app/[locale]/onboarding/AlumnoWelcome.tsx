'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { Sparkles, Compass, MessageCircle, Loader2, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useFunFocusBackground } from '@/lib/hooks/useFunFocusBackground';
import { trackOnboardingComplete } from '@/lib/analytics';
import { stripLocaleFromPath } from '@/lib/i18n/paths';

// Pure intro carousel — no data is collected here, just a quick tour of what
// Kynea offers before dropping the student into /clases. See the profesor/
// academia wizard in page.tsx for the (very different) data-collecting flow.
const SLIDE_KEYS = [
  { icon: Sparkles, titleKey: 'slide1Title', descKey: 'slide1Desc' },
  { icon: Compass, titleKey: 'slide2Title', descKey: 'slide2Desc' },
  { icon: MessageCircle, titleKey: 'slide3Title', descKey: 'slide3Desc' },
] as const;

export default function AlumnoWelcome({ redirectTo = '/clases' }: { redirectTo?: string }) {
  const router = useRouter();
  const t = useTranslations('auth.onboarding.alumno');
  const tCommon = useTranslations('auth.common');
  const [slide, setSlide] = useState(0);
  const [loading, setLoading] = useState(false);
  const isLast = slide === SLIDE_KEYS.length - 1;
  const { baseColor, revealId, revealStyle, shift } = useFunFocusBackground();

  async function finish(skipped: boolean) {
    setLoading(true);
    const supabase = createClient();
    // Mark onboarding as done so proxy.ts allows full navigation — same flag
    // the profesor/academia wizard sets, just without any form data behind it.
    await supabase.auth.updateUser({ data: { onboarding_done: true } });
    trackOnboardingComplete({ role: 'alumno', skipped });
    router.push(stripLocaleFromPath(redirectTo));
  }

  const { icon: Icon, titleKey, descKey } = SLIDE_KEYS[slide];

  return (
    <div className="min-h-screen relative overflow-hidden flex flex-col">
      <div aria-hidden className="absolute inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0" style={{ backgroundColor: baseColor }} />
        <div key={revealId} style={revealStyle} />
      </div>

      <div className="relative z-10 flex flex-col flex-1">
        {/* Solid white bar — the purple logo needs to stay legible regardless
            of which hue the background is currently cycled to. */}
        <header className="bg-white border-b border-neutral-200 px-6 py-4 flex items-center justify-between">
          <Image src="/logo.png" alt="Kynea" width={90} height={29} />
          <button
            type="button"
            onClick={() => { finish(true); shift(); }}
            disabled={loading}
            className="text-sm font-semibold text-neutral-600 hover:text-neutral-700 transition-colors disabled:opacity-50"
          >
            {t('skip')}
          </button>
        </header>

        <div className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md animate-fade-in">
            <div className="bg-white rounded-[20px] border border-neutral-900 shadow-xl p-8 text-center">
              <div key={slide} className="animate-fade-in">
                <div className="w-16 h-16 rounded-2xl bg-primary-bg flex items-center justify-center mx-auto mb-6">
                  <Icon className="w-8 h-8 text-primary" />
                </div>
                <h2 className="text-xl font-black text-neutral-900 mb-2">{t(titleKey)}</h2>
                <p className="text-sm text-neutral-600 leading-relaxed">{t(descKey)}</p>
              </div>

              <div className="flex gap-1.5 justify-center mt-8 mb-6">
                {SLIDE_KEYS.map((_, i) => (
                  <div
                    key={i}
                    className={`h-1.5 rounded-full transition-all ${
                      i === slide ? 'w-6 bg-primary' : 'w-1.5 bg-neutral-200'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => { if (isLast) { finish(false); } else { setSlide(s => s + 1); } shift(); }}
                disabled={loading}
                className="btn-dark w-full flex items-center justify-center gap-2"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {loading ? tCommon('loading') : isLast ? t('exploreClasses') : t('next')}
                {!loading && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
