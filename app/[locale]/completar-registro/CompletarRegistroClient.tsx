'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import Image from 'next/image';
import { User, BookOpen, Building2, Loader2, Check } from 'lucide-react';
import { completeOAuthRegistration } from '@/lib/auth/actions';
import ErrorBanner from '@/components/ErrorBanner';
import { safeRedirectPath } from '@/lib/utils';
import { stripLocaleFromPath } from '@/lib/i18n/paths';
import { trackAuthAttempt } from '@/lib/analytics';

type Role = 'alumno' | 'profesor' | 'academia';

const ROLES: { key: Role; icon: React.ElementType }[] = [
  { key: 'alumno',   icon: User },
  { key: 'profesor', icon: BookOpen },
  { key: 'academia', icon: Building2 },
];

interface Props {
  userName: string;
  userEmail: string;
  userAvatar: string;
}

export default function CompletarRegistroClient({ userName, userEmail, userAvatar }: Props) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations('auth');
  const searchParams = useSearchParams();
  const rawRedirectTarget = safeRedirectPath(searchParams.get('redirect'));
  const redirectTarget = rawRedirectTarget ? stripLocaleFromPath(rawRedirectTarget) : null;
  const [selected, setSelected] = useState<Role | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleContinue() {
    if (!selected || !termsAccepted || loading) return;
    setLoading(true);
    setError('');
    trackAuthAttempt({ action: 'registro', method: 'google' });
    try {
      await completeOAuthRegistration(selected, locale);
      router.refresh();
      // Every role goes through /onboarding on first signup — alumno gets a
      // short intro carousel, profesor/academia the full wizard.
      // redirectTarget (e.g. the class the user was trying to contact) rides along.
      router.push(redirectTarget ? `/onboarding?new=1&redirect=${encodeURIComponent(redirectTarget)}` : '/onboarding?new=1');
    } catch {
      setError(t('errors.saveRoleError'));
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col">
      <header className="bg-white border-b border-neutral-200 px-6 py-4">
        <Link href="/">
          <Image src="/logo.png" alt="Kynea" width={90} height={30} priority style={{ height: 'auto' }} />
        </Link>
      </header>

      <div className="flex-1 flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          <div className="bg-white rounded-2xl shadow-sm border border-neutral-200 p-8">

            {/* Confirmación de identidad */}
            <div className="flex items-center gap-3 p-3.5 bg-neutral-50 rounded-xl border border-neutral-200 mb-7">
              {userAvatar ? (
                <div className="relative w-10 h-10 rounded-full overflow-hidden shrink-0">
                  <Image src={userAvatar} alt={userName} fill sizes="40px" className="object-cover" />
                </div>
              ) : (
                <div className="w-10 h-10 rounded-full bg-neutral-900 text-white flex items-center justify-center text-sm font-bold shrink-0">
                  {userName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-neutral-900 truncate">{userName}</p>
                <p className="text-[12px] text-neutral-600 truncate">{userEmail}</p>
              </div>
            </div>

            <h1 className="text-[24px] font-black text-neutral-900 tracking-snug mb-1">
              {t('completeRegister.title')}
            </h1>
            <p className="text-[15px] text-neutral-600 mb-6">
              {t('completeRegister.subtitle')}
            </p>

            <div className="flex flex-col gap-3 mb-6">
              {ROLES.map(r => {
                const Icon = r.icon;
                const isSelected = selected === r.key;
                return (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => !loading && setSelected(r.key)}
                    disabled={loading}
                    className={`flex items-center gap-4 p-4 rounded-xl border-2 text-left transition-[border-color,background-color] active:scale-[0.98] ${
                      isSelected
                        ? 'border-neutral-900 bg-neutral-50'
                        : 'border-neutral-200 hover:border-neutral-400 disabled:hover:border-neutral-200 disabled:cursor-not-allowed'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isSelected ? 'bg-neutral-900 text-white' : 'bg-neutral-100 text-neutral-600'
                    }`}>
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-neutral-900 text-[15px]">{t(`completeRegister.roles.${r.key}.label`)}</p>
                      <p className="text-[13px] text-neutral-600">{t(`completeRegister.roles.${r.key}.description`)}</p>
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-[background-color,border-color] ${
                      isSelected ? 'bg-neutral-900 border-neutral-900' : 'border-neutral-300'
                    }`}>
                      {isSelected && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Terms checkbox */}
            <label className="flex items-start gap-3 cursor-pointer mb-5 select-none">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={e => setTermsAccepted(e.target.checked)}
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

            {error && <ErrorBanner className="mb-4">{error}</ErrorBanner>}

            <button
              type="button"
              onClick={handleContinue}
              disabled={!selected || !termsAccepted || loading}
              className="btn-dark w-full flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading ? t('completeRegister.saving') : t('completeRegister.continue')}
            </button>

          </div>
        </div>
      </div>
    </div>
  );
}
