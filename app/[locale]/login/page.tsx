'use client';
import { useState, useEffect, Suspense } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import SmartImage from '@/components/SmartImage';
import { useSearchParams } from 'next/navigation';
import { Loader2, Eye, EyeOff, ArrowLeft } from 'lucide-react';
import GoogleIcon from '@/components/GoogleIcon';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/components/AuthProvider';
import { redirectByRole } from '@/lib/auth/redirectByRole';
import { useFunFocusBackground } from '@/lib/hooks/useFunFocusBackground';
import { safeRedirectPath } from '@/lib/utils';
import { stripLocaleFromPath } from '@/lib/i18n/paths';
import { trackAuthCtaClick, trackAuthAttempt, trackLoginSuccess } from '@/lib/analytics';
import ErrorBanner from '@/components/ErrorBanner';
import { startRouteProgress } from '@/lib/navigation/progress';

function LoginPageContent() {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('auth');
  const searchParams = useSearchParams();
  const rawRedirectTarget = safeRedirectPath(searchParams.get('redirect'));
  const redirectTarget = rawRedirectTarget ? stripLocaleFromPath(rawRedirectTarget) : null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState(() => {
    const errorParam = searchParams.get('error');
    if (errorParam === 'cuenta_incompleta') return t('errors.incompleteAccount');
    if (errorParam === 'link_invalido') return t('errors.invalidLink');
    return '';
  });
  const [loading, setLoading] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);

  useEffect(() => {
    try {
      const savedUntil = sessionStorage.getItem('kynea_reset_until');
      if (savedUntil) {
        const remaining = Math.ceil((parseInt(savedUntil, 10) - Date.now()) / 1000);
        if (remaining > 0) {
          const timer = setTimeout(() => setResetCooldown(remaining), 0);
          return () => clearTimeout(timer);
        }
        sessionStorage.removeItem('kynea_reset_until');
      }
    } catch {}
  }, []);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const { shift } = useFunFocusBackground();

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const interval = setInterval(() => {
      setResetCooldown(c => {
        if (c <= 1) {
          sessionStorage.removeItem('kynea_reset_until');
          return 0;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [resetCooldown]);

  const { isLoggedIn, loading: authLoading } = useAuth();

  useEffect(() => {
    if (!authLoading && isLoggedIn) {
      router.replace(redirectTarget ?? '/dashboard');
    }
  }, [authLoading, isLoggedIn, redirectTarget, router]);

  async function handleGoogle() {
    setGoogleLoading(true);
    trackAuthAttempt({ action: 'login', method: 'google' });
    const supabase = createClient();
    const callbackUrl = redirectTarget
      ? `${window.location.origin}/auth/callback?locale=${locale}&redirect=${encodeURIComponent(redirectTarget)}`
      : `${window.location.origin}/auth/callback?locale=${locale}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callbackUrl },
    });
    if (error) {
      setError(t('common.googleLoginError'));
      setGoogleLoading(false);
    }
    // If no error, browser redirects to Google — loading stays true intentionally
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (resetCooldown > 0 || resetLoading) return;
    setResetError('');
    setResetLoading(true);
    const supabase = createClient();

    // Check signup provider before sending reset email —
    // accounts created with Google don't have a password to reset.
    const { data: provider } = await supabase.rpc('email_signup_provider', { p_email: resetEmail });
    if (provider === 'google') {
      setResetError(t('errors.googleAccountReset'));
      setResetLoading(false);
      return;
    }

    const { error } = await supabase.auth.resetPasswordForEmail(resetEmail, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password&locale=${locale}`,
    });
    if (error) {
      setResetError(t('errors.resetSendError'));
      setResetLoading(false);
      return;
    }
    setResetSent(true);
    const until = Date.now() + 60000;
    sessionStorage.setItem('kynea_reset_until', String(until));
    setResetCooldown(60);
    setResetLoading(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    trackAuthAttempt({ action: 'login', method: 'email' });

    const supabase = createClient();
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password });

    if (authError) {
      setError(t('errors.invalidCredentials'));
      setLoginFailed(true);
      setLoading(false);
      return;
    }

    await redirectByRole(supabase, {
      refresh: () => router.refresh(),
      onSuccess: (path, _notice, role) => {
        if (role) trackLoginSuccess({ role, method: 'email' });
        startRouteProgress();
        router.push(redirectTarget ?? path);
      },
      onError: (msg) => { setError(msg); setLoading(false); },
    });
  }

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <header className="border-b border-neutral-200 px-6 py-4">
        <Link href="/">
          <Image src="/logo.png" alt="Kynea" width={90} height={30} priority style={{ height: 'auto' }} />
        </Link>
      </header>

      <div className="flex-1 flex flex-col-reverse lg:flex-row">
        {/* Formulario — sheet blanca que monta sobre la ilustración en mobile, columna izquierda en desktop */}
        <div className="relative z-10 -mt-7 lg:mt-0 flex-1 flex items-end lg:items-center justify-center px-5 pt-8 pb-12 lg:py-16 bg-white rounded-t-[28px] lg:rounded-none">
          <div className="w-full max-w-md">
            <h1 className="hidden lg:block text-[28px] font-black text-neutral-900 tracking-tight mb-1">{t('login.title')}</h1>
            <p className="hidden lg:block text-[15px] text-neutral-600 mb-7">{t('login.subtitle')}</p>

            {forgotMode ? (
              resetSent ? (
                <div key="reset-sent" className="flex flex-col items-center gap-4 py-4 animate-fade-in">
                  <p className="text-[15px] font-semibold text-neutral-900 text-center">{t('login.resetSentTitle')}</p>
                  <p className="text-[13px] text-neutral-600 text-center">
                    {t('login.resetSentPrefix')} <span className="font-semibold text-neutral-700">{resetEmail}</span> {t('login.resetSentSuffix')}
                  </p>
                  <button
                    type="button"
                    onClick={() => { setForgotMode(false); setResetSent(false); setResetEmail(''); shift(); }}
                    className="text-[13px] text-neutral-900 font-semibold hover:underline"
                  >
                    {t('login.backToLogin')}
                  </button>
                </div>
              ) : (
                <form key="reset-form" onSubmit={handleResetPassword} className="flex flex-col gap-4 animate-fade-in">
                  <p className="text-[15px] text-neutral-600">{t('login.forgotPrompt')}</p>
                  {resetError && <ErrorBanner>{resetError}</ErrorBanner>}
                  <div>
                    <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('common.emailLabel')}</label>
                    <input
                      type="email"
                      value={resetEmail}
                      onChange={e => setResetEmail(e.target.value)}
                      onFocus={shift}
                      placeholder={t('common.emailPlaceholder')}
                      required
                      className="input"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={resetLoading || resetCooldown > 0}
                    onClick={shift}
                    className="btn-dark w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {resetLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {resetLoading
                      ? t('login.sendingLink')
                      : resetCooldown > 0
                        ? t('login.sendLinkCooldown', { seconds: resetCooldown })
                        : t('login.sendLink')}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setForgotMode(false); shift(); }}
                    className="text-[13px] text-neutral-600 hover:text-neutral-700 text-center inline-flex items-center justify-center gap-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" /> {t('common.back')}
                  </button>
                </form>
              )
            ) : (
              <div key="login-form" className="animate-fade-in">
                <button
                  type="button"
                  onClick={() => { handleGoogle(); shift(); }}
                  disabled={googleLoading}
                  className={`w-full btn-outline mb-4 flex items-center justify-center gap-2 ${googleLoading ? 'cursor-wait disabled:opacity-75' : ''}`}
                >
                  {googleLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon className="w-4 h-4" />}
                  {googleLoading ? t('common.connectingGoogle') : t('common.continueWithGoogle')}
                </button>

                <div className="flex items-center gap-3 mb-4">
                  <div className="flex-1 h-px bg-neutral-200" />
                  <span className="text-[13px] text-neutral-400">{t('common.orWithEmail')}</span>
                  <div className="flex-1 h-px bg-neutral-200" />
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                  {error && (
                    <div className="animate-fade-in">
                      <ErrorBanner>{error}</ErrorBanner>
                      {loginFailed && (
                        <p className="text-[12px] text-neutral-400 mt-1.5 px-1">
                          {t('login.googleHint')}
                        </p>
                      )}
                    </div>
                  )}
                  <div>
                    <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('common.emailLabel')}</label>
                    <input
                      type="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      onFocus={shift}
                      placeholder={t('common.emailPlaceholder')}
                      required
                      className="input"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[13px] font-semibold text-neutral-700">{t('common.passwordLabel')}</label>
                      <button
                        type="button"
                        onClick={() => { setForgotMode(true); shift(); }}
                        className="text-[13px] text-neutral-900 font-semibold hover:underline"
                      >
                        {t('login.forgotPassword')}
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        onFocus={shift}
                        placeholder={t('common.passwordPlaceholder')}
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
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer select-none -mt-1">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={e => { setRememberMe(e.target.checked); shift(); }}
                      className="w-4 h-4 accent-primary shrink-0"
                    />
                    <span className="text-[13px] text-neutral-600">{t('login.rememberMe')}</span>
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    onClick={shift}
                    className={`btn-primary w-full mt-1 flex items-center justify-center gap-2 ${loading ? 'cursor-wait disabled:opacity-75' : ''}`}
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {loading ? t('login.submitting') : t('login.submit')}
                  </button>
                </form>

                <p className="text-center text-[13px] text-neutral-400 mt-5">
                  {t('login.noAccount')}{' '}
                  <Link href="/registro" onClick={() => { trackAuthCtaClick({ action: 'registro', location: 'login_page' }); shift(); }} className="text-neutral-900 font-semibold hover:underline">
                    {t('login.registerFree')}
                  </Link>
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Ilustración de marca — copy + ilustración lado a lado en mobile, panel único con overlay en desktop */}
        <div className="relative shrink-0 lg:flex-1 bg-primary overflow-hidden flex flex-col lg:justify-start lg:px-14 lg:pt-20 lg:h-auto">
          {/* Mobile: copy a la izquierda, ilustración pegada a la derecha, sin degradado */}
          <div className="lg:hidden flex items-stretch min-h-[300px]">
            <div className="flex-1 min-w-0 flex flex-col justify-center px-5 py-8">
              <p className="text-[12px] font-bold uppercase tracking-wide mb-1.5" style={{ color: '#E9C72A' }}>{t('login.heroEyebrow')}</p>
              <h2 className="text-[26px] font-black text-white tracking-tight leading-[1.15]">
                {t('login.heroTitle')}
              </h2>
            </div>
            <div className="relative w-[56%] shrink-0">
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
            <p className="text-[13px] font-bold uppercase tracking-wide mb-1.5" style={{ color: '#E9C72A' }}>{t('login.heroEyebrow')}</p>
            <h2 className="text-[46px] font-black text-white tracking-tight leading-[1.15]">
              {t('login.heroTitle')}
            </h2>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
      </div>
    }>
      <LoginPageContent />
    </Suspense>
  );
}
