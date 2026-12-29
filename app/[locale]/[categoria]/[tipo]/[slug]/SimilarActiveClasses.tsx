'use client';
import { useLocale, useMessages, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import SmartImage from '@/components/SmartImage';
import { MapPin } from 'lucide-react';
import type { DanceClass } from '@/lib/types';
import { classUrl } from '@/lib/classes/helpers';
import {
  formatLocalizedFriendlyDate,
  formatLocalizedPrice,
  translateStyleName,
} from '@/lib/i18n/catalog';

/** Cards compactas de clases activas similares para fichas de clases finalizadas. */
export default function SimilarActiveClasses({
  classes,
  className = '',
}: {
  classes: DanceClass[];
  className?: string;
}) {
  const locale = useLocale();
  const messages = useMessages();
  const t = useTranslations('classDetail');

  if (!classes.length) return null;

  return (
    <section data-testid="similar-classes" className={`min-w-0 ${className}`}>
      <h2 className="font-extrabold text-neutral-900 text-[18px] mb-1">{t('similar.title')}</h2>
      <p className="text-[13px] text-neutral-600 mb-3">{t('similar.subtitle')}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {classes.map(item => {
          const styleLabel = translateStyleName(
            { name: item.style, translations: item.styleTranslations },
            locale,
          );
          const location = [item.district, item.city].filter(Boolean).join(', ');
          const displayPrice = formatLocalizedPrice(
            item.priceType,
            item.priceType === 'Gratis' ? 0 : (item.offerPrice ?? item.price),
            item.currency,
            messages,
          );
          return (
            <Link
              key={item.id}
              href={classUrl(item)}
              className="group flex items-center gap-3 p-3 rounded-2xl border border-neutral-200 hover:border-neutral-300 hover:bg-neutral-50 transition-colors min-w-0"
            >
              <div className="relative w-20 h-20 rounded-xl overflow-hidden shrink-0 bg-neutral-100">
                {item.coverImage && (
                  <SmartImage
                    src={item.coverImage}
                    alt={item.title}
                    fill
                    sizes="80px"
                    className="object-cover"
                    style={{
                      objectPosition: item.coverImagePosition || '50% 50%',
                      transform: `scale(${item.coverImageZoom || 1})`,
                    }}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-primary-dark truncate">{styleLabel}</p>
                <p className="font-bold text-[14px] text-neutral-900 leading-snug truncate group-hover:text-primary transition-colors">
                  {item.title}
                </p>
                {location && (
                  <p className="text-[12px] text-neutral-500 flex items-center gap-1 min-w-0 mt-0.5">
                    <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{location}</span>
                  </p>
                )}
                <p className="text-[12px] text-neutral-600 mt-0.5 truncate">
                  {displayPrice}
                  {item.startDate ? ` · ${formatLocalizedFriendlyDate(item.startDate, locale)}` : ''}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
