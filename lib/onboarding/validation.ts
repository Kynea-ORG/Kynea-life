import { tServerError } from '@/lib/i18n/actionErrors';
import { validateBookingWhatsApp } from '@/lib/bookings/contact';
import { parsePhonePrefix } from '@/lib/countries';

// ─── Types ────────────────────────────────────────────────────────────────────

export type FieldError = { field: string; message: string };
export type ValidationResult = { ok: boolean; errors: FieldError[] };

export interface OnboardingForm {
  publicName: string;
  nationality: string;
  instagram: string;
  styles: string[];
  // Other onboarding form fields (bio, representante, tiktok, etc.) are
  // tolerated but unused by this validator.
  [key: string]: unknown;
}

// ─── WhatsApp validator (shared by all 3 roles) ───────────────────────────────

export function validateOnboardingWhatsApp(
  waNumber: string | null | undefined,
  locale?: string,
): ValidationResult {
  const trimmed = (waNumber ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      errors: [{
        field: 'whatsapp',
        message: tServerError('onboarding.whatsappRequired', undefined, locale),
      }],
    };
  }
  const check = validateBookingWhatsApp(trimmed);
  if (!check.valid) {
    return {
      ok: false,
      errors: [{
        field: 'whatsapp',
        message: tServerError('onboarding.whatsappInvalid', undefined, locale),
      }],
    };
  }
  return { ok: true, errors: [] };
}

/**
 * Server-side WhatsApp validator for full profile payloads (accepts either
 * `+<dialCode><localDigits>` or `<localDigits>`). Rejects empty strings, URLs,
 * letters, spaces, and numbers whose local part is outside 7–15 digits.
 */
export function validateProfileWhatsApp(
  rawWhatsapp: string | null | undefined,
  locale?: string,
): ValidationResult {
  const trimmed = (rawWhatsapp ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      errors: [{
        field: 'whatsapp',
        message: tServerError('onboarding.whatsappRequired', undefined, locale),
      }],
    };
  }
  if (trimmed.startsWith('+')) {
    if (!/^\+\d+$/.test(trimmed)) {
      return {
        ok: false,
        errors: [{
          field: 'whatsapp',
          message: tServerError('onboarding.whatsappInvalid', undefined, locale),
        }],
      };
    }
    const parsed = parsePhonePrefix(trimmed);
    const localDigits = trimmed.startsWith(parsed.code) ? parsed.number : trimmed.slice(1);
    return validateOnboardingWhatsApp(localDigits, locale);
  }
  return validateOnboardingWhatsApp(trimmed, locale);
}

// ─── Validator ──────────────────────────────────────────────────────────────

// Pure, side-effect-free gate for the onboarding wizard's per-step
// "Continuar"/"Guardar y entrar" advance. No DOM/React dependency so it can
// be unit-tested directly and reused from both handleNext and handleFinish.
export function validateStep(
  step: number,
  form: OnboardingForm,
  contact: { waNumber: string },
  locale?: string,
): ValidationResult {
  const errors: FieldError[] = [];

  switch (step) {
    case 0:
      if (!form.publicName || !form.publicName.trim()) {
        errors.push({ field: 'publicName', message: tServerError('onboarding.publicNameRequired', undefined, locale) });
      }
      if (!form.nationality || !form.nationality.trim()) {
        errors.push({ field: 'nationality', message: tServerError('onboarding.nationalityRequired', undefined, locale) });
      }
      break;

    case 1: {
      const waResult = validateOnboardingWhatsApp(contact.waNumber, locale);
      if (!waResult.ok) {
        errors.push(...waResult.errors);
      }
      break;
    }

    case 2:
      if (form.styles.length === 0) {
        errors.push({ field: 'styles', message: tServerError('onboarding.stylesRequired', undefined, locale) });
      }
      break;

    default:
      break;
  }

  return { ok: errors.length === 0, errors };
}
