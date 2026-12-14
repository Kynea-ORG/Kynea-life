'use client';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import SmartImage from '@/components/SmartImage';
import { Bookmark, Calendar, MapPin, Sparkles } from 'lucide-react';
import type { DanceClass } from '@/lib/types';
import {
  formatLocalizedFriendlyDate,
  formatLocalizedPrice,
  translateClassType,
  translateLevel,
  translateModality,
  translateStyleName,
} from '@/lib/i18n/catalog';
import { findCountryByCode } from '@/lib/countries';
import { classUrl, isClassExpired } from '@/lib/classes/helpers';
import { cardPlaceLabel } from '@/lib/classes/cardInfo';
import { trackSelectItem } from '@/lib/analytics';
import { useSavedClass } from '@/lib/hooks/useSavedClass';

// Tarjetas compactas para mobile (< md). Dos formatos:
//  · carousel: foto 4:3 sin borde y cuatro líneas de texto; para carruseles del Home.
//  · row: miniatura a la izquierda; para listas (/clases, resultados, perfil).
// El tipo de publicación (Taller, Evento, Programa…) va como etiqueta sobre la foto.
// Sin botones ni descripción: tocar la tarjeta abre la clase (el título es un enlace "estirado")
// y el contacto vive en el detalle. No muestra cupos: hoy no se conoce la cantidad real.
// Desde md se usa la tarjeta vertical de ClassCard.
export default function ClassCardMobile({
  cls,
  layout,
  listName,
  matchBadges,
  variant = 'default',
}: {
  cls: DanceClass;
  layout: 'carousel' | 'row';
  listName: string;
  matchBadges?: string[];
  variant?: 'default' | 'card';
}) {
  const t = useTranslations('common');
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const { saved, toggleSave } = useSavedClass({ cls });
  const isExpired = isClassExpired(cls);
  // País de la dirección real de la clase (venues.country_code), no la nacionalidad del profesor.
  const country = findCountryByCode(cls.countryCode);

  const when = (() => {
    if (isExpired) {
      if (cls.endDate) return t('classCard.endedOn', { date: formatLocalizedFriendlyDate(cls.endDate, locale) });
      if (cls.startDate) return t('classCard.startedOn', { date: formatLocalizedFriendlyDate(cls.startDate, locale) });
      return t('classCard.classEnded');
    }
    const slots = cls.timeSlots ?? [];
    const first = slots[0];
    const time = first
      ? `${first.startTime.slice(0, 5)}–${first.endTime.slice(0, 5)}${slots.length > 1 ? ` +${slots.length - 1}` : ''}`
      : '';
    const start = cls.startDate
      ? t('classCard.startsOn', { date: formatLocalizedFriendlyDate(cls.startDate, locale) })
      : '';
    return [start, time].filter(Boolean).join(' · ');
  })();
  const place = cls.modality === 'Online'
    ? translateModality(messages, 'Online')
    : cardPlaceLabel(cls);
  const typeLabel = translateClassType(messages, cls.type);
  const displayStyle = translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale);
  const secondaryStyleLabels = (cls.secondaryStyles ?? []).map(s => translateStyleName(s, locale)).filter(Boolean);
  const visibleSecondaryStyles = secondaryStyleLabels.slice(0, 2);
  const extraSecondaryCount = secondaryStyleLabels.length - visibleSecondaryStyles.length;
  const displayLevel = cls.level ? translateLevel(messages, cls.level) : '';

  const handleOpen = () =>
    trackSelectItem({
      classId: cls.id, className: cls.title, classStyle: cls.style,
      teacherId: cls.teacher.id, listName,
    });

  const image = (
    <SmartImage
      src={cls.coverImage || '/logo.png'}
      alt=""
      fill
      sizes={layout === 'carousel' ? '252px' : '96px'}
      className="object-cover"
      style={{ objectPosition: cls.coverImagePosition || '50% 50%', transform: `scale(${cls.coverImageZoom || 1})` }}
    />
  );

  const flag = country && (
    <span
      className={`absolute rounded-full bg-white/90 backdrop-blur-sm shadow-xs flex items-center justify-center ${
        layout === 'carousel' ? 'top-2 left-2 w-7 h-7 text-[14px]' : 'top-1.5 left-1.5 w-6 h-6 text-[12px]'
      }`}
      title={t('classCard.classInCountry', { country: country.name })}
      aria-label={t('classCard.classInCountry', { country: country.name })}
    >
      {country.flag}
    </span>
  );

  const bookmark = !isExpired && (
    <button
      type="button"
      onClick={toggleSave}
      aria-label={saved ? t('classCard.saved') : t('classCard.saveClass')}
      className={`z-10 absolute w-8 h-8 rounded-full flex items-center justify-center transition-[background-color,color] active:scale-90 ${
        layout === 'carousel'
          ? `top-2 right-2 ${saved ? 'bg-neutral-900 text-white' : 'bg-black/30 text-white backdrop-blur-sm'}`
          : `top-0 right-0 ${saved ? 'text-primary' : 'text-neutral-500'}`
      }`}
    >
      <Bookmark className={`w-4 h-4 ${saved ? 'fill-current animate-pop' : ''}`} />
    </button>
  );

  const price = cls.offerPrice ? (
    <span className="flex items-baseline gap-1.5 shrink-0 whitespace-nowrap">
      <span className="text-[15px] font-extrabold text-primary whitespace-nowrap">{formatLocalizedPrice(cls.priceType, cls.offerPrice, cls.currency, messages)}</span>
      <span className="text-[12px] text-neutral-400 line-through whitespace-nowrap">{formatLocalizedPrice(cls.priceType, cls.price, cls.currency, messages)}</span>
    </span>
  ) : (
    <span className="text-[15px] font-extrabold text-neutral-900 shrink-0 whitespace-nowrap">{formatLocalizedPrice(cls.priceType, cls.price, cls.currency, messages)}</span>
  );

  const titleLink = (
    <Link
      href={classUrl(cls)}
      prefetch={false}
      onClick={handleOpen}
      className="after:absolute after:inset-0 after:content-['']"
    >
      {cls.title}
    </Link>
  );

  const whenLine = when && (
    <div className={`flex items-start gap-1.5 text-[12.5px] ${isExpired ? 'text-neutral-500' : 'text-neutral-800 font-medium'}`}>
      <Calendar className="w-3.5 h-3.5 shrink-0 text-primary mt-0.5" aria-hidden="true" />
      <span className="truncate">{when}</span>
    </div>
  );

  const placeLine = place && (
    <div className="flex items-start gap-1.5 text-[12.5px] text-neutral-600">
      <MapPin className="w-3.5 h-3.5 shrink-0 text-neutral-400 mt-0.5" aria-hidden="true" />
      <span className="truncate">{place}</span>
    </div>
  );

  // "Flamenco · Básico": el estilo es la categoría; el tipo (Taller, Evento…) va sobre la foto.
  const styleLevel = (
    <div className={`flex flex-wrap items-center gap-1 text-[12.5px] text-neutral-500 min-w-0 ${layout === 'row' ? 'pr-8' : ''}`}>
      <span className="font-bold text-primary-dark shrink-0">{displayStyle}</span>
      {visibleSecondaryStyles.map(label => (
        <span
          key={label}
          className="text-[11px] font-medium bg-neutral-100 text-neutral-700 px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0"
        >
          {label}
        </span>
      ))}
      {extraSecondaryCount > 0 && (
        <span
          className="text-[11px] font-semibold bg-neutral-100 text-neutral-600 px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0"
          title={secondaryStyleLabels.slice(2).join(', ')}
        >
          +{extraSecondaryCount}
        </span>
      )}
      {displayLevel && (
        <>
          <span aria-hidden="true">·</span>
          <span className="truncate">{displayLevel}</span>
        </>
      )}
    </div>
  );

  if (layout === 'carousel') {
    return (
      <article className="relative w-full">
        <div className="relative aspect-[1200/630] overflow-hidden rounded-2xl bg-neutral-100">
          {image}
          {isExpired && <div className="absolute inset-0 bg-black/20 pointer-events-none" />}
          {flag}
          {isExpired && <span className="badge-gray text-[11px] absolute top-2 left-11">{t('classCard.finished')}</span>}
          <span className="absolute left-2.5 bottom-2.5 text-[11px] font-bold bg-white/95 text-neutral-900 px-2.5 py-1 rounded-full">
            {typeLabel}
          </span>
          {bookmark}
        </div>
        <div className="pt-3 pb-1 px-0.5 flex flex-col gap-2.5">
          {/* Grupo 1: Categoría y nivel con título */}
          <div className="flex flex-col gap-0.5">
            {styleLevel}
            <h3 className="font-bold text-neutral-900 text-[15px] leading-snug truncate">{titleLink}</h3>
          </div>

          {/* Grupo 2: Ubicación con fecha */}
          {(placeLine || whenLine) && (
            <div className="flex flex-col gap-0.5">
              {placeLine}
              {whenLine}
            </div>
          )}

          {/* Grupo 3: Precio */}
          <div className="flex items-baseline">{price}</div>
        </div>
      </article>
    );
  }

  const isCard = variant === 'card';

  return (
    <article
      className={`relative flex gap-3.5 ${
        isCard
          ? 'p-3.5 bg-white rounded-2xl border border-neutral-200/90 shadow-2xs'
          : 'py-4 border-b border-neutral-100 last:border-b-0'
      }`}
    >
      <div className={`relative shrink-0 ${isCard ? 'w-[100px] h-[100px] rounded-xl' : 'w-[108px] h-[108px] rounded-2xl'} overflow-hidden bg-neutral-100 self-center`}>
        {image}
        {isExpired && <div className="absolute inset-0 bg-black/20 pointer-events-none" />}
        {flag}
      </div>
      <div className="relative min-w-0 flex-1 flex flex-col justify-center gap-2">
        {/* Grupo 1: Categoría, tipo, nivel y título */}
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-1 text-[12px] text-neutral-500 pr-8 min-w-0">
            <span className="font-bold text-primary-dark shrink-0">{displayStyle}</span>
            {visibleSecondaryStyles.map(label => (
              <span
                key={label}
                className="text-[10.5px] font-medium bg-neutral-100 text-neutral-700 px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0"
              >
                {label}
              </span>
            ))}
            {extraSecondaryCount > 0 && (
              <span
                className="text-[10.5px] font-semibold bg-neutral-100 text-neutral-600 px-1.5 py-0.5 rounded-full whitespace-nowrap shrink-0"
                title={secondaryStyleLabels.slice(2).join(', ')}
              >
                +{extraSecondaryCount}
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-neutral-700 shrink-0">{typeLabel}</span>
            {displayLevel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{displayLevel}</span>
              </>
            )}
          </div>
          <h3 className="font-bold text-neutral-900 text-[15px] leading-snug line-clamp-2 pr-8">{titleLink}</h3>
          {isExpired && <span className="badge-gray text-[11px] self-start mt-0.5">{t('classCard.finished')}</span>}
        </div>

        {/* Grupo 2: Ubicación con fecha */}
        {(placeLine || whenLine) && (
          <div className="flex flex-col gap-0.5">
            {placeLine}
            {whenLine}
          </div>
        )}

        {/* Grupo 3: Precio y badges */}
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline">{price}</div>
          {matchBadges && matchBadges.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {matchBadges.slice(0, 2).map(b => (
                <span key={b} className="inline-flex items-center gap-1 text-[11px] font-semibold bg-primary-bg text-primary px-2 py-0.5 rounded-full border border-primary/20">
                  <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                  {b}
                </span>
              ))}
            </div>
          )}
        </div>

        {bookmark}
      </div>
    </article>
  );
}
