'use client';
import { useTranslations } from 'next-intl';

export default function DashboardMisReservasSkeleton() {
  const t = useTranslations('dashboard.skeletons');
  return (
    <div
      className="p-6 lg:p-8 w-full max-w-6xl animate-pulse"
      aria-busy="true"
      aria-label={t('misReservas')}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <div className="h-8 w-44 bg-neutral-200 rounded-md mb-2" />
          <div className="h-4 w-96 max-w-full bg-neutral-100 rounded" />
        </div>
        <div className="h-9 w-44 bg-neutral-200/80 rounded-btn shrink-0 hidden sm:block" />
      </div>

      {/* Tabs estilo pill (Próximas / Historial / Calendario) */}
      <div className="inline-flex gap-1 mb-6 bg-neutral-100 rounded-xl p-1 max-w-full">
        <div className="h-9 w-28 bg-white rounded-lg shadow-sm" />
        <div className="h-9 w-24 bg-neutral-200/60 rounded-lg" />
        <div className="h-9 w-28 bg-neutral-200/60 rounded-lg" />
      </div>

      {/* Grid Maestro-Detalle de 2 tarjetas con igual altura en desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5 lg:gap-6 items-stretch">
        {/* Panel izquierdo: filtro + lista maestra de reservas */}
        <div className="flex flex-col bg-white card-dash overflow-hidden min-w-0 lg:h-[calc(100dvh-230px)] lg:min-h-[540px] lg:max-h-[760px]">
          <div className="px-4 py-3 border-b border-neutral-100 bg-neutral-50/70 flex items-center gap-2 shrink-0">
            <div className="h-8 w-16 bg-neutral-300/80 rounded-lg" />
            <div className="h-8 w-36 bg-neutral-200/80 rounded-lg" />
          </div>

          <div className="p-2.5 space-y-1.5 flex-1 min-h-0 overflow-hidden">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className={`px-4 py-3.5 rounded-lg ${i === 0 ? 'bg-neutral-100/80' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-4 w-32 bg-neutral-200 rounded" />
                  <div className="h-5 w-20 bg-neutral-200/80 rounded-full shrink-0" />
                </div>
                <div className="mt-2 h-4 w-52 max-w-full bg-neutral-200/80 rounded" />
                <div className="mt-1.5 h-3.5 w-32 bg-neutral-100 rounded" />
              </div>
            ))}
          </div>
        </div>

        {/* Panel derecho: cabecera con portada + secciones de detalle */}
        <div className="hidden lg:flex flex-col bg-white card-dash overflow-hidden min-w-0 lg:h-[calc(100dvh-230px)] lg:min-h-[540px] lg:max-h-[760px]">
          <div className="px-6 py-5 bg-white border-b border-neutral-100 shrink-0">
            <div className="flex items-start gap-4">
              <div className="w-16 h-16 rounded-xl bg-neutral-200 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="h-5 w-60 max-w-full bg-neutral-200 rounded" />
                  <div className="h-5 w-24 bg-neutral-100 rounded-full shrink-0" />
                </div>
                <div className="h-3.5 w-36 bg-neutral-100 rounded" />
                <div className="h-3.5 w-48 bg-neutral-100 rounded" />
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5 flex-1 min-h-0 overflow-hidden">
            <div className="space-y-2.5">
              <div className="h-3.5 w-28 bg-neutral-200 rounded" />
              <div className="h-4 w-64 bg-neutral-100 rounded" />
              <div className="flex gap-2 pt-1">
                <div className="h-8 w-32 bg-neutral-100 border border-neutral-200 rounded-btn" />
                <div className="h-8 w-36 bg-neutral-100 border border-neutral-200 rounded-btn" />
              </div>
            </div>

            <div className="pt-4 border-t border-neutral-100 space-y-2.5">
              <div className="h-3.5 w-36 bg-neutral-200 rounded" />
              <div className="h-24 w-full bg-neutral-100/80 rounded-xl" />
            </div>

            <div className="pt-4 border-t border-neutral-100 flex items-center justify-between">
              <div className="h-3.5 w-72 max-w-full bg-neutral-100 rounded" />
              <div className="h-8 w-32 bg-neutral-100 border border-neutral-200 rounded-btn" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
