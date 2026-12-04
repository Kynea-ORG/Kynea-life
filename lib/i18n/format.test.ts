import { describe, expect, it } from 'vitest';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatRelativeTime,
  getIntlLocale,
} from './format';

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
    expect(formatDate('invalid-date', 'es')).toBe('');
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
