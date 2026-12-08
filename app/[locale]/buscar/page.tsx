'use client';
import { Suspense, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';

function Redirector() {
  const t = useTranslations('common.classCard');
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    const qs = params.toString();
    router.replace(`/clases${qs ? `?${qs}` : ''}`);
  }, [params, router]);
  return (
    <div className="min-h-screen flex items-center justify-center text-neutral-400 text-sm">
      {t('opening')}
    </div>
  );
}

export default function BuscarPage() {
  return (
    <Suspense fallback={null}>
      <Redirector />
    </Suspense>
  );
}
