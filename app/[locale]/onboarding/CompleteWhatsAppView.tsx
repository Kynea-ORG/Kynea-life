'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { MessageCircle, Lock, Loader2, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { buildWhatsAppVerifiedMetadata } from '@/lib/auth/whatsappMetadata';
import { updateProfile } from '@/lib/profiles/actions';
import { validateOnboardingWhatsApp } from '@/lib/onboarding/validation';
import { getPhonePlaceholder, getPhoneExample } from '@/lib/countries';
import PhoneCountrySelect from '@/components/PhoneCountrySelect';
import { useFunFocusBackground } from '@/lib/hooks/useFunFocusBackground';
import { stripLocaleFromPath } from '@/lib/i18n/paths';

interface CompleteWhatsAppViewProps {
  role: string;
  redirectTo: string;
}

export default function CompleteWhatsAppView({ role, redirectTo }: CompleteWhatsAppViewProps) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('auth.onboarding');
  const tCommon = useTranslations('auth.common');
  const tErrors = useTranslations('auth.errors');
  const isTeacherOrAcademy = role === 'profesor' || role === 'academia';
  const [waCode, setWaCode] = useState('+51');
  const [waNumber, setWaNumber] = useState('');
  // En CompleteWhatsAppView el usuario aún no tiene WhatsApp guardado:
  // mostrarlo en el perfil público siempre arranca desmarcado (opt-in explícito).
  const [showWhatsappPublic, setShowWhatsappPublic] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { baseColor, revealId, revealStyle, shift } = useFunFocusBackground();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validation = validateOnboardingWhatsApp(waNumber, locale);
    if (!validation.ok) {
      setError(validation.errors[0].message);
      return;
    }

    setLoading(true);
    setError('');
    shift();
    try {
      const cleanDigits = waNumber.trim();
      await updateProfile({
        whatsapp: `${waCode}${cleanDigits}`,
        show_whatsapp: isTeacherOrAcademy ? showWhatsappPublic : false,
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
      router.push(stripLocaleFromPath(redirectTo));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tErrors('saveProfileError'));
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen relative overflow-hidden flex flex-col">
      <div aria-hidden className="absolute inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0" style={{ backgroundColor: baseColor }} />
        <div key={revealId} style={revealStyle} />
      </div>

      <div className="relative z-10 flex flex-col flex-1">
        <header className="bg-white border-b border-neutral-200 px-6 py-4 flex items-center justify-center">
          <Image src="/logo.png" alt="Kynea" width={100} height={32} />
        </header>

        <div className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md animate-fade-in">
            <form
              onSubmit={handleSubmit}
              className="bg-white rounded-[20px] border border-neutral-900 shadow-xl p-8"
            >
              <div className="text-center mb-6">
                <div className="w-14 h-14 rounded-2xl bg-primary-bg flex items-center justify-center mx-auto mb-4">
                  <MessageCircle className="w-7 h-7 text-primary" />
                </div>
                <h1 className="text-xl font-black text-neutral-900 mb-1.5">
                  {t('completeWhatsapp.title')}
                </h1>
                <p className="text-sm text-neutral-600 leading-relaxed">
                  {t('completeWhatsapp.subtitle')}
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="complete-whatsapp-input" className="block text-xs font-semibold text-neutral-700 mb-1.5">
                    {t('step1.whatsapp')} <span className="text-red">*</span>
                  </label>
                  <div className="flex gap-2">
                    <PhoneCountrySelect value={waCode} onChange={setWaCode} disabled={loading} />
                    <input
                      id="complete-whatsapp-input"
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
                    {t('step1.whatsappHint', { example: getPhoneExample(waCode) })}
                  </p>
                </div>

                <div className="flex items-start gap-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-xl">
                  <Lock className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-xs text-neutral-600 leading-relaxed">
                    {isTeacherOrAcademy ? t('step1.whatsappPrivacy') : t('alumno.whatsappPrivacy')}
                  </p>
                </div>

                {isTeacherOrAcademy && (
                  <label className="flex items-center gap-2.5 cursor-pointer pt-1 select-none">
                    <input
                      type="checkbox"
                      checked={showWhatsappPublic}
                      onChange={e => setShowWhatsappPublic(e.target.checked)}
                      disabled={loading}
                      className="w-4 h-4 accent-neutral-900 shrink-0"
                    />
                    <span className="text-xs text-neutral-700">
                      {t('step1.showWhatsappPublic')}
                    </span>
                  </label>
                )}
              </div>

              {error && (
                <p role="alert" className="mt-4 text-xs text-red font-medium bg-red-bg border border-red rounded-xl px-4 py-3 animate-fade-in">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="btn-dark w-full flex items-center justify-center gap-2 mt-6"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {loading ? tCommon('loading') : t('completeWhatsapp.cta')}
                {!loading && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
