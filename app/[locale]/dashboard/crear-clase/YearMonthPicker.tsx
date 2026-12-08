'use client';
import { useTranslations } from 'next-intl';
import { CalendarDays, Check } from 'lucide-react';
import { calendarWindow, listSelectableMonths } from '@/lib/classes/series';

export default function YearMonthPicker({
  today,
  startDate,
  value,
  onChange,
}: {
  today: string;
  startDate: string;
  value: string[];
  onChange: (months: string[]) => void;
}) {
  const t = useTranslations('dashboard.yearMonthPicker');
  const selectable = new Set(listSelectableMonths(today, startDate));
  const startMonth = /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate.slice(0, 7) : null;
  if (!startMonth) return null;

  const months = calendarWindow(today);
  const toggle = (m: string) => {
    const next = value.includes(m) ? value.filter(x => x !== m) : [...value, m];
    onChange(next.sort());
  };

  function getMonthLabel(ym: string, short = false): string {
    const [year, monthStr] = ym.split('-');
    const idx = Math.max(0, Math.min(11, Number(monthStr) - 1));
    const name = short ? t(`shortMonths.${idx}`) : t(`months.${idx}`);
    return short ? name : `${name} ${year}`;
  }

  return (
    <div className="border border-neutral-200 rounded-xl p-3 sm:p-4 bg-neutral-50/50 space-y-2.5">
      <div className="flex items-center gap-2">
        <CalendarDays className="w-4 h-4 text-neutral-500 shrink-0" aria-hidden="true" />
        <p className="text-xs font-bold text-neutral-700">{t('title')}</p>
      </div>

      <div role="group" aria-label={t('groupAria')} className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
        {months.map((m, i) => {
          const isStart = m === startMonth;
          const selected = isStart || value.includes(m);
          const enabled = selectable.has(m);
          const showYear = i === 0 || m.endsWith('-01');
          return (
            <button
              key={m}
              type="button"
              aria-pressed={selected}
              aria-label={getMonthLabel(m) + (isStart ? ` ${t('startMonthSuffix')}` : '')}
              disabled={isStart || !enabled}
              onClick={() => toggle(m)}
              className={`text-xs px-2 py-1.5 rounded-xl border-2 font-semibold transition-colors flex items-center justify-center gap-1 ${
                isStart
                  ? 'bg-neutral-200 text-neutral-600 border-neutral-200 cursor-default'
                  : selected
                    ? 'bg-neutral-900 text-white border-neutral-900'
                    : enabled
                      ? 'border-neutral-200 text-neutral-600 hover:border-neutral-900'
                      : 'border-neutral-100 text-neutral-300 cursor-not-allowed'
              }`}
            >
              {isStart && <Check className="w-3 h-3" aria-hidden="true" />}
              {getMonthLabel(m, true)}
              {showYear && <span className="text-[10px] font-medium opacity-60">{m.slice(0, 4)}</span>}
            </button>
          );
        })}
      </div>

      <p className="text-[11px] leading-snug text-neutral-500">
        {value.length === 0
          ? t('helperEmpty')
          : t('helperWithCount', { count: value.length })}
      </p>
    </div>
  );
}
