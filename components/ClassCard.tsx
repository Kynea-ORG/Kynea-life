'use client';
import { useState } from 'react';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import SmartImage from '@/components/SmartImage';
import { MapPin, Clock, Calendar, MessageCircle, Bookmark, Users, Check, Sparkles, ExternalLink } from 'lucide-react';
import { DanceClass } from '@/lib/types';
import { buildWhatsAppMessage, buildExpiredWhatsAppMessage, buildInstagramUrl } from '@/lib/utils';
import {
  formatLocalizedFriendlyDate,
  formatLocalizedPrice,
  formatLocalizedTimeSlots,
  translateClassType,
  translateLevel,
  translateStyleName,
} from '@/lib/i18n/catalog';
import { findCountryByCode } from '@/lib/countries';
import { classUrl, isClassExpired } from '@/lib/classes/helpers';
import dynamic from 'next/dynamic';
import { useAuth } from '@/components/AuthProvider';
import { useSavedClass } from '@/lib/hooks/useSavedClass';
import { trackGenerateLead, trackSelectItem } from '@/lib/analytics';
import ClassCardMobile from '@/components/ClassCardMobile';

const ContactModal = dynamic(() => import('./ContactModal'), { ssr: false });

interface ClassCardProps {
  cls: DanceClass;
  compact?: boolean;
  // Identifies which listing this card was rendered in (Home recomendadas,
  // Home fila de estilo destacado, /clases grid, perfil de profesor) — see
  // trackSelectItem in lib/analytics.ts and each call site below.
  listName: string;
  matchBadges?: string[];
  /** Si se indica, en mobile (< md) se usa la tarjeta compacta de ClassCardMobile: 'carousel' para
   *  carruseles, 'row' para listas. Desde md siempre se usa esta tarjeta vertical. */
  mobileLayout?: 'carousel' | 'row';
  /** 'card' envuelve la fila móvil en una tarjeta blanca independiente con borde y sombra (ideal para fondos oscuros como perfil de profesor). */
  mobileVariant?: 'default' | 'card';
}

