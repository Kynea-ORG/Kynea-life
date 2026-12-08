'use client';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import Image from 'next/image';
import { Loader2, Eye, EyeOff, Check, X, LayoutGrid, Users, ShieldCheck, MessageCircle } from 'lucide-react';
import GoogleIcon from '@/components/GoogleIcon';
import { trackAuthCtaClick } from '@/lib/analytics';
import { useSignupForm } from '@/lib/auth/useSignupForm';
import ErrorBanner from '@/components/ErrorBanner';

const BENEFIT_KEYS = [
  { Icon: LayoutGrid,    key: 'benefit1' },
  { Icon: Users,         key: 'benefit2' },
  { Icon: ShieldCheck,   key: 'benefit3' },
  { Icon: MessageCircle, key: 'benefit4' },
] as const;

export default function AcademiasClient({ teacherCount }: { teacherCount: number }) {
  const t = useTranslations('auth');
  const ta = useTranslations('auth.joinAcademy');
  // Academia onboarding is the same wizard as profesor plus its own fields
  // (RUC, sede principal) — see app/onboarding/page.tsx and docs/TASKS.md
  // sección 8. Publicar queda bloqueado hasta que Kynea apruebe la cuenta
  // (profiles.academia_approved_at) — el resto de la cuenta funciona sin
  // restricción desde el día uno.
  const {
    termsAccepted, setTermsAccepted,
    form, setForm,
    showPass, setShowPass,
    error, loading, googleLoading,
    passwordChecks, passwordValid,
    handleSubmit, handleGoogle,
  } = useSignupForm('academia');

  return (
    <div className="min-h-screen flex flex-col bg-white">
      <header className="border-b border-neutral-200 px-6 py-4">
        <Link href="/">
          <Image src="/logo.png" alt="Kynea" width={90} height={30} priority style={{ height: 'auto' }} />
        </Link>
      </header>

      <div className="flex-1 flex flex-col-reverse lg:flex-row">
        {/* Formulario — sheet blanca que monta sobre el panel oscuro en mobile, columna izquierda en desktop */}
        <div className="relative z-10 -mt-7 lg:mt-0 flex-1 flex items-start lg:items-center justify-center px-5 pt-8 pb-12 lg:py-16 bg-white rounded-t-[28px] lg:rounded-none">
          <div className="w-full max-w-md">
            <h1 className="hidden lg:block text-[28px] font-black text-neutral-900 tracking-tight leading-tight mb-2">
              {ta('title')}
            </h1>
            <p className="hidden lg:block text-[15px] text-neutral-600 mb-7">
              {ta('subtitle')}
            </p>

            {error && <ErrorBanner className="mb-4">{error}</ErrorBanner>}

            <form onSubmit={handleSubmit} className="flex flex-col gap-4 mb-5">
              <div>
                <label className="block text-[13px] font-semibold text-neutral-700 mb-1.5">{ta('nameLabel')}</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder={ta('namePlaceholder')}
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

              <label className="flex items-start gap-3 cursor-pointer select-none">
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
                  </Link>{' '}
                  {t('common.termsSuffix')}
                </span>
              </label>

              <button
                type="submit"
                disabled={loading || !passwordValid || !termsAccepted}
                className={`btn-primary w-full mt-1 flex items-center justify-center gap-2 ${loading ? 'cursor-wait disabled:opacity-75' : ''}`}
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                {loading ? t('register.submitting') : ta('submit')}
              </button>
            </form>

            <button
              type="button"
              onClick={handleGoogle}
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
              <Link href="/login" onClick={() => trackAuthCtaClick({ action: 'login', location: 'academias_page' })} className="text-neutral-900 font-semibold hover:underline">
                {t('register.loginLink')}
              </Link>
            </p>
            <p className="text-center text-[13px] text-neutral-400 mt-2">
              {ta('teacherPrompt')}{' '}
              <Link href="/profesores/unete" onClick={() => trackAuthCtaClick({ action: 'registro', location: 'academias_page' })} className="text-neutral-900 font-semibold hover:underline">
                {ta('teacherLink')}
              </Link>
            </p>
          </div>
        </div>

        {/* Propuesta de valor — panel oscuro, sin ilustración: distingue esta
            landing de /profesores/unete a simple vista y evita depender de un asset
            gráfico propio de academias que todavía no existe. */}
        <div className="relative shrink-0 lg:flex-1 bg-neutral-900 overflow-hidden flex flex-col lg:justify-center lg:px-14 lg:h-auto">
          {/* Mobile: compacto, solo copy */}
          <div className="lg:hidden px-5 py-5">
            <h2 className="text-[17px] font-black text-white tracking-tight leading-[1.2]">
              {ta('heroTitle')}
            </h2>
          </div>

          {/* Copy desktop */}
          <div className="hidden lg:block relative z-10 lg:max-w-lg">
            <p className="text-[13px] font-bold uppercase tracking-wide mb-1.5 text-pink-200">{ta('heroEyebrow')}</p>
            <h2 className="text-[46px] font-black text-white tracking-tight leading-[1.15] mb-5">
              {ta('heroTitle')}
            </h2>

            <ul className="flex flex-col gap-2.5 mb-6">
              {BENEFIT_KEYS.map(({ Icon, key }) => (
                <li key={key} className="flex items-start gap-2.5">
                  <Icon className="w-4 h-4 text-white shrink-0 mt-0.5" />
                  <span className="text-[15px] font-bold text-white leading-snug">{ta(key)}</span>
                </li>
              ))}
            </ul>

            {teacherCount > 0 && (
              <div className="inline-flex items-center gap-2 bg-white border border-neutral-900 rounded-full py-1.5 pl-2 pr-4">
                <span className="relative inline-flex w-2 h-2 rounded-full bg-green shrink-0">
                  <span className="absolute inset-0 rounded-full bg-green animate-ping" />
                </span>
                <span className="text-[12.5px] font-bold text-neutral-900">
                  <span className="text-pink-600">{teacherCount}+</span> {ta('socialProof')}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
