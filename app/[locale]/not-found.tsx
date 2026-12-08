import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export default function NotFound() {
  const t = useTranslations('common.notFound');

  return (
    <div className="min-h-screen bg-neutral-50 flex items-center justify-center px-4">
      <div className="text-center max-w-md">
        <div className="mb-6">
          <Image src="/logo.png" alt="Kynea" width={120} height={40} className="mx-auto" />
        </div>
        <h1 className="text-6xl font-black text-neutral-900 mb-4">404</h1>
        <h2 className="text-xl font-bold text-neutral-900 mb-2">{t('title')}</h2>
        <p className="text-neutral-600 mb-8">{t('description')}</p>
        <Link
          href="/"
          prefetch={false}
          className="inline-flex items-center gap-2 bg-neutral-900 hover:bg-neutral-800 text-white font-bold px-8 py-3 rounded-btn transition-colors active:scale-[0.97]"
        >
          {t('cta')}
        </Link>
      </div>
    </div>
  );
}
