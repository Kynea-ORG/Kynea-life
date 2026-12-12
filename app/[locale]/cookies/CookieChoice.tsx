'use client';
import { writeConsent } from '@/lib/consent';
import { useAdConsent } from '@/lib/useAdConsent';

export interface CookieChoiceLabels {
  granted: string;
  denied: string;
  none: string;
  accept: string;
  reject: string;
}

export default function CookieChoice({ labels }: { labels: CookieChoiceLabels }) {
  const consent = useAdConsent();
  return (
    <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-[14px]">
      <p className="mb-3 font-medium text-neutral-800">{consent ? labels[consent] : labels.none}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { writeConsent('granted'); window.location.reload(); }} className="rounded-full bg-neutral-900 px-4 py-2 text-[13px] font-semibold text-white">{labels.accept}</button>
        <button type="button" onClick={() => { writeConsent('denied'); window.location.reload(); }} className="rounded-full border border-neutral-300 px-4 py-2 text-[13px] font-semibold text-neutral-700">{labels.reject}</button>
      </div>
    </div>
  );
}
