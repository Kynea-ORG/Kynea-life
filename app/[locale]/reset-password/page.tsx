'use client';
import { useState, useEffect, Suspense } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { redirectByRole } from '@/lib/auth/redirectByRole';
import { trackAuthCtaClick } from '@/lib/analytics';
import ErrorBanner from '@/components/ErrorBanner';

function ResetPasswordContent() {
  const router = useRouter();
  const t = useTranslations('auth');
  const searchParams = useSearchParams();
  const isRecovery = searchParams.get('recovery') === '1';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sessionCheck, setSessionCheck] = useState<boolean | null>(null);

  const confirmMismatch = confirm.length > 0 && password !== confirm;
  const hasSession = isRecovery ? sessionCheck : false;

  function getResetErrorMessage(msg: string): string {
    const m = msg.toLowerCase();
    if (m.includes('same password') || m.includes('different from the old'))
      return t('errors.samePassword');
    if (m.includes('weak') || m.includes('too short'))
      return t('errors.weakPassword');
    if (m.includes('expired') || m.includes('invalid'))
      return t('errors.expiredLink');
    return t('errors.resetGeneric');
  }

  useEffect(() => {
    if (!isRecovery) return;
    createClient().auth.getSession().then(({ data: { session } }) => {
      if (!session) { setSessionCheck(false); return; }
      // Verify session was created recently (< 10 min) to reject pre-existing sessions
      try {
        const payload = JSON.parse(atob(session.access_token.split('.')[1]));
        setSessionCheck(Date.now() / 1000 - payload.iat < 600);
      } catch {
        setSessionCheck(false);
      }
    });
  }, [isRecovery]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setError(t('errors.passwordMinLength'));
      return;
    }
    if (password !== confirm) {
      setError(t('errors.passwordMismatch'));
      return;
    }
    setError('');
    setLoading(true);

    const supabase = createClient();
    const { error: updateError } = await supabase.auth.updateUser({ password });

    if (updateError) {
      setError(getResetErrorMessage(updateError.message));
      setLoading(false);
      return;
    }

    await redirectByRole(supabase, {
      refresh: () => router.refresh(),
      onSuccess: (path) => router.push(path),
      onError: (msg) => { setError(msg); setLoading(false); },
    });
  }

  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col">
      <header className="bg-white border-b border-neutral-200 px-6 py-4">
        <Link href="/">
          <Image src="/logo.png" alt="Kynea" width={90} height={30} priority />
        </Link>
      </header>

      <div className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-2xl shadow-sm border border-neutral-200 p-8">
            {hasSession === null ? (
              <div key="checking" className="flex justify-center py-8 animate-fade-in">
                <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
              </div>
            ) : !hasSession ? (
              <div key="invalid" className="flex flex-col items-center gap-4 py-4 text-center animate-fade-in">
                <p className="text-[17px] font-black text-neutral-900">{t('resetPassword.invalidTitle')}</p>
                <p className="text-[14px] text-neutral-600">
                  {t('resetPassword.invalidDesc')}
                </p>
                <Link href="/login" onClick={() => trackAuthCtaClick({ action: 'login', location: 'reset_password_page' })} className="btn-dark mt-2 inline-block px-6">
                  {t('resetPassword.goToLogin')}
                </Link>
              </div>
            ) : (
              <div key="form" className="animate-fade-in">
                <h1 className="text-[24px] font-black text-neutral-900 tracking-snug mb-1">{t('resetPassword.title')}</h1>
                <p className="text-[15px] text-neutral-600 mb-6">{t('resetPassword.subtitle')}</p>

                <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                  {error && <ErrorBanner>{error}</ErrorBanner>}
                  <div>
                    <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('resetPassword.newPasswordLabel')}</label>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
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
                  </div>
                  <div>
                    <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{t('resetPassword.confirmPasswordLabel')}</label>
                    <div className="relative">
                      <input
                        type={showConfirm ? 'text' : 'password'}
                        value={confirm}
                        onChange={e => setConfirm(e.target.value)}
                        placeholder={t('resetPassword.confirmPasswordPlaceholder')}
                        required
                        className={`input pr-11 ${confirmMismatch ? 'border-red focus:border-red' : ''}`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 transition-colors"
                      >
                        {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {confirmMismatch && (
                      <p className="text-[12px] text-red mt-1 animate-fade-in">{t('resetPassword.mismatch')}</p>
                    )}
                  </div>

                  <button type="submit" disabled={loading || confirmMismatch} className="btn-dark w-full mt-1 flex items-center justify-center gap-2">
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {loading ? t('resetPassword.submitting') : t('resetPassword.submit')}
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-neutral-400" />
      </div>
    }>
      <ResetPasswordContent />
    </Suspense>
  );
}
