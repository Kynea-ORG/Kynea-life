import { describe, it, expect } from 'vitest';
import { validateStep, validateOnboardingWhatsApp, type OnboardingForm } from './validation';

// ─── Helpers ────────────────────────────────────────────────────────────────

function validForm(overrides: Partial<OnboardingForm> = {}): OnboardingForm {
  return {
    publicName: 'Ana Pérez',
    nationality: 'Perú',
    instagram: '',
    styles: ['Salsa'],
    ...overrides,
  };
}

function validContact(overrides: Partial<{ waNumber: string }> = {}): { waNumber: string } {
  return { waNumber: '999999999', ...overrides };
}

// ─── Shared WhatsApp validator ──────────────────────────────────────────────

describe('validateOnboardingWhatsApp', () => {
  it('accepts valid local numbers with 7 to 15 digits', () => {
    expect(validateOnboardingWhatsApp('999888777')).toEqual({ ok: true, errors: [] });
    expect(validateOnboardingWhatsApp('1234567')).toEqual({ ok: true, errors: [] });
    expect(validateOnboardingWhatsApp('123456789012345')).toEqual({ ok: true, errors: [] });
  });

  it('rejects empty or whitespace-only numbers', () => {
    expect(validateOnboardingWhatsApp('')).toEqual({
      ok: false,
      errors: [{ field: 'whatsapp', message: 'Ingresa tu número de WhatsApp para continuar.' }],
    });
    expect(validateOnboardingWhatsApp('   ')).toEqual({
      ok: false,
      errors: [{ field: 'whatsapp', message: 'Ingresa tu número de WhatsApp para continuar.' }],
    });
  });

  it('rejects numbers with fewer than 7 digits, more than 15 digits, or non-digits', () => {
    for (const bad of ['123456', '1234567890123456', 'abc12345', 'https://wa.me/51999888777']) {
      const result = validateOnboardingWhatsApp(bad);
      expect(result.ok, bad).toBe(false);
      expect(result.errors[0]?.field).toBe('whatsapp');
    }
  });

  it('returns localized messages for en and pt', () => {
    expect(validateOnboardingWhatsApp('', 'en').errors[0]?.message).toContain('WhatsApp');
    expect(validateOnboardingWhatsApp('123', 'pt').errors[0]?.message).toContain('WhatsApp');
  });
});

// ─── Step 0: Datos públicos ─────────────────────────────────────────────────

describe('validateStep — step 0 (Datos públicos)', () => {
  it('passes when publicName and nationality are set', () => {
    const result = validateStep(0, validForm(), validContact());
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it('rejects empty publicName', () => {
    const result = validateStep(0, validForm({ publicName: '' }), validContact());
    expect(result.ok).toBe(false);
    expect(result.errors.some(e => e.field === 'publicName')).toBe(true);
  });

  it('rejects whitespace-only publicName', () => {
    const result = validateStep(0, validForm({ publicName: '   ' }), validContact());
    expect(result.ok).toBe(false);
    expect(result.errors.some(e => e.field === 'publicName')).toBe(true);
  });

  it('rejects empty nationality', () => {
    const result = validateStep(0, validForm({ nationality: '' }), validContact());
    expect(result.ok).toBe(false);
    expect(result.errors.some(e => e.field === 'nationality')).toBe(true);
  });

  it('rejects whitespace-only nationality', () => {
    const result = validateStep(0, validForm({ nationality: '   ' }), validContact());
    expect(result.ok).toBe(false);
    expect(result.errors.some(e => e.field === 'nationality')).toBe(true);
  });
});

// ─── Step 1: Contacto (WhatsApp obligatorio) ────────────────────────────────

describe('validateStep — step 1 (Contacto)', () => {
  it('rejects when both waNumber and instagram are empty', () => {
    const result = validateStep(1, validForm({ instagram: '' }), validContact({ waNumber: '' }));
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      { field: 'whatsapp', message: 'Ingresa tu número de WhatsApp para continuar.' },
    ]);
  });

  it('rejects when only instagram is set and waNumber is empty', () => {
    const result = validateStep(1, validForm({ instagram: '@tuperfil' }), validContact({ waNumber: '' }));
    expect(result.ok).toBe(false);
    expect(result.errors[0]?.field).toBe('whatsapp');
  });

  it('rejects when waNumber is too short even if instagram is set', () => {
    const result = validateStep(1, validForm({ instagram: '@tuperfil' }), validContact({ waNumber: '12345' }));
    expect(result.ok).toBe(false);
    expect(result.errors[0]?.field).toBe('whatsapp');
  });

  it('passes when valid waNumber is set without instagram', () => {
    const result = validateStep(1, validForm({ instagram: '' }), validContact({ waNumber: '999999999' }));
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it('passes when both valid waNumber and instagram are set', () => {
    const result = validateStep(1, validForm({ instagram: '@tuperfil' }), validContact({ waNumber: '999999999' }));
    expect(result).toEqual({ ok: true, errors: [] });
  });
});

// ─── Step 2: Especialidad ───────────────────────────────────────────────────

describe('validateStep — step 2 (Especialidad)', () => {
  it('rejects an empty styles array', () => {
    const result = validateStep(2, validForm({ styles: [] }), validContact());
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      { field: 'styles', message: 'Selecciona al menos un estilo que enseñas.' },
    ]);
  });

  it('passes when at least one style is selected', () => {
    const result = validateStep(2, validForm({ styles: ['Bachata'] }), validContact());
    expect(result).toEqual({ ok: true, errors: [] });
  });
});

// ─── Step 3 / unknown steps ──────────────────────────────────────────────────

describe('validateStep — step 3 / unknown steps', () => {
  it('always passes for step 3 regardless of form content', () => {
    const result = validateStep(3, validForm({ publicName: '', nationality: '', styles: [] }), validContact({ waNumber: '' }));
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it('always passes for an out-of-range step', () => {
    const result = validateStep(99, validForm({ publicName: '' }), validContact());
    expect(result).toEqual({ ok: true, errors: [] });
  });
});
