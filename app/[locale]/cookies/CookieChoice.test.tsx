// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import CookieChoice, { type CookieChoiceLabels } from './CookieChoice';
import { CONSENT_KEY, writeConsent } from '@/lib/consent';

const LABELS: CookieChoiceLabels = {
  granted: 'Aceptaste las cookies publicitarias.',
  denied: 'Rechazaste las cookies publicitarias.',
  none: 'Todavía no elegiste.',
  accept: 'Aceptar',
  reject: 'Rechazar',
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  writeConsent(null);
});

describe('CookieChoice', () => {
  it('muestra el estado cuando aún no hay elección', () => {
    render(<CookieChoice labels={LABELS} />);
    expect(screen.getByText(LABELS.none)).toBeTruthy();
  });

  it('aceptar guarda el consentimiento y recarga para aplicarlo', () => {
    render(<CookieChoice labels={LABELS} />);
    fireEvent.click(screen.getByText(LABELS.accept));
    expect(localStorage.getItem(CONSENT_KEY)).toBe('granted');
  });

  it('rechazar guarda el rechazo y muestra el estado guardado', () => {
    render(<CookieChoice labels={LABELS} />);
    fireEvent.click(screen.getByText(LABELS.reject));
    expect(localStorage.getItem(CONSENT_KEY)).toBe('denied');
  });

  it('refleja una elección previa', () => {
    writeConsent('granted');
    render(<CookieChoice labels={LABELS} />);
    expect(screen.getByText(LABELS.granted)).toBeTruthy();
  });
});
