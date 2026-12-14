'use client';
import { useTranslations } from 'next-intl';

export default function DashboardProfesoresSkeleton() {
  const t = useTranslations('dashboard.skeletons');
  return (
    <div
      className="p-6 lg:p-8 max-w-3xl animate-pulse"
      aria-busy="true"
      aria-label={t('profesores')}
    >
      {/* Header */}
      <div className="mb-6">
        <div className="h-8 w-36 bg-neutral-200 rounded-md mb-2" />
        <div className="h-4 w-56 bg-neutral-100 rounded" />
      </div>

      {/* Centered content card */}
      <div className="bg-white card-dash p-10 text-center">
        <div className="w-12 h-12 bg-neutral-100 rounded-xl mx-auto mb-4" />
        <div className="h-5 w-32 bg-neutral-200 rounded mx-auto mb-3" />
        <div className="h-4 w-72 max-w-full bg-neutral-100 rounded mx-auto mb-2" />
        <div className="h-4 w-60 max-w-full bg-neutral-100 rounded mx-auto" />
      </div>
    </div>
  );
}
