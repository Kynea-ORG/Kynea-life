'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { GraduationCap } from 'lucide-react';
import BecomeTeacherModal from '@/components/BecomeTeacherModal';

export default function ProfesorConversionCard() {
  const t = useTranslations('dashboard.profesorConversion');
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="bg-primary-bg border border-primary/20 rounded-xl px-5 py-4 mb-6">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 bg-white rounded-lg flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold text-[15px] text-neutral-900">{t('title')}</p>
            <p className="text-[13px] text-neutral-600 mt-0.5">
              {t('description')}
            </p>
            <button type="button" onClick={() => setOpen(true)} className="btn-outline btn-sm mt-3 inline-flex">
              {t('cta')}
            </button>
          </div>
        </div>
      </div>

      {open && <BecomeTeacherModal onClose={() => setOpen(false)} />}
    </>
  );
}
