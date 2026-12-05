'use client';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ArrowRight } from 'lucide-react';
import FeatureCard, { FEATURE_CARD_CTA, FEATURE_CARD_TEXT, FEATURE_CARD_TITLE } from './FeatureCard';

export const WOMEN_TEACHERS_HREF = '/clases?profesoras=1';

// Fondo: foto de profesoras sobre fondo morado. Mobile carga la versión liviana (760 px); desde md la
// de 1200 px. En mobile la tarjeta es casi cuadrada: la foto se agranda un poco y se ancla abajo
// para subir los rostros por encima del texto; desde md basta con cubrir y subir el encuadre.
// bg-primary es el color de respaldo mientras carga o si falla.
const BG_CLASS = [
  'bg-primary',
  "bg-[url('/profesoras-destacadas-mobile.webp')] bg-[length:auto_118%] bg-[position:50%_100%]",
  "md:bg-[url('/profesoras-destacadas.webp')] md:bg-cover md:bg-[position:50%_25%]",
].join(' ');

// Tarjeta que lleva a las clases dictadas por profesoras (etiquetadas por el equipo de Kynea, migración 63).
// El título es un enlace "estirado": toda la tarjeta es clicable.
export default function WomenTeachersBanner({ classCount }: { classCount: number }) {
  const t = useTranslations('home');

  return (
    <FeatureCard bgClassName={BG_CLASS}>
      <h2 className={FEATURE_CARD_TITLE}>
        <Link href={WOMEN_TEACHERS_HREF} prefetch={false} className="after:absolute after:inset-0 after:content-['']">
          {t('featureCards.womenTitle')}
        </Link>
      </h2>
      {/* Se omite en mobile para que el texto no tape los rostros de la foto (igual que el resumen del blog). */}
      <div className="hidden sm:block">
        <p className={FEATURE_CARD_TEXT}>{t('featureCards.womenSubtitle')}</p>
      </div>
      <div className="mt-1 flex items-center gap-3">
        <Link href={WOMEN_TEACHERS_HREF} prefetch={false} className={FEATURE_CARD_CTA}>
          {t('featureCards.womenCta')} <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
        {classCount > 0 && (
          <span className="text-[13px] font-semibold text-white/90">
            {t('featureCards.classCount', { count: classCount })}
          </span>
        )}
      </div>
    </FeatureCard>
  );
}
