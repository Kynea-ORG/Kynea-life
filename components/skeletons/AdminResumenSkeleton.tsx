'use client';
import { useTranslations } from 'next-intl';

function StatCardSkeleton({ big = false }: { big?: boolean }) {
  return (
    <div className={`bg-white rounded-xl border p-6 shadow-sm ${big ? 'border-primary' : 'border-neutral-900'}`}>
      <div className={`${big ? 'h-10 w-20' : 'h-9 w-16'} bg-neutral-200 rounded mb-1.5`} />
      <div className="h-4 w-32 max-w-full bg-neutral-100 rounded" />
    </div>
  );
}

export default function AdminResumenSkeleton() {
  const t = useTranslations('dashboard.skeletons');
  return (
    <div
      className="p-6 lg:p-8 animate-pulse"
      aria-busy="true"
      aria-label={t('adminResumen')}
    >
      {/* Page header */}
      <div className="mb-6">
        <div className="h-8 w-36 bg-neutral-200 rounded-md mb-2" />
        <div className="h-4 w-80 max-w-full bg-neutral-100 rounded" />
      </div>

      {/* User counters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCardSkeleton big />
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </div>

      {/* Academies by status */}
      <div className="mt-4 bg-white card-dash p-6">
        <div className="h-4 w-40 bg-neutral-200 rounded mb-4" />
        <div className="flex flex-wrap items-center gap-8">
          {[0, 1, 2].map((i) => (
            <div key={i}>
              <div className="h-6 w-10 bg-neutral-200 rounded mb-1.5" />
              <div className="h-3.5 w-24 bg-neutral-100 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
