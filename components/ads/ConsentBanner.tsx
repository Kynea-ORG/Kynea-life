'use client';
import { Link } from '@/i18n/navigation';
import { adsConfig } from '@/lib/ads/config';
import { writeConsent } from '@/lib/consent';
import { useAdConsent } from '@/lib/useAdConsent';

/** Aviso de cookies publicitarias. Solo aparece si hay anuncios configurados y aún no eligió. */
export default function ConsentBanner() {
  const consent = useAdConsent();
  if (!adsConfig.enabled || consent !== null) return null;
  return (
    <section
      aria-label="Cookies publicitarias"
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-[640px] rounded-2xl border border-neutral-200 bg-white p-4 shadow-[0_12px_40px_rgba(17,17,17,0.18)] sm:p-5"
    >
      <p className="text-[13.5px] leading-relaxed text-neutral-700">
        Kynea muestra publicidad de Google, que usa cookies para elegir los anuncios. Puedes aceptarlas o rechazarlas;
        la plataforma funciona igual. Más información en nuestra{' '}
        <Link href="/cookies" className="font-semibold text-primary underline">Política de Cookies</Link>.
      </p>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => writeConsent('denied')} className="rounded-full border border-neutral-300 px-4 py-2 text-[13px] font-semibold text-neutral-700 hover:border-neutral-400">
          Rechazar
        </button>
        <button type="button" onClick={() => writeConsent('granted')} className="rounded-full bg-neutral-900 px-4 py-2 text-[13px] font-semibold text-white hover:bg-neutral-800">
          Aceptar
        </button>
      </div>
    </section>
  );
}
