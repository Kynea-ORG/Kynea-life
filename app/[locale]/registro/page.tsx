'use client';
import { useState, useEffect, Suspense } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import SmartImage from '@/components/SmartImage';
import { Loader2, Eye, EyeOff, Check, X } from 'lucide-react';
import GoogleIcon from '@/components/GoogleIcon';
import ErrorBanner from '@/components/ErrorBanner';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/components/AuthProvider';
import { useFunFocusBackground } from '@/lib/hooks/useFunFocusBackground';
import { safeRedirectPath } from '@/lib/utils';
import { stripLocaleFromPath } from '@/lib/i18n/paths';
import { trackAuthCtaClick, trackAuthAttempt } from '@/lib/analytics';
import { startRouteProgress } from '@/lib/navigation/progress';

const PASSWORD_RULES: { key: 'minLength' | 'uppercase' | 'lowercase' | 'number' | 'special'; test: (pw: string) => boolean }[] = [
  { key: 'minLength', test: pw => pw.length >= 8 },
  { key: 'uppercase', test: pw => /[A-Z]/.test(pw) },
  { key: 'lowercase', test: pw => /[a-z]/.test(pw) },
  { key: 'number',    test: pw => /[0-9]/.test(pw) },
  { key: 'special',   test: pw => /[^A-Za-z0-9]/.test(pw) },
];

