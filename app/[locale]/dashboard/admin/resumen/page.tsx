import { getTranslations } from 'next-intl/server';
import { fetchUserCounts } from '@/lib/admin/queries';

export const dynamic = 'force-dynamic';

function StatCard({ label, value, big = false }: { label: string; value: number; big?: boolean }) {
  return (
    <div className={`bg-white rounded-xl border p-6 shadow-sm ${big ? 'border-primary' : 'border-neutral-900'}`}>
      <p className={`font-black text-neutral-900 ${big ? 'text-4xl' : 'text-3xl'}`}>{value}</p>
      <p className="text-sm text-neutral-600 mt-1">{label}</p>
    </div>
  );
}

export default async function AdminResumenPage() {
  const [counts, t] = await Promise.all([
    fetchUserCounts(),
    getTranslations('dashboard.admin.resumen'),
  ]);

  return (
    <div className="p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-neutral-900">{t('title')}</h1>
        <p className="text-neutral-600 text-sm mt-1">{t('subtitle')}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label={t('totalUsers')} value={counts.total} big />
        <StatCard label={t('students')} value={counts.alumno} />
        <StatCard label={t('teachers')} value={counts.profesor} />
        <StatCard label={t('academies')} value={counts.academia} />
      </div>

      {(counts.academia > 0 || counts.academiaPending > 0 || counts.academiaRejected > 0) && (
        <div className="mt-4 bg-white card-dash p-6">
          <p className="text-sm font-bold text-neutral-900 mb-4">{t('academiesByStatus')}</p>
          <div className="flex flex-wrap items-center gap-8">
            <div>
              <p className="text-xl font-black text-neutral-900">{counts.academiaApproved}</p>
              <p className="text-xs text-neutral-600 mt-0.5">{t('approved')}</p>
            </div>
            <div>
              <p className="text-xl font-black text-neutral-900">{counts.academiaPending}</p>
              <p className="text-xs text-neutral-600 mt-0.5">{t('pendingReview')}</p>
            </div>
            <div>
              <p className="text-xl font-black text-neutral-900">{counts.academiaRejected}</p>
              <p className="text-xs text-neutral-600 mt-0.5">{t('rejected')}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
