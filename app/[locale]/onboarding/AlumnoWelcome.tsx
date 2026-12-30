'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { Sparkles, Compass, MessageCircle, Lock, Loader2, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { buildWhatsAppVerifiedMetadata } from '@/lib/auth/whatsappMetadata';
import { updateProfile } from '@/lib/profiles/actions';
import { validateOnboardingWhatsApp } from '@/lib/onboarding/validation';
import { getPhonePlaceholder, getPhoneExample } from '@/lib/countries';
import PhoneCountrySelect from '@/components/PhoneCountrySelect';
import { useFunFocusBackground } from '@/lib/hooks/useFunFocusBackground';
import { trackOnboardingComplete } from '@/lib/analytics';
import { stripLocaleFromPath } from '@/lib/i18n/paths';

// Intro slides followed by a mandatory WhatsApp capture step.
// Students can skip the intro slides, but cannot finish onboarding or mark
// onboarding_done = true without saving a valid WhatsApp number (with
// show_whatsapp = false so it stays private).
const SLIDE_KEYS = [
  { icon: Sparkles, titleKey: 'slide1Title', descKey: 'slide1Desc' },
  { icon: Compass, titleKey: 'slide2Title', descKey: 'slide2Desc' },
  { icon: MessageCircle, titleKey: 'slide3Title', descKey: 'slide3Desc' },
] as const;

const TOTAL_STEPS = SLIDE_KEYS.length + 1;

export default function AlumnoWelcome({ redirectTo = '/clases' }: { redirectTo?: string }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('auth.onboarding.alumno');
  const tStep1 = useTranslations('auth.onboarding.step1');
  const tCommon = useTranslations('auth.common');
  const tErrors = useTranslations('auth.errors');
  const [slide, setSlide] = useState(0);
  const [skippedIntro, setSkippedIntro] = useState(false);
  const [waCode, setWaCode] = useState('+51');
  const [waNumber, setWaNumber] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const isWhatsappStep = slide === SLIDE_KEYS.length;
  const { baseColor, revealId, revealStyle, shift } = useFunFocusBackground();

  function handleSkipIntro() {
    setSkippedIntro(true);
    setSlide(SLIDE_KEYS.length);
    shift();
  }

  async function handleFinish(e?: React.FormEvent) {
    e?.preventDefault();
    const validation = validateOnboardingWhatsApp(waNumber, locale);
    if (!validation.ok) {
      setError(validation.errors[0].message);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const cleanDigits = waNumber.trim();
      await updateProfile({
        whatsapp: `${waCode}${cleanDigits}`,
        show_whatsapp: false,
      });
      const supabase = createClient();
      const completedMetadata = buildWhatsAppVerifiedMetadata({ onboarding_done: true });
      const { error: authError } = await supabase.auth.updateUser({
        data: completedMetadata,
      });
      if (authError) {
        const { error: retryError } = await supabase.auth.updateUser({
          data: completedMetadata,
        });
        if (retryError) {
          throw new Error(tErrors('syncSessionError'));
        }
      }
      trackOnboardingComplete({ role: 'alumno', skipped: skippedIntro });
      router.push(stripLocaleFromPath(redirectTo));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tErrors('saveProfileError'));
      setLoading(false);
    }
  }

  const currentSlide = !isWhatsappStep ? SLIDE_KEYS[slide] : null;
  const SlideIcon = currentSlide?.icon;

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
          {!isWhatsappStep && (
            <button
              type="button"
              onClick={handleSkipIntro}
              disabled={loading}
              className="text-sm font-semibold text-neutral-600 hover:text-neutral-700 transition-colors disabled:opacity-50"
            >
              {t('skip')}
            </button>
          )}
        </header>

        <div className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md animate-fade-in">
            <div className="bg-white rounded-[20px] border border-neutral-900 shadow-xl p-8">
              {!isWhatsappStep && currentSlide && SlideIcon ? (
                <div className="text-center">
                  <div key={slide} className="animate-fade-in">
                    <div className="w-16 h-16 rounded-2xl bg-primary-bg flex items-center justify-center mx-auto mb-6">
                      <SlideIcon className="w-8 h-8 text-primary" />
                    </div>
                    <h2 className="text-xl font-black text-neutral-900 mb-2">{t(currentSlide.titleKey)}</h2>
                    <p className="text-sm text-neutral-600 leading-relaxed">{t(currentSlide.descKey)}</p>
                  </div>

                  <div className="flex gap-1.5 justify-center mt-8 mb-6">
                    {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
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
                    onClick={() => { setSlide(s => s + 1); shift(); }}
                    disabled={loading}
                    className="btn-dark w-full flex items-center justify-center gap-2"
                  >
                    {t('next')}
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <form onSubmit={handleFinish} className="animate-fade-in">
                  <div className="text-center mb-6">
                    <div className="w-14 h-14 rounded-2xl bg-primary-bg flex items-center justify-center mx-auto mb-4">
                      <MessageCircle className="w-7 h-7 text-primary" />
                    </div>
                    <h2 className="text-xl font-black text-neutral-900 mb-1.5">{t('whatsappTitle')}</h2>
                    <p className="text-sm text-neutral-600 leading-relaxed">{t('whatsappDesc')}</p>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label htmlFor="alumno-whatsapp-input" className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        {tStep1('whatsapp')} <span className="text-red">*</span>
                      </label>
                      <div className="flex gap-2">
                        <PhoneCountrySelect value={waCode} onChange={setWaCode} disabled={loading} />
                        <input
                          id="alumno-whatsapp-input"
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel-national"
                          value={waNumber}
                          onChange={e => { setWaNumber(e.target.value.replace(/\D/g, '')); setError(''); }}
                          placeholder={getPhonePlaceholder(waCode)}
                          disabled={loading}
                          className="flex-1 min-w-0 border-2 border-neutral-200 rounded-btn px-4 py-3 text-sm text-neutral-800 outline-none focus:border-primary"
                        />
                      </div>
                      <p className="text-xs text-neutral-400 mt-1">
                        {tStep1('whatsappHint', { example: getPhoneExample(waCode) })}
                      </p>
                    </div>

                    <div className="flex items-start gap-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                      <Lock className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-xs text-neutral-600 leading-relaxed">
                        {t('whatsappPrivacy')}
                      </p>
                    </div>
                  </div>

                  {error && (
                    <p role="alert" className="mt-4 text-xs text-red font-medium bg-red-bg border border-red rounded-xl px-4 py-3 animate-fade-in">
                      {error}
                    </p>
                  )}

                  <div className="flex gap-1.5 justify-center mt-6 mb-5">
                    {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
                      <div
                        key={i}
                        className={`h-1.5 rounded-full transition-all ${
                          i === slide ? 'w-6 bg-primary' : 'w-1.5 bg-neutral-200'
                        }`}
                      />
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="btn-dark w-full flex items-center justify-center gap-2"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {loading ? tCommon('loading') : t('saveAndExplore')}
                    {!loading && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
