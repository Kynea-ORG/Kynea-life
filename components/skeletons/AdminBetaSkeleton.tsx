'use client';
import { useTranslations } from 'next-intl';

export default function AdminBetaSkeleton() {
  const t = useTranslations('dashboard.skeletons');
  return (
    <div
      className="p-6 lg:p-8 max-w-5xl animate-pulse"
      aria-busy="true"
      aria-label={t('adminBeta')}
    >
      {/* Header */}
      <div className="mb-6">
        <div className="h-8 w-52 bg-neutral-200 rounded-md mb-2" />
        <div className="h-4 w-full max-w-2xl bg-neutral-100 rounded mb-1.5" />
        <div className="h-4 w-72 bg-neutral-100 rounded" />
      </div>

      {/* Flag config card */}
      <div className="bg-white card-dash p-5 sm:p-6 mb-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2">
              <div className="h-6 w-44 bg-neutral-200 rounded" />
              <div className="h-5 w-20 bg-neutral-100 rounded-full" />
            </div>
            <div className="h-4 w-full max-w-xl bg-neutral-100 rounded" />
          </div>
          <div className="h-6 w-24 bg-neutral-100 rounded-full shrink-0" />
        </div>

        <div className="grid sm:grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-neutral-100" />
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-neutral-100">
          <div className="flex items-center gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-8 w-24 rounded-full bg-neutral-100" />
            ))}
          </div>
          <div className="flex items-center gap-3">
            <div className="h-4 w-40 bg-neutral-100 rounded" />
            <div className="h-6 w-11 rounded-full bg-neutral-200" />
          </div>
        </div>
      </div>

      {/* User search + filters */}
      <div className="space-y-3 mb-4">
        <div className="flex items-center gap-2 border border-neutral-200 rounded-xl px-3 py-2 bg-white">
          <div className="w-4 h-4 rounded bg-neutral-200 shrink-0" />
          <div className="h-5 flex-1 bg-neutral-100 rounded" />
          <div className="h-7 w-16 bg-neutral-200 rounded-lg shrink-0" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-7 w-20 rounded-full bg-neutral-100" />
          ))}
        </div>
      </div>

      {/* Users list */}
      <div className="divide-y divide-neutral-100 bg-white card-dash overflow-hidden">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5">
            <div className="w-10 h-10 rounded-full bg-neutral-200 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="h-4 w-48 max-w-full bg-neutral-200 rounded" />
              <div className="h-3 w-56 max-w-full bg-neutral-100 rounded" />
            </div>
            <div className="h-6 w-11 rounded-full bg-neutral-200 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}
