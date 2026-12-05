import { getTranslations } from 'next-intl/server';
import { Building2 } from 'lucide-react';
import { Link } from '@/i18n/navigation';

type ConversionStatus = 'pending' | 'approved' | 'rejected' | null;

// Lives on the dashboard home (not Configuración) on purpose — a profesor
// only sees Configuración when they go looking for something specific, so
// an opportunity like "become an academia" was going unnoticed there. This
// is the first thing rendered after the page header instead.
export default async function AcademiaConversionCard({ initialStatus }: { initialStatus: ConversionStatus }) {
  const t = await getTranslations('dashboard.academiaConversion');

  if (initialStatus === 'pending') {
    return (
      <div className="flex items-center gap-3 bg-yellow-bg border border-yellow-dark/30 rounded-xl px-5 py-4 mb-6">
        <Building2 className="w-4 h-4 text-neutral-700 shrink-0" />
        <p className="text-[14px] font-semibold text-neutral-800">
          {t('pendingNotice')}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-pink-50 border border-pink-100 rounded-xl px-5 py-4 mb-6">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 bg-white rounded-lg flex items-center justify-center shrink-0">
          <Building2 className="w-4 h-4 text-pink-600" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-bold text-[15px] text-neutral-900">{t('title')}</p>
          <p className="text-[13px] text-neutral-600 mt-0.5">
            {t('description')}
            {initialStatus === 'rejected' && ` ${t('retrySuffix')}`}
          </p>
          <Link href="/convertir-academia" className="btn-outline btn-sm mt-3 inline-flex">
            {t('cta')}
          </Link>
        </div>
      </div>
    </div>
  );
}
