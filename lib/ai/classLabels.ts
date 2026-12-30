import type { ClassType } from '@/lib/types';
import type { AppLocale } from '@/i18n/routing';

export const requirementsLabel = { es: 'Sin requisitos', en: 'No requirements', pt: 'Sem requisitos' };

export function typeLabel(type: ClassType, locale: AppLocale) {
  if (type === 'clase-suelta') return { es: 'Clase suelta', en: 'Drop-in', pt: 'Aula avulsa' }[locale];
  if (type === 'taller' && locale !== 'es') return 'Workshop';
  if (type === 'programa' && locale === 'en') return 'Program';
  if (type === 'evento' && locale === 'en') return 'Event';
  return type[0].toUpperCase() + type.slice(1);
}

// En inglés y portugués "Workshop" traduce tanto `workshop` como `taller`.
export function matchesTypeTag(tagText: string, targetType: ClassType, detectedType?: ClassType): boolean {
  if (!detectedType) return false;
  if (detectedType === targetType) return true;
  return targetType === 'taller' && detectedType === 'workshop' && /\bworkshops?\b/i.test(tagText);
}
