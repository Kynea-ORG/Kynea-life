'use client';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Shield, Globe, Languages, Eye, EyeOff, Loader2, Check } from 'lucide-react';
import { LOCALES, type AppLocale } from '@/i18n/routing';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { updateProfile, updatePreferredLocale } from '@/lib/profiles/actions';
import { deleteAccount } from '@/lib/auth/actions';
import { useDelayedUnmount } from '@/lib/hooks/useDelayedUnmount';
import ErrorBanner from '@/components/ErrorBanner';

type Role = 'alumno' | 'profesor' | 'academia';

function ChangePasswordForm() {
  const t = useTranslations('dashboard.settings.security');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  const confirmMismatch = confirm.length > 0 && password !== confirm;

  function getPasswordErrorMessage(msg: string): string {
    const m = msg.toLowerCase();
    if (m.includes('same password') || m.includes('different from the old'))
      return t('errors.samePassword');
    if (m.includes('weak') || m.includes('too short'))
      return t('errors.weakPassword');
    if (m.includes('invalid login credentials'))
      return t('errors.invalidCredentials');
    return t('errors.generic');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setError(t('errors.minLength'));
      return;
    }
    if (password !== confirm) {
      setError(t('errors.mismatch'));
      return;
    }
    setError('');
    setSuccess(false);
    setLoading(true);

    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) {
      setError(t('errors.session'));
      setLoading(false);
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: current,
    });
    if (signInError) {
      setError(getPasswordErrorMessage(signInError.message));
      setLoading(false);
      return;
    }

    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError(getPasswordErrorMessage(updateError.message));
      setLoading(false);
      return;
    }

    setCurrent('');
    setPassword('');
    setConfirm('');
    setSuccess(true);
    setLoading(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <ErrorBanner>{error}</ErrorBanner>}
      {success && (
        <div className="flex items-center gap-2 bg-green-bg border-l-4 border-green text-[13px] font-medium px-4 py-3 rounded-lg text-green-text animate-fade-in">
          <Check className="w-4 h-4 shrink-0" /> {t('updated')}
        </div>
      )}
      <div>
        <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('currentPassword')}</label>
        <div className="relative">
          <input
            type={showCurrent ? 'text' : 'password'}
            value={current}
            onChange={e => setCurrent(e.target.value)}
            required
            className="input pr-11"
          />
          <button
            type="button"
            onClick={() => setShowCurrent(v => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 transition-colors"
          >
            {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>
      <div>
        <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('newPassword')}</label>
        <div className="relative">
          <input
            type={showPass ? 'text' : 'password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder={t('newPasswordPlaceholder')}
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
        <label className="block text-xs font-semibold text-neutral-700 mb-1.5">{t('confirmPassword')}</label>
        <div className="relative">
          <input
            type={showConfirm ? 'text' : 'password'}
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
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
          <p className="text-xs text-red mt-1 animate-fade-in">{t('passwordMismatch')}</p>
        )}
      </div>
      <button
        type="submit"
        disabled={loading || confirmMismatch}
        className="btn-primary flex items-center justify-center gap-2"
      >
        {loading && <Loader2 className="w-4 h-4 animate-spin" />}
        {loading ? t('saving') : t('savePassword')}
      </button>
    </form>
  );
}

