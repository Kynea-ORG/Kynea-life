import { describe, expect, it } from 'vitest';
import {
  BOOKING_TIME_ZONE,
  formatBookingDate,
  formatCurrency,
  formatDate,
  formatNumber,
  formatRelativeTime,
  getIntlLocale,
} from './format';
import { buildWhatsAppMessage, buildExpiredWhatsAppMessage } from '@/lib/utils';

describe('lib/i18n/format', () => {
  it('maps app locales to regional BCP-47 tags', () => {
    expect(getIntlLocale('es')).toBe('es-PE');
    expect(getIntlLocale('en')).toBe('en-US');
    expect(getIntlLocale('pt')).toBe('pt-BR');
    expect(getIntlLocale('fr')).toBe('es-PE');
    expect(getIntlLocale(undefined)).toBe('es-PE');
  });

  it('formats dates and guards invalid inputs', () => {
    const sample = new Date('2026-06-15T12:00:00Z');
    expect(formatDate(sample, 'es', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })).toBe('15/06/2026');
    expect(formatDate(sample, 'en', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })).toBe('06/15/2026');
    expect(formatDate(sample, 'pt', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })).toBe('15/06/2026');
    // Defaults to America/Lima (UTC-5): 2026-06-15T03:00:00Z is June 14 in Lima
    expect(formatDate('2026-06-15T03:00:00Z', 'en', { year: 'numeric', month: '2-digit', day: '2-digit' })).toBe('06/14/2026');
    expect(formatDate('invalid-date', 'es')).toBe('');
  });

  it('formats booking dates using America/Lima timezone per locale', () => {
    expect(BOOKING_TIME_ZONE).toBe('America/Lima');
    expect(formatBookingDate('2026-06-15', 'en')).toContain('June 15');
    expect(formatBookingDate('2026-06-15', 'es')).toContain('15 de junio');
    expect(formatBookingDate('2026-06-15', 'pt')).toContain('15 de junho');
    expect(formatBookingDate('invalid-date', 'en')).toBe('');
  });

  it('builds localized WhatsApp booking messages in es, en, and pt', () => {
    const esUrl = buildWhatsAppMessage('Salsa', '2026-06-15', '+51 999 888 777', 'es');
    const enUrl = buildWhatsAppMessage('Salsa', '2026-06-15', '+51 999 888 777', 'en');
    const ptUrl = buildWhatsAppMessage('Salsa', '2026-06-15', '+51 999 888 777', 'pt');
    expect(decodeURIComponent(esUrl)).toContain('Hola, vi tu clase de Salsa en Kynea el');
    expect(decodeURIComponent(enUrl)).toContain("Hi, I saw your Salsa class on Kynea on");
    expect(decodeURIComponent(ptUrl)).toContain('Olá, vi sua aula de Salsa na Kynea em');

    expect(decodeURIComponent(buildExpiredWhatsAppMessage('Ana', 'Heels', '+51999', 'en'))).toContain('Hi Ana, I saw your Heels class on Kynea');
    expect(decodeURIComponent(buildExpiredWhatsAppMessage('Ana', 'Heels', '+51999', 'pt'))).toContain('Olá Ana, vi sua aula de Heels na Kynea');
  });

  it('formats numbers, currencies, and relative time per locale', () => {
    expect(formatNumber(1250.5, 'en')).toBe('1,250.5');
    expect(formatNumber(1250.5, 'pt')).toBe('1.250,5');
    expect(formatCurrency(50, 'USD', 'en')).toContain('50');
    expect(formatCurrency(50, 'PEN', 'es')).toContain('50');
    expect(formatRelativeTime(-1, 'day', 'en')).toBe('yesterday');
    expect(formatRelativeTime(-1, 'day', 'es')).toBe('ayer');
    expect(formatRelativeTime(-1, 'day', 'pt')).toBe('ontem');
  });
});
