'use client';
import { useTranslations } from 'next-intl';

interface AdminTableSkeletonProps {
  ariaLabel?: string;
  columns?: string;
  showAction?: boolean;
  withRowActions?: boolean;
  showPagination?: boolean;
  showSearch?: boolean;
  showFilters?: boolean;
  rows?: number;
}

export default function AdminTableSkeleton({
  ariaLabel,
  columns = '1.6fr 2fr 1fr 1.2fr 1.4fr',
  showAction = false,
  withRowActions = false,
  showPagination = false,
  showSearch = false,
  showFilters = false,
  rows = 5,
}: AdminTableSkeletonProps) {
  const t = useTranslations('dashboard.skeletons');
  const columnCount = columns.trim().split(/\s+/).length;

  return (
    <div
      className="p-6 lg:p-8 animate-pulse"
      aria-busy="true"
      aria-label={ariaLabel ?? t('adminTable')}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <div className="h-8 w-52 max-w-full bg-neutral-200 rounded-md mb-2" />
          <div className="h-4 w-40 bg-neutral-100 rounded" />
        </div>
        {showAction && (
          <div className="h-10 w-36 bg-neutral-200 rounded-btn shrink-0" />
        )}
      </div>

      {/* Search + status filters */}
      {(showSearch || showFilters) && (
        <div className="flex flex-col md:flex-row md:items-center gap-3 mb-5">
          {showSearch && (
            <div className="flex-1 flex items-center gap-2 border border-neutral-200 rounded-xl px-3 py-2 bg-white">
              <div className="w-4 h-4 rounded bg-neutral-200 shrink-0" />
              <div className="h-5 flex-1 bg-neutral-100 rounded" />
            </div>
          )}
          {showFilters && (
            <div className="flex items-center gap-1.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-9 w-24 rounded-btn bg-neutral-100" />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Desktop table */}
      <div className="hidden md:block bg-white rounded-xl shadow-sm border border-neutral-900 overflow-hidden">
        <div
          className="grid gap-4 px-6 py-4 border-b border-neutral-100"
          style={{ gridTemplateColumns: columns }}
        >
          {Array.from({ length: columnCount }).map((_, col) => (
            <div key={col} className="h-3.5 w-16 bg-neutral-100 rounded" />
          ))}
        </div>
        <div className="divide-y divide-neutral-100">
          {Array.from({ length: rows }).map((_, row) => (
            <div
              key={row}
              className="grid gap-4 items-center px-6 py-4"
              style={{ gridTemplateColumns: columns }}
            >
              <div className="space-y-1.5 min-w-0">
                <div className="h-4 w-3/4 bg-neutral-200 rounded" />
                {withRowActions && <div className="h-3 w-1/2 bg-neutral-100 rounded" />}
              </div>
              {Array.from({ length: Math.max(0, columnCount - 2) }).map((_, col) => (
                <div key={col}>
                  <div className="h-4 w-4/5 bg-neutral-100 rounded" />
                </div>
              ))}
              <div>
                {withRowActions ? (
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-16 bg-neutral-200 rounded-btn" />
                    <div className="h-8 w-16 bg-neutral-100 rounded-btn border border-neutral-200" />
                  </div>
                ) : (
                  <div className="h-3.5 w-20 bg-neutral-100 rounded" />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="bg-white card-dash p-4 space-y-2.5">
            <div className="h-4 w-40 bg-neutral-200 rounded" />
            <div className="h-3.5 w-48 bg-neutral-100 rounded" />
            <div className="flex items-center gap-2 pt-0.5">
              <div className="h-5 w-20 bg-neutral-100 rounded-full" />
              <div className="h-3.5 w-20 bg-neutral-100 rounded" />
            </div>
            {withRowActions ? (
              <div className="flex items-center gap-2 pt-1">
                <div className="h-9 flex-1 bg-neutral-200 rounded-btn" />
                <div className="h-9 flex-1 bg-neutral-100 rounded-btn border border-neutral-200" />
              </div>
            ) : (
              <div className="h-3.5 w-36 bg-neutral-100 rounded" />
            )}
          </div>
        ))}
      </div>

      {showPagination && (
        <div className="flex items-center justify-between mt-4">
          <div className="h-8 w-24 bg-neutral-100 rounded-btn border border-neutral-200" />
          <div className="h-4 w-32 bg-neutral-100 rounded" />
          <div className="h-8 w-24 bg-neutral-100 rounded-btn border border-neutral-200" />
        </div>
      )}
    </div>
  );
}
