'use client';
import { useTranslations } from 'next-intl';

const ROLE_ROWS = [0, 1, 2];
const ROLE_MODE_OPTIONS = [0, 1, 2];
const FLAG_PILLS = [0, 1, 2];

export default function AdminBetaSkeleton() {
  const t = useTranslations('dashboard.skeletons');
  return (
    <div
      className="p-6 lg:p-8 max-w-5xl animate-pulse"
      aria-busy="true"
      aria-label={t('adminBeta')}
    >
      {/* Header: icono + título en una fila y subtítulo debajo */}
      <div className="mb-5">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-neutral-200 shrink-0" />
          <div className="h-8 w-56 max-w-full bg-neutral-200 rounded-md" />
        </div>
        <div className="h-4 w-full max-w-xl bg-neutral-100 rounded mt-2" />
      </div>

      {/* Sub-tabs segmentados: Features N | Beta testers N */}
      <div className="inline-flex rounded-xl bg-neutral-100 p-1 mb-6">
        <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white shadow-sm">
          <div className="w-4 h-4 rounded bg-neutral-200 shrink-0" />
          <div className="h-4 w-20 bg-neutral-200 rounded" />
          <div className="h-4 w-5 rounded-full bg-neutral-200" />
        </div>
        <div className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg">
          <div className="w-4 h-4 rounded bg-neutral-200 shrink-0" />
          <div className="h-4 w-28 bg-neutral-200 rounded" />
          <div className="h-4 w-5 rounded-full bg-neutral-200" />
        </div>
      </div>

      {/* Pills de flags con punto de estado */}
      <div className="flex flex-wrap gap-2 mb-5">
        {FLAG_PILLS.map((pill) => {
          const active = pill === 0;
          return (
            <div
              key={pill}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-semibold border ${
                active
                  ? 'bg-neutral-900 border-neutral-900'
                  : 'bg-white border-neutral-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  active ? 'bg-neutral-500' : 'bg-neutral-300'
                }`}
              />
              <div
                className={`h-4 bg-neutral-300 rounded ${
                  pill === 1 ? 'w-24' : 'w-20'
                }`}
              />
            </div>
          );
        })}
      </div>

      {/* Tarjeta única de configuración del flag */}
      <section className="bg-white card-dash p-5 sm:p-6 mb-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="h-6 w-40 bg-neutral-200 rounded" />
              <div className="h-5 w-24 bg-neutral-100 rounded-md" />
              <div className="h-5 w-16 bg-neutral-100 rounded-full border border-neutral-200" />
            </div>
            <div className="h-4 w-full max-w-xl bg-neutral-100 rounded mt-2" />
          </div>
        </div>

        {/* Acceso por rol: 3 filas compactas con selector segmentado */}
        <div>
          <div className="h-3 w-24 bg-neutral-200 rounded mb-3" />
          <div className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 bg-neutral-50/40 overflow-hidden">
            {ROLE_ROWS.map((role) => (
              <div
                key={role}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white/80"
              >
                <div className="h-5 w-20 bg-neutral-200 rounded" />
                <div className="inline-flex items-center rounded-xl bg-neutral-100 p-1 gap-0.5">
                  {ROLE_MODE_OPTIONS.map((option) => (
                    <div
                      key={option}
                      className={`px-3 py-1.5 rounded-lg ${
                        option === 1 ? 'bg-white shadow-sm' : ''
                      }`}
                    >
                      <div
                        className={`h-4 bg-neutral-200 rounded ${
                          option === 1 ? 'w-20' : 'w-12'
                        }`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Auto-enable switches: Admins + Beta testers */}
        <div className="grid sm:grid-cols-2 gap-3">
          {[0, 1].map((row) => (
            <div
              key={row}
              className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 shrink-0" />
                <div className="min-w-0 space-y-1.5">
                  <div className="h-4 w-28 bg-neutral-200 rounded" />
                  <div className="h-3 w-40 max-w-full bg-neutral-100 rounded" />
                </div>
              </div>
              <div className="h-6 w-11 shrink-0 rounded-full bg-neutral-200" />
            </div>
          ))}
        </div>

        {/* Resumen de acceso por usuario (abre modal, no lista) */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 rounded-xl border border-neutral-200 bg-neutral-50/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white border border-neutral-200 shrink-0" />
            <div className="min-w-0 space-y-1.5">
              <div className="h-4 w-32 bg-neutral-200 rounded" />
              <div className="h-3 w-44 max-w-full bg-neutral-100 rounded" />
            </div>
          </div>
          <div className="h-8 w-28 shrink-0 rounded-xl bg-neutral-100 border border-neutral-300" />
        </div>
      </section>
    </div>
  );
}