// Registro de alumno únicamente — profesores se registran desde /unete.
// Ver docs/CONTEXT.md sobre la separación de audiencias.
function RegistroPageContent() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('auth');
  const searchParams = useSearchParams();
  const rawRedirectTarget = safeRedirectPath(searchParams.get('redirect'));
  const redirectTarget = rawRedirectTarget ? stripLocaleFromPath(rawRedirectTarget) : null;
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const { shift } = useFunFocusBackground();

  function getAuthErrorMessage(msg: string): string {
    const m = msg.toLowerCase();
    if (m.includes('already registered') || m.includes('already been registered'))
      return t('errors.emailAlreadyRegistered');
    if (m.includes('password'))
      return t('errors.passwordMinLength');
    if (m.includes('email') && (m.includes('invalid') || m.includes('format')))
      return t('errors.invalidEmail');
    if (m.includes('rate limit') || m.includes('too many'))
      return t('errors.rateLimit');
    return t('errors.signupGeneric');
  }

  const { isLoggedIn, loading: authLoading } = useAuth();

  useEffect(() => {
    if (!authLoading && isLoggedIn) {
      router.replace(redirectTarget ?? '/dashboard');
    }
  }, [authLoading, isLoggedIn, redirectTarget, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    trackAuthAttempt({ action: 'registro', method: 'email' });

    const supabase = createClient();
    // Alumno onboarding is a short intro carousel (AlumnoWelcome), not the
    // full data-collecting wizard profesor/academia get. See
    // app/onboarding/page.tsx. redirectTarget (e.g. the class the user was
    // trying to contact) rides along as its own param and gets picked up
    // again once onboarding finishes.
    const nextPath = redirectTarget
      ? `/onboarding?new=1&redirect=${encodeURIComponent(redirectTarget)}`
      : '/onboarding?new=1';

    const { data, error: authError } = await supabase.auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        data: { name: form.name, role: 'alumno', locale },
      },
    });

    if (authError) {
      setError(getAuthErrorMessage(authError.message));
      setLoading(false);
      return;
    }

    // No authError → Supabase accepted the signup (new account or re-send to existing
    // unconfirmed email via enumeration protection). Always proceed: the OTP step will
    // surface any real conflict (already-confirmed account).
    if (data.session) {
      startRouteProgress();
      router.refresh();
      router.push(nextPath);
    } else {
      startRouteProgress();
      const confirmDest = `/confirmar-email?email=${encodeURIComponent(form.email)}&role=alumno`;
      router.push(redirectTarget ? `${confirmDest}&redirect=${encodeURIComponent(redirectTarget)}` : confirmDest);
    }
  }

  async function handleGoogle() {
    setGoogleLoading(true);
    trackAuthAttempt({ action: 'registro', method: 'google' });
    const supabase = createClient();
    const callbackUrl = redirectTarget
      ? `${window.location.origin}/auth/callback?role=alumno&locale=${locale}&redirect=${encodeURIComponent(redirectTarget)}`
      : `${window.location.origin}/auth/callback?role=alumno&locale=${locale}`;
    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl,
      },
    });
    if (oauthError) {
      setError(t('common.googleContinueError'));
      setGoogleLoading(false);
    }
    // If no error, browser redirects to Google — loading stays true intentionally
  }

  const passwordChecks = PASSWORD_RULES.map(r => ({ label: t(`passwordRules.${r.key}`), ok: r.test(form.password) }));
  const passwordValid  = passwordChecks.every(c => c.ok);

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <header className="border-b border-neutral-200 px-6 py-4">
        <Link href="/">
          <Image src="/logo.png" alt="Kynea" width={90} height={30} priority style={{ height: 'auto' }} />
        </Link>
      </header>

      <div className="flex-1 flex flex-col-reverse lg:flex-row">
        {/* Formulario — sheet blanca que monta sobre la ilustración en mobile, columna izquierda en desktop */}
        <div className="relative z-10 -mt-7 lg:mt-0 flex-1 flex items-start lg:items-center justify-center px-5 pt-8 pb-12 lg:py-16 bg-white rounded-t-[28px] lg:rounded-none">
          <div className="w-full max-w-md">
            <h1 className="hidden lg:block text-[28px] font-black text-neutral-900 tracking-tight mb-1">{t('register.title')}</h1>
            <p className="hidden lg:block text-[15px] text-neutral-600 mb-7">
              {t('register.subtitle')}
            </p>

            {error && <ErrorBanner className="mb-4">{error}</ErrorBanner>}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4 mb-5">
              <div>
                <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('register.fullNameLabel')}</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  onFocus={shift}
                  placeholder={t('register.fullNamePlaceholder')}
                  required
                  className="input"
                />
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('common.emailLabel')}</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                  onFocus={shift}
                  placeholder={t('common.emailPlaceholder')}
                  required
                  className="input"
                />
              </div>

              <div>
                <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('common.passwordLabel')}</label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    value={form.password}
                    onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                    onFocus={shift}
                    placeholder={t('common.passwordMinPlaceholder')}
                    minLength={8}
                    required
                    className="input pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 transition-colors"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {form.password.length > 0 && (
                  <ul className="flex flex-col gap-1 mt-2 animate-fade-in">
                    {passwordChecks.map(c => (
                      <li key={c.label} className={`flex items-center gap-2 text-[12px] font-figtree ${c.ok ? 'text-green' : 'text-neutral-400'}`}>
                        {c.ok
                          ? <Check className="w-3.5 h-3.5 shrink-0" />
                          : <X className="w-3.5 h-3.5 shrink-0" />
                        }
                        {c.label}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Terms checkbox */}
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={e => { setTermsAccepted(e.target.checked); shift(); }}
                  className="mt-0.5 w-4 h-4 accent-neutral-900 shrink-0"
                />
                <span className="text-[13px] text-neutral-600 leading-relaxed">
                  {t('common.termsPrefix')}{' '}
                  <Link href="/terminos" target="_blank" rel="noopener noreferrer" className="text-neutral-900 font-semibold hover:underline">
                    {t('common.termsLink')}
                  </Link>{' '}
                  {t('common.termsAnd')}{' '}
                  <Link href="/privacidad" target="_blank" rel="noopener noreferrer" className="text-neutral-900 font-semibold hover:underline">
                    {t('common.privacyLink')}
                  </Link>
                  {t('common.termsSuffix') ? ` ${t('common.termsSuffix')}` : ''}
                </span>
              </label>

              <button
                type="submit"
                disabled={loading || !passwordValid || !termsAccepted}
                onClick={shift}
                className={`btn-primary w-full mt-1 flex items-center justify-center gap-2 ${loading ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {loading ? t('register.submitting') : t('register.submit')}
              </button>
            </form>

            <button
              type="button"
              onClick={() => { handleGoogle(); shift(); }}
              disabled={googleLoading}
              className={`w-full btn-outline flex items-center justify-center gap-2 ${googleLoading ? 'cursor-wait disabled:opacity-75' : ''}`}
            >
              {googleLoading
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <GoogleIcon className="w-4 h-4" />
              }
              {googleLoading ? t('common.connectingGoogle') : t('common.continueWithGoogle')}
            </button>

            <p className="text-center text-[13px] text-neutral-400 mt-5">
              {t('register.hasAccount')}{' '}
              <Link href="/login" onClick={() => { trackAuthCtaClick({ action: 'login', location: 'registro_page' }); shift(); }} className="text-neutral-900 font-semibold hover:underline">
                {t('register.loginLink')}
              </Link>
            </p>
          </div>
        </div>

        {/* Ilustración de marca — copy + ilustración lado a lado en mobile, panel único con overlay en desktop */}
        <div className="relative shrink-0 lg:flex-1 bg-primary overflow-hidden flex flex-col lg:justify-start lg:px-14 lg:pt-20 lg:h-auto">
          {/* Mobile: compacto — copy corto a la izquierda, ilustración pequeña a la derecha, para que el formulario blanco siempre se vea */}
          <div className="lg:hidden flex items-center gap-3 px-5 py-4">
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide mb-1" style={{ color: '#E9C72A' }}>{t('register.heroEyebrow')}</p>
              <h2 className="text-[17px] font-black text-white tracking-tight leading-[1.2]">
                {t('register.heroTitle')}
              </h2>
            </div>
            <div className="relative w-[72px] h-[72px] shrink-0">
              <SmartImage
                src="/registro-login- alumnos-mobile.png"
                alt=""
                fill
                className="object-contain object-bottom"
              />
            </div>
          </div>

          {/* Ilustración desktop — bleed detrás del copy */}
          <div className="hidden lg:block absolute -bottom-10 right-[-2%] w-[78%] max-w-none pointer-events-none">
            <SmartImage src="/profesor-alumno-desktop.png" alt="" width={2108} height={1679} className="w-full h-auto" />
          </div>

          {/* Copy desktop */}
          <div className="hidden lg:block relative z-10 lg:max-w-lg">
            <p className="text-[13px] font-bold uppercase tracking-wide mb-1.5" style={{ color: '#E9C72A' }}>{t('register.heroEyebrow')}</p>
            <h2 className="text-[46px] font-black text-white tracking-tight leading-[1.15] mb-5">
              {t('register.heroTitle')}
            </h2>
            <ul className="flex flex-col gap-2.5">
              {[t('register.benefit1'), t('register.benefit2'), t('register.benefit3')].map(item => (
                <li key={item} className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-white shrink-0" />
                  <span className="text-[15px] font-bold text-white">{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RegistroPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
      </div>
    }>
      <RegistroPageContent />
    </Suspense>
  );
}
