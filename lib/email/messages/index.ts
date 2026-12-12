import { DEFAULT_LOCALE, type AppLocale } from '@/i18n/routing';
import { en } from './en';
import { es } from './es';
import { pt } from './pt';

// Diccionarios de las plantillas de correo. `es` es el idioma de referencia y el fallback
// cuando el payload no trae `locale` (filas antiguas de email_outbox).
type Widen<T> = T extends (...args: infer A) => infer R
  ? (...args: A) => Widen<R>
  : T extends string
    ? string
    : T extends object
      ? { [K in keyof T]: Widen<T[K]> }
      : T;

export type EmailMessages = Widen<typeof es>;

export const EMAIL_MESSAGES: Record<AppLocale, EmailMessages> = { es, en, pt };

/** Normaliza cualquier valor a un locale soportado; desconocido o ausente cae en español. */
export function resolveEmailLocale(value: unknown): AppLocale {
  return value === 'es' || value === 'en' || value === 'pt' ? value : DEFAULT_LOCALE;
}

export function getEmailMessages(locale: unknown): EmailMessages {
  return EMAIL_MESSAGES[resolveEmailLocale(locale)];
}
