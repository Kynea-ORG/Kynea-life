'use client';
import { useState, Suspense } from 'react';
import { useMessages } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, useRouter } from '@/i18n/navigation';
import { AlertCircle, X } from 'lucide-react';
import { trackAuthCtaClick } from '@/lib/analytics';

function readBannerMsg(messages: Record<string, unknown> | undefined, key: string, fallback: string): string {
  const auth = messages?.auth as Record<string, unknown> | undefined;
  const banner = auth?.authErrorBanner as Record<string, unknown> | undefined;
  const val = banner?.[key];
  return typeof val === 'string' ? val : fallback;
}

function AuthErrorBannerInner() {
  const messages = useMessages() as Record<string, unknown> | undefined;
  const searchParams = useSearchParams();
  const router = useRouter();
  const [dismissed, setDismissed] = useState(false);

  const errorCode = searchParams.get('error_code');
  const errorParam = searchParams.get('error');
  const show = !dismissed && !!(errorParam || errorCode);

  if (!show) return null;

  const expired = errorCode === 'otp_expired';
  const message = expired
    ? readBannerMsg(messages, 'expiredMessage', 'El enlace de confirmación expiró o ya fue usado. Solicita uno nuevo desde la pantalla de confirmación.')
    : readBannerMsg(messages, 'genericMessage', 'No pudimos completar la verificación. Intenta registrarte o iniciar sesión de nuevo.');

  function dismiss() {
    setDismissed(true);
    // Limpia los parámetros de error de la URL
    router.replace('/');
  }

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-md animate-fade-in">
      <div className="bg-white border border-red shadow-lg rounded-xl p-4 flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-red-bg flex items-center justify-center shrink-0">
          <AlertCircle className="w-5 h-5 text-red" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-neutral-900">{readBannerMsg(messages, 'title', 'Enlace no válido')}</p>
          <p className="text-[13px] text-neutral-600 mt-0.5">{message}</p>
          <div className="flex gap-3 mt-3">
            <Link
              href="/registro"
              className="text-[13px] font-semibold text-neutral-900 hover:underline"
              onClick={() => { trackAuthCtaClick({ action: 'registro', location: 'auth_error_banner' }); setDismissed(true); }}
            >
              {readBannerMsg(messages, 'createAccount', 'Crear cuenta')}
            </Link>
            <Link
              href="/login"
              className="text-[13px] font-semibold text-neutral-600 hover:text-neutral-700"
              onClick={() => { trackAuthCtaClick({ action: 'login', location: 'auth_error_banner' }); setDismissed(true); }}
            >
              {readBannerMsg(messages, 'login', 'Iniciar sesión')}
            </Link>
          </div>
        </div>
        <button onClick={dismiss} className="p-1 text-neutral-400 hover:text-neutral-700 transition-colors active:scale-90 shrink-0">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export default function AuthErrorBanner() {
  return (
    <Suspense fallback={null}>
      <AuthErrorBannerInner />
    </Suspense>
  );
}
