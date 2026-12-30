'use client';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { formatLocalizedTimeSlots } from '@/lib/i18n/catalog';
import { formatSlotDuration, scheduleRangeText, weekdayInitials } from '@/lib/classes/detailInfo';
import type { DanceClass } from '@/lib/types';

// "Horario" (solo desktop): cada turno en texto, el rango de fechas y los días de la semana con clase marcados.
export default function ClassSchedule({ cls }: { cls: DanceClass }) {
  const locale = useLocale();
  const messages = useMessages();
  const t = useTranslations('classDetail');
  const slots = cls.timeSlots ?? [];
  if (slots.length === 0) return null;
  const range = scheduleRangeText(cls, { locale, messages });

  return (
    <section data-testid="class-schedule" className="hidden lg:block mb-8 pt-8 border-t border-neutral-100">
      <h2 className="font-extrabold text-neutral-900 text-[20px] mb-4">{t('sections.schedule')}</h2>
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0 leading-snug space-y-1">
          {slots.map((s, idx) => {
            const line = formatLocalizedTimeSlots([s], messages);
            const duration = formatSlotDuration(s);
            return (
              <p key={`${line}-${idx}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-bold text-neutral-900 text-[15px]">
                <span>{line}</span>
                {duration && (
                  <span
                    data-testid="schedule-slot-duration"
                    className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 whitespace-nowrap"
                  >
                    {duration}
                  </span>
                )}
              </p>
            );
          })}
          {range && <p className="text-[13px] text-neutral-500 mt-0.5">{range}</p>}
        </div>
        <ul aria-label={t('schedule.classDaysAria')} className="flex gap-2 shrink-0">
          {weekdayInitials(slots, messages).map((d, idx) => (
            <li
              key={`${d.name}-${idx}`}
              data-testid="weekday"
              data-active={d.active}
              aria-label={d.name}
              className={`w-9 h-9 rounded-full border flex items-center justify-center text-[13px] font-bold ${
                d.active ? 'bg-primary border-primary text-white' : 'border-neutral-200 text-neutral-500'
              }`}
            >
              {d.initial}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