export default function ConfiguracionClient({
  role,
  showWhatsapp: initialShowWhatsapp,
  showSpots: initialShowSpots,
}: {
  role: Role;
  showWhatsapp: boolean;
  showSpots: boolean;
}) {
  const t = useTranslations('dashboard.settings');
  const tLang = useTranslations('common.language');
  const rawLocale = useLocale();
  const activeLocale: AppLocale = (LOCALES as readonly string[]).includes(rawLocale)
    ? (rawLocale as AppLocale)
    : 'es';
  const router = useRouter();
  const isTeacher = role !== 'alumno';
  const [pendingLocale, setPendingLocale] = useState<AppLocale | null>(null);
  const selectedLocale = pendingLocale ?? activeLocale;
  const savingLocale = pendingLocale !== null;
  const [showWhatsapp, setShowWhatsapp] = useState(initialShowWhatsapp);
  const [savingWhatsapp, setSavingWhatsapp] = useState(false);
  const [showSpots, setShowSpots] = useState(initialShowSpots);
  const [savingSpots, setSavingSpots] = useState(false);

  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [toastOpen, setToastOpen] = useState(false);
  const shouldRenderToast = useDelayedUnmount(toastOpen, 200);

  useEffect(() => {
    if (!toastOpen) return;
    const timer = setTimeout(() => setToastOpen(false), 3000);
    return () => clearTimeout(timer);
  }, [toastOpen]);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setToastOpen(true);
  };

  async function handleLocaleChange(nextLocale: AppLocale) {
    if (nextLocale === selectedLocale || savingLocale) return;
    setPendingLocale(nextLocale);
    try {
      await updatePreferredLocale(nextLocale);
      showToast(t('language.saved'), 'success');
      router.replace('/dashboard/configuracion', { locale: nextLocale });
      router.refresh();
    } catch (err) {
      setPendingLocale(null);
      showToast(err instanceof Error ? err.message : t('language.error'), 'error');
    } finally {
      setPendingLocale(null);
    }
  }

  async function handleToggleWhatsapp(checked: boolean) {
    const previous = showWhatsapp;
    setShowWhatsapp(checked);
    setSavingWhatsapp(true);
    try {
      await updateProfile({ show_whatsapp: checked });
      showToast(
        checked ? t('visibility.whatsappVisible') : t('visibility.whatsappHidden'),
        'success'
      );
    } catch (err) {
      setShowWhatsapp(previous);
      showToast(err instanceof Error ? err.message : t('visibility.saveError'), 'error');
    } finally {
      setSavingWhatsapp(false);
    }
  }

  async function handleToggleSpots(checked: boolean) {
    const previous = showSpots;
    setShowSpots(checked);
    setSavingSpots(true);
    try {
      await updateProfile({ show_spots: checked });
      showToast(
        checked ? t('visibility.spotsVisible') : t('visibility.spotsHidden'),
        'success'
      );
    } catch (err) {
      setShowSpots(previous);
      showToast(err instanceof Error ? err.message : t('visibility.saveError'), 'error');
    } finally {
      setSavingSpots(false);
    }
  }

  async function handleDeleteAccount() {
    setDeletingAccount(true);
    try {
      await deleteAccount();
      router.push('/');
      router.refresh();
    } catch (err) {
      setDeletingAccount(false);
      setConfirmDeleteAccount(false);
      showToast(err instanceof Error ? err.message : t('dangerZone.deleteError'), 'error');
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-3xl">
      {shouldRenderToast && toast && (
        <div className={`fixed top-5 right-5 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-sm font-semibold transition-[opacity,transform] duration-200 ease-out ${
          toastOpen ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
        } ${
          toast.type === 'error' ? 'bg-red text-white' : 'bg-neutral-900 text-white'
        }`}>
          <span>{toast.msg}</span>
        </div>
      )}

      <div className="mb-6">
        <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        <p className="text-neutral-600 text-sm mt-1">{t('subtitle')}</p>
      </div>

      <div className="space-y-6">
        {/* Language preference */}
        <div className="bg-white card-dash p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 bg-neutral-100 rounded-xl flex items-center justify-center">
              <Languages className="w-5 h-5 text-neutral-900" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-neutral-900">{t('language.title')}</h2>
              <p className="text-xs text-neutral-600">{t('language.subtitle')}</p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <label htmlFor="preferred-locale-group" className="text-sm text-neutral-700 font-medium">
              {t('language.label')}
            </label>
            <div id="preferred-locale-group" role="radiogroup" aria-label={t('language.label')} className="inline-flex items-center gap-2">
              {LOCALES.map(loc => {
                const isSelected = loc === selectedLocale;
                return (
                  <button
                    key={loc}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={savingLocale}
                    onClick={() => handleLocaleChange(loc)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold border transition-colors active:scale-[0.98] disabled:opacity-60 ${
                      isSelected
                        ? 'bg-neutral-900 text-white border-neutral-900'
                        : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50 hover:text-neutral-900'
                    }`}
                  >
                    {savingLocale && isSelected && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {!savingLocale && isSelected && <Check className="w-3.5 h-3.5" />}
                    <span>{tLang(`names.${loc}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {isTeacher && (
          <div className="bg-white card-dash p-6">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 bg-neutral-100 rounded-xl flex items-center justify-center">
                <Globe className="w-5 h-5 text-neutral-900" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-neutral-900">{t('visibility.title')}</h2>
                <p className="text-xs text-neutral-600">{t('visibility.subtitle')}</p>
              </div>
            </div>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-neutral-700">{t('visibility.showWhatsapp')}</span>
                <label className={`relative inline-flex items-center ${savingWhatsapp ? 'cursor-wait' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    checked={showWhatsapp}
                    disabled={savingWhatsapp}
                    onChange={e => handleToggleWhatsapp(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-5 peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-neutral-900 peer-disabled:opacity-60" />
                </label>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-neutral-700">{t('visibility.showSpots')}</span>
                <label className={`relative inline-flex items-center ${savingSpots ? 'cursor-wait' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    checked={showSpots}
                    disabled={savingSpots}
                    onChange={e => handleToggleSpots(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-10 h-5 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-5 peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-transform peer-checked:bg-neutral-900 peer-disabled:opacity-60" />
                </label>
              </div>
            </div>
          </div>
        )}

        <div className="bg-white card-dash p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 bg-neutral-100 rounded-xl flex items-center justify-center">
              <Shield className="w-5 h-5 text-neutral-900" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-neutral-900">{t('security.title')}</h2>
              <p className="text-xs text-neutral-600">{t('security.subtitle')}</p>
            </div>
          </div>
          <ChangePasswordForm />
          <div className="flex items-center justify-between mt-6 pt-6 border-t border-neutral-100">
            <div className="flex items-center gap-2">
              <span className="text-sm text-neutral-400">{t('security.twoFactor')}</span>
              <span className="text-[10px] font-bold uppercase tracking-wide bg-neutral-100 text-neutral-400 rounded-full px-1.5 py-0.5">
                {t('security.comingSoon')}
              </span>
            </div>
            <label className="relative inline-flex items-center cursor-not-allowed">
              <input type="checkbox" checked={false} disabled readOnly className="sr-only peer" />
              <div className="w-10 h-5 bg-neutral-100 rounded-full opacity-60 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4" />
            </label>
          </div>
        </div>

        {/* Danger zone */}
        <div className="bg-red-bg rounded-xl border border-red p-6">
          <h2 className="text-lg font-bold text-red-text mb-2">{t('dangerZone.title')}</h2>
          <p className="text-sm text-red mb-4">{t('dangerZone.subtitle')}</p>
          {confirmDeleteAccount ? (
            <div className="flex items-center gap-3 flex-wrap animate-fade-in">
              <span className="text-sm font-semibold text-red-text">{t('dangerZone.confirmPrompt')}</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleDeleteAccount}
                  disabled={deletingAccount}
                  className="text-sm font-semibold text-white bg-red hover:bg-red-dark px-4 py-2 rounded-xl transition-colors active:scale-[0.97] disabled:opacity-60 flex items-center gap-2"
                >
                  {deletingAccount && <Loader2 className="w-4 h-4 animate-spin" />}
                  {deletingAccount ? t('dangerZone.deleting') : t('dangerZone.confirmCta')}
                </button>
                <button
                  onClick={() => setConfirmDeleteAccount(false)}
                  disabled={deletingAccount}
                  className="text-sm font-semibold text-neutral-600 hover:text-neutral-900 px-4 py-2 rounded-xl transition-colors active:scale-[0.97] disabled:opacity-60"
                >
                  {t('dangerZone.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmDeleteAccount(true)}
              className="text-sm font-semibold text-white bg-red hover:bg-red-dark px-4 py-2 rounded-xl transition-colors active:scale-[0.97]"
            >
              {t('dangerZone.deleteCta')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