export default function ClassCard({
  cls,
  compact = false,
  listName,
  matchBadges,
  mobileLayout,
  mobileVariant,
}: ClassCardProps) {
  const t = useTranslations('common');
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const isExpired = isClassExpired(cls);
  const [showContact, setShowContact] = useState(false);
  const { saved, toggleSave } = useSavedClass({ cls });
  const { isLoggedIn } = useAuth();
  const [justContacted, setJustContacted] = useState(false);

  const spotsLeft = cls.availableSpots;
  const isFullyBooked = spotsLeft === 0;
  const isAlmostFull = spotsLeft !== undefined && spotsLeft <= 3 && spotsLeft > 0;
  const displayStyle = translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale);
  const secondaryStyleLabels = (cls.secondaryStyles ?? []).map(s => translateStyleName(s, locale)).filter(Boolean);
  const visibleSecondaryStyles = secondaryStyleLabels.slice(0, 2);
  const extraSecondaryCount = secondaryStyleLabels.length - visibleSecondaryStyles.length;
  const displayLevel = translateLevel(messages, cls.level);
  const displayType = translateClassType(messages, cls.type);

  // Inferido de la dirección real de la clase (venues.country_code), no de la
  // nacionalidad del profesor/academia — un profesor extranjero puede dictar
  // en Perú y esa clase no debe marcarse como "de otro país".
  const classCountry = findCountryByCode(cls.countryCode);

  function handleSelectItem() {
    trackSelectItem({
      classId: cls.id, className: cls.title, classStyle: cls.style,
      teacherId: cls.teacher.id, listName,
    });
  }

  function handleContact() {
    if (!isExpired && isFullyBooked) return;
    if (!isLoggedIn) {
      setShowContact(true);
      return;
    }
    const mode = cls.contactMode ?? 'whatsapp';
    if ((mode === 'whatsapp' || mode === 'both') && cls.teacher.whatsapp) {
      const styleLabel = translateStyleName({ name: cls.style, translations: cls.styleTranslations }, locale);
      const url = isExpired
        ? buildExpiredWhatsAppMessage(cls.teacher.name, styleLabel, cls.teacher.whatsapp, locale)
        : buildWhatsAppMessage(styleLabel, cls.startDate, cls.teacher.whatsapp, locale);
      window.open(url, '_blank');
      trackGenerateLead({
        channel: 'whatsapp', classId: cls.id, className: cls.title, classStyle: cls.style,
        teacherId: cls.teacher.id, teacherName: cls.teacher.name,
      });
      setJustContacted(true);
      setTimeout(() => setJustContacted(false), 1200);
      return;
    }
    if ((mode === 'instagram' || mode === 'both') && cls.teacher.instagram) {
      const url = buildInstagramUrl(cls.teacher.instagram);
      if (url) window.open(url, '_blank');
      trackGenerateLead({
        channel: 'instagram', classId: cls.id, className: cls.title, classStyle: cls.style,
        teacherId: cls.teacher.id, teacherName: cls.teacher.name,
      });
      setJustContacted(true);
      setTimeout(() => setJustContacted(false), 1200);
      return;
    }
    // Logged in but teacher has no matching contact channel configured
    setShowContact(true);
  }

  return (
    <>
      {mobileLayout && (
        <div className="md:hidden">
          <ClassCardMobile cls={cls} layout={mobileLayout} listName={listName} matchBadges={matchBadges} variant={mobileVariant} />
        </div>
      )}
      <div className={`bg-white border border-neutral-200 rounded-lg overflow-hidden hover:shadow-lg hover:border-neutral-300 transition-[box-shadow,border-color,transform] duration-200 ${mobileLayout ? 'hidden md:flex' : 'flex'} flex-col group hover:-translate-y-0.5`}>
        {/* Image */}
        {/* Hover zoom lives on this wrapper (not the <Image>) because the
            image already carries an inline transform for the saved crop
            zoom — an inline style would silently override any transform
            utility class placed on the same element. */}
        <div className={`relative overflow-hidden group-hover:scale-105 transition-transform duration-300 ${compact ? 'h-36' : 'h-48'} bg-neutral-100`}>
          <Link href={classUrl(cls)} prefetch={false} aria-label={cls.title} className="absolute inset-0" onClick={handleSelectItem}>
            <SmartImage
              src={cls.coverImage || '/logo.png'}
              alt={cls.title}
              fill
              sizes="(max-width: 640px) 288px, (max-width: 1024px) 320px, 400px"
              className="object-cover"
              style={{ objectPosition: cls.coverImagePosition || '50% 50%', transform: `scale(${cls.coverImageZoom || 1})` }}
            />
            {isExpired && (
              <div className="absolute inset-0 bg-black/20 pointer-events-none" />
            )}
          </Link>
          <div className="absolute top-3 left-3 flex gap-2 pointer-events-none">
            {classCountry && (
              <span
                className="w-7 h-7 rounded-full bg-white/90 backdrop-blur-sm shadow flex items-center justify-center text-[14px]"
                title={t('classCard.classInCountry', { country: classCountry.name })}
                aria-label={t('classCard.classInCountry', { country: classCountry.name })}
              >
                {classCountry.flag}
              </span>
            )}
            {isExpired && (
              <span className="badge-gray text-[11px] shadow-xs">
                {t('classCard.finished')}
              </span>
            )}
            {!isExpired && isFullyBooked && (
              <span className="badge-gray text-[11px]">{t('classCard.noSpots')}</span>
            )}
            {!isExpired && isAlmostFull && (
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-yellow text-neutral-900 whitespace-nowrap">{t('classCard.lastSpots')}</span>
            )}
          </div>
          <div className="absolute top-3 right-3 pointer-events-none">
            <span className="badge-black text-[11px]">{displayType}</span>
          </div>
          {!isExpired && (
            <button
              type="button"
              onClick={toggleSave}
              className={`absolute bottom-3 right-3 p-2 rounded-full shadow transition-[background-color,color] active:scale-90 ${
                saved ? 'bg-neutral-900 text-white' : 'bg-white/90 text-neutral-600 hover:text-neutral-900 backdrop-blur-sm'
              }`}
              title={saved ? t('classCard.saved') : t('classCard.saveClass')}
              aria-label={saved ? t('classCard.saved') : t('classCard.saveClass')}
            >
              <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-white animate-pop' : ''}`} />
            </button>
          )}
        </div>

        {/* Content */}
        <div className="p-5 flex flex-col flex-1 gap-3">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              <span
                className="text-[11px] font-semibold bg-pink-50 text-pink-600 border border-pink-100 px-2.5 py-1 rounded-full whitespace-nowrap shrink-0 max-w-[130px] sm:max-w-[160px] truncate"
                title={displayStyle}
              >
                {displayStyle}
              </span>
              {visibleSecondaryStyles.map(label => (
                <span
                  key={label}
                  className="text-[11px] font-medium bg-neutral-100 text-neutral-700 border border-neutral-200 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 max-w-[110px] truncate"
                  title={label}
                >
                  {label}
                </span>
              ))}
              {extraSecondaryCount > 0 && (
                <span
                  className="text-[11px] font-semibold bg-neutral-100 text-neutral-600 border border-neutral-200 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0"
                  title={secondaryStyleLabels.slice(2).join(', ')}
                >
                  +{extraSecondaryCount}
                </span>
              )}
            </div>
            {cls.offerPrice ? (
              <span className="flex items-baseline gap-1.5 shrink-0 whitespace-nowrap ml-auto">
                <span className="text-[12px] text-neutral-500 line-through font-medium whitespace-nowrap">
                  {formatLocalizedPrice(cls.priceType, cls.price, cls.currency, messages)}
                </span>
                <span className="text-[15px] font-bold text-primary whitespace-nowrap">
                  {formatLocalizedPrice(cls.priceType, cls.offerPrice, cls.currency, messages)}
                </span>
              </span>
            ) : (
              <span className="text-[15px] font-bold text-neutral-900 shrink-0 whitespace-nowrap ml-auto">
                {formatLocalizedPrice(cls.priceType, cls.price, cls.currency, messages)}
              </span>
            )}
          </div>

          <div>
            <h3 className="font-bold text-neutral-900 text-[15px] leading-snug">{cls.title}</h3>
            <p className="text-[13px] text-neutral-600 mt-0.5">
              {cls.teacher.name} · <span className="text-neutral-500 font-medium">{displayLevel}</span>
            </p>
            {matchBadges && matchBadges.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {matchBadges.map(b => (
                  <span
                    key={b}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold bg-primary-bg text-primary px-2.5 py-0.5 rounded-full border border-primary/20"
                  >
                    <Sparkles className="w-2.5 h-2.5 text-primary shrink-0" />
                    {b}
                  </span>
                ))}
              </div>
            )}
          </div>


          {!compact && (
            <p className="text-[13px] text-neutral-600 line-clamp-2 leading-relaxed">{cls.shortDescription}</p>
          )}

          <div className="flex flex-col gap-1.5">
            {isExpired ? (
              <span className="flex items-start gap-1.5 text-[13px] text-neutral-500 font-medium">
                <Calendar className="w-3.5 h-3.5 shrink-0 text-neutral-400 mt-0.5" />
                <span>
                  {cls.endDate
                    ? t('classCard.endedOn', { date: formatLocalizedFriendlyDate(cls.endDate, locale) })
                    : cls.startDate
                      ? t('classCard.startedOn', { date: formatLocalizedFriendlyDate(cls.startDate, locale) })
                      : t('classCard.classEnded')}
                </span>
              </span>
            ) : (
              cls.startDate && (
                <span className="flex items-start gap-1.5 text-[13px] font-semibold text-neutral-900">
                  <Calendar className="w-3.5 h-3.5 shrink-0 text-primary mt-0.5" />
                  <span>{t('classCard.startsOn', { date: formatLocalizedFriendlyDate(cls.startDate, locale) })}</span>
                </span>
              )
            )}
            <span className="flex items-start gap-1.5 text-[13px] text-neutral-600">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-neutral-400 mt-0.5" />
              <span>
                {cls.venueName ? `${cls.venueName} · ` : ''}{cls.district}, {cls.city}
              </span>
            </span>
            <span className="flex items-start gap-1.5 text-[13px] text-neutral-600">
              <Clock className="w-3.5 h-3.5 shrink-0 text-neutral-400 mt-0.5" />
              <span>{formatLocalizedTimeSlots(cls.timeSlots, messages).split(' | ')[0]}</span>
            </span>
            {!compact && !isExpired && cls.teacher.showSpots && spotsLeft !== undefined && spotsLeft > 0 && (
              <span className="flex items-start gap-1.5 text-[13px] text-neutral-600">
                <Users className="w-3.5 h-3.5 shrink-0 text-neutral-400 mt-0.5" />
                <span>{t('classCard.spotsAvailable', { count: spotsLeft })}</span>
              </span>
            )}
          </div>

          {/* Actions */}
          <div className="flex gap-2 mt-auto pt-1">
            <Link
              href={classUrl(cls)}
              prefetch={false}
              onClick={handleSelectItem}
              className="flex-1 text-center text-[13px] font-semibold py-2.5 rounded-btn border border-neutral-900 text-neutral-900 hover:bg-neutral-100 active:bg-neutral-200 transition-[background-color] active:scale-[0.97]"
            >
              {t('classCard.viewClass')}
            </Link>
            {cls.externalOrganizer?.infoUrl ? (
              <a
                href={cls.externalOrganizer.infoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 text-[13px] font-semibold py-2.5 rounded-btn transition-[background-color,border-color] flex items-center justify-center gap-1.5 border bg-primary border-neutral-900 hover:bg-primary-dark active:bg-neutral-900 text-white active:scale-[0.97]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {t('classCard.moreInfo')}
              </a>
            ) : (
              <button
                onClick={handleContact}
                disabled={!isExpired && isFullyBooked}
                className={`flex-1 text-[13px] font-semibold py-2.5 rounded-btn transition-[background-color,border-color] flex items-center justify-center gap-1.5 border ${
                  !isExpired && isFullyBooked
                    ? 'bg-neutral-100 border-neutral-100 text-neutral-400 cursor-not-allowed'
                    : 'bg-primary border-neutral-900 hover:bg-primary-dark active:bg-neutral-900 text-white active:scale-[0.97]'
                }`}
              >
                {justContacted ? <Check className="w-3.5 h-3.5 animate-fade-in" /> : <MessageCircle className="w-3.5 h-3.5" />}
                {!isExpired && isFullyBooked ? t('classCard.noSpots') : justContacted ? t('classCard.opening') : t('classCard.contact')}
              </button>
            )}
          </div>
        </div>
      </div>

      {showContact && (
        <ContactModal
          cls={cls}
          onClose={() => setShowContact(false)}
          isLoggedIn={isLoggedIn}
          contactType={cls.contactMode === 'instagram' ? 'instagram' : 'whatsapp'}
        />
      )}
    </>
  );
}
