'use client';
import { writeConsent } from '@/lib/consent';
import { useAdConsent } from '@/lib/useAdConsent';

const LABEL = { granted: 'Aceptaste las cookies publicitarias.', denied: 'Rechazaste las cookies publicitarias.' } as const;

export default function CookieChoice() {
  const consent = useAdConsent();
  return (
    <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-4 text-[14px]">
      <p className="mb-3 font-medium text-neutral-800">{consent ? LABEL[consent] : 'Todavía no elegiste.'}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { writeConsent('granted'); window.location.reload(); }} className="rounded-full bg-neutral-900 px-4 py-2 text-[13px] font-semibold text-white">Aceptar</button>
        <button type="button" onClick={() => { writeConsent('denied'); window.location.reload(); }} className="rounded-full border border-neutral-300 px-4 py-2 text-[13px] font-semibold text-neutral-700">Rechazar</button>
      </div>
    </div>
  );
}
