import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { isAppLocale } from '@/lib/i18n/paths';

export function normalizeAiLocale(locale?: string | null): AppLocale {
  return isAppLocale(locale) ? locale : DEFAULT_LOCALE;
}

export function getAiLanguageName(locale: AppLocale): string {
  switch (locale) {
    case 'en':
      return 'English';
    case 'pt':
      return 'Portuguese (pt-BR)';
    default:
      return 'Spanish';
  }
}

export function getOutOfDomainSummary(locale: AppLocale = DEFAULT_LOCALE): string {
  switch (locale) {
    case 'en':
      return 'We could not find dance classes for this search. Kynea is a platform dedicated to dance. We invite you to explore our available styles.';
    case 'pt':
      return 'Não encontramos aulas de dança para esta busca. A Kynea é uma plataforma dedicada à dança. Convidamos você a explorar nossos estilos disponíveis.';
    default:
      return 'No encontramos clases de baile para esta búsqueda. Kynea es una plataforma dedicada a la danza y el baile. Te invitamos a explorar nuestros estilos disponibles.';
  }
}

export function getFallbackResultsSummary(locale: AppLocale, query: string): string {
  switch (locale) {
    case 'en':
      return `Results for "${query}"`;
    case 'pt':
      return `Resultados para "${query}"`;
    default:
      return `Resultados para "${query}"`;
  }
}

export function getRelaxedPriceDaysSummary(locale: AppLocale, style?: string | null): string {
  switch (locale) {
    case 'en':
      return `We couldn't find exact classes matching all schedule or price filters, so here are these ${style || 'dance'} options:`;
    case 'pt':
      return `Não encontramos aulas exatas com todos os filtros de horário ou preço, mas encontramos estas opções de ${style || 'dança'}:`;
    default:
      return `No encontramos clases exactas con todos los filtros de horario o precio, pero encontramos estas opciones de ${style || 'baile'}:`;
  }
}

export function getRelaxedDistrictSummary(
  locale: AppLocale,
  style: string | null | undefined,
  district: string,
): string {
  switch (locale) {
    case 'en':
      return `We couldn't find ${style || 'that style'} classes in ${district}, so here are nearby options:`;
    case 'pt':
      return `Não encontramos aulas de ${style || 'esse estilo'} em ${district}, mas sugerimos estas opções próximas:`;
    default:
      return `No encontramos clases de ${style || 'ese estilo'} en ${district}, pero te sugerimos estas opciones cercanas:`;
  }
}

export function getNoBadgeMatchSummary(
  locale: AppLocale,
  style: string | null | undefined,
  filterDetails: string,
): string {
  switch (locale) {
    case 'en':
      return `We couldn't find ${style || 'dance'} classes matching your preferences${filterDetails}. Try searching with fewer restrictions or broader filters.`;
    case 'pt':
      return `Não encontramos aulas de ${style || 'dança'} que correspondam às suas preferências${filterDetails}. Tente buscar com menos restrições ou ampliando os filtros.`;
    default:
      return `No encontramos clases de ${style || 'baile'} que coincidan con tus preferencias${filterDetails}. Prueba buscando con menos restricciones o ampliando los filtros.`;
  }
}

export function getNoResultsSummary(
  locale: AppLocale,
  params: {
    style?: string | null;
    city?: string | null;
    district?: string | null;
    filterDetails: string;
  },
): string {
  const { style, city, district, filterDetails } = params;
  const prep = locale === 'en' ? 'in' : locale === 'pt' ? 'em' : 'en';
  const locationText = city ? ` ${prep} ${city}` : district ? ` ${prep} ${district}` : '';

  if (city) {
    switch (locale) {
      case 'en':
        return `We couldn't find ${style || 'dance'} classes${locationText} right now. You can search in other locations or remove the city filter.`;
      case 'pt':
        return `Não encontramos aulas de ${style || 'dança'}${locationText} no momento. Você pode buscar em outras localidades ou remover o filtro de cidade.`;
      default:
        return `No encontramos clases de ${style || 'baile'}${locationText} por el momento. Puedes buscar en otras ubicaciones o retirar el filtro de ciudad.`;
    }
  }

  switch (locale) {
    case 'en':
      return `We couldn't find ${style || 'dance'} classes matching your criteria${filterDetails}. We suggest broadening your search.`;
    case 'pt':
      return `Não encontramos aulas de ${style || 'dança'} que correspondam aos seus critérios${filterDetails}. Sugerimos ampliar sua busca.`;
    default:
      return `No encontramos clases de ${style || 'baile'} que coincidan con tus criterios${filterDetails}. Te sugerimos ampliar tu búsqueda.`;
  }
}
