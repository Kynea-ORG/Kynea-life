import type { AppLocale } from '@/i18n/routing';
import type { DanceClass, DbDanceStyle, StyleTranslations, Teacher } from '@/lib/types';
import { pickNamespaces } from '@/i18n/request';

const HOME_BASE_NAMESPACES = ['common', 'header', 'home'] as const;
const HOME_BOOKING_SUBKEYS = ['registerGate', 'contactModal'] as const;

function pickLocaleTranslation(
  translations: StyleTranslations | null | undefined,
  locale: AppLocale,
): StyleTranslations | undefined {
  const value = translations?.[locale]?.trim();
  return value ? { [locale]: value } : undefined;
}

/**
 * Serializa únicamente los namespaces y sub-claves i18n consumidos por el Home.
 * Evita enviar `booking.json` completo (~12 KB crudos / ~4 KB gzip) cuando en `/`
 * solo `ContactModal` lee `booking.registerGate` y `booking.contactModal`.
 */
export function pickHomeClientMessages(
  allMessages: Record<string, unknown>,
): Record<string, unknown> {
  const picked: Record<string, unknown> = {
    ...pickNamespaces(allMessages, HOME_BASE_NAMESPACES),
  };
  const rawBooking = allMessages.booking;
  if (rawBooking && typeof rawBooking === 'object' && !Array.isArray(rawBooking)) {
    const bookingObj = rawBooking as Record<string, unknown>;
    const bookingSubset: Record<string, unknown> = {};
    for (const key of HOME_BOOKING_SUBKEYS) {
      if (key in bookingObj) {
        bookingSubset[key] = bookingObj[key];
      }
    }
    if (Object.keys(bookingSubset).length > 0) {
      picked.booking = bookingSubset;
    }
  }
  return picked;
}

/**
 * Proyecta un `DanceClass` al subconjunto mínimo que consumen `ClassCard` (compact),
 * `ClassCardMobile` (carousel), `ContactModal` y `useSavedClass` en el Home.
 * Elimina textos largos (`fullDescription`, `shortDescription`, `teacher.bio`,
 * `requirements`, `whatYouLearn`) y campos de detalle/admin no usados en `/`.
 */
export function slimHomeClass(cls: DanceClass, locale: AppLocale): DanceClass {
  const styleTranslations = pickLocaleTranslation(cls.styleTranslations, locale);
  const secondaryStyles = cls.secondaryStyles?.length
    ? cls.secondaryStyles.map(s => {
        const tr = pickLocaleTranslation(s.translations, locale);
        return tr ? { name: s.name, slug: s.slug, translations: tr } : { name: s.name, slug: s.slug };
      })
    : undefined;

  const slimTeacher: Record<string, unknown> = {
    id: cls.teacher.id,
    name: cls.teacher.name,
  };
  if (cls.teacher.photo) slimTeacher.photo = cls.teacher.photo;
  if (cls.teacher.whatsapp) slimTeacher.whatsapp = cls.teacher.whatsapp;
  if (cls.teacher.instagram) slimTeacher.instagram = cls.teacher.instagram;
  if (cls.teacher.showSpots) slimTeacher.showSpots = cls.teacher.showSpots;

  const slim: Record<string, unknown> = {
    id: cls.id,
    type: cls.type,
    title: cls.title,
    slug: cls.slug,
    style: cls.style,
    styleSlug: cls.styleSlug,
    level: cls.level,
    startDate: cls.startDate,
    timeSlots: cls.timeSlots,
    priceType: cls.priceType,
    price: cls.price,
    currency: cls.currency,
    modality: cls.modality,
    city: cls.city,
    district: cls.district,
    coverImage: cls.coverImage,
    teacher: slimTeacher,
  };

  if (styleTranslations) slim.styleTranslations = styleTranslations;
  if (secondaryStyles) slim.secondaryStyles = secondaryStyles;
  if (cls.endDate) slim.endDate = cls.endDate;
  if (cls.offerPrice) slim.offerPrice = cls.offerPrice;
  if (cls.availableSpots !== undefined) slim.availableSpots = cls.availableSpots;
  if (cls.countryCode) slim.countryCode = cls.countryCode;
  if (cls.venueName) slim.venueName = cls.venueName;
  if (cls.coverImagePosition && cls.coverImagePosition !== '50% 50%') {
    slim.coverImagePosition = cls.coverImagePosition;
  }
  if (cls.coverImageZoom && cls.coverImageZoom !== 1) {
    slim.coverImageZoom = cls.coverImageZoom;
  }
  if (cls.contactMode && cls.contactMode !== 'whatsapp') {
    slim.contactMode = cls.contactMode;
  }
  if (cls.externalOrganizer?.infoUrl) {
    slim.externalOrganizer = { infoUrl: cls.externalOrganizer.infoUrl };
  }

  return slim as unknown as DanceClass;
}

/**
 * Proyecta un `Teacher` / academia al subconjunto mínimo renderizado en los
 * carruseles de Profesores y Academias del Home (sin `bio`, redes ni campos corporativos).
 */
export function slimHomeProfile(
  profile: Teacher,
  locale: AppLocale,
  role: 'profesor' | 'academia',
): Teacher {
  const visibleStyleCount = role === 'academia' ? 3 : 2;
  const styles = role === 'academia' ? profile.styles : profile.styles.slice(0, visibleStyleCount);

  let styleTranslations: Record<string, StyleTranslations> | undefined;
  if (profile.styleTranslations) {
    for (const styleName of styles.slice(0, visibleStyleCount)) {
      const tr = pickLocaleTranslation(profile.styleTranslations[styleName], locale);
      if (tr) {
        if (!styleTranslations) styleTranslations = {};
        styleTranslations[styleName] = tr;
      }
    }
  }

  const slim: Record<string, unknown> = {
    id: profile.id,
    slug: profile.slug,
    name: profile.name,
    styles,
  };

  if (profile.photo) slim.photo = profile.photo;
  if (profile.photoPosition && profile.photoPosition !== '50% 50%') {
    slim.photoPosition = profile.photoPosition;
  }
  if (profile.photoZoom && profile.photoZoom !== 1) {
    slim.photoZoom = profile.photoZoom;
  }
  if (profile.nationality) slim.nationality = profile.nationality;
  if (styleTranslations) slim.styleTranslations = styleTranslations;

  if (role === 'profesor') {
    if (profile.experience > 0) slim.experience = profile.experience;
  } else {
    if (profile.rating) slim.rating = profile.rating;
    if (profile.totalClasses) slim.totalClasses = profile.totalClasses;
  }

  return slim as unknown as Teacher;
}

/**
 * Proyecta un `DbDanceStyle` al mínimo necesario en Home (omite `emoji`, traducciones
 * de otros idiomas e `image_url` cuando solo se usa en sugerencias de texto).
 */
export function slimHomeDanceStyle(
  style: DbDanceStyle,
  locale: AppLocale,
  opts: { includeImage?: boolean; includeFeatured?: boolean } = {},
): DbDanceStyle {
  const tr = pickLocaleTranslation(style.translations, locale);
  const slim: Record<string, unknown> = {
    id: style.id,
    name: style.name,
    slug: style.slug,
  };
  if (tr) slim.translations = tr;
  if (opts.includeFeatured && style.is_featured) slim.is_featured = true;
  if (opts.includeImage && style.image_url) slim.image_url = style.image_url;
  return slim as unknown as DbDanceStyle;
}
