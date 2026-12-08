import { describe, expect, it } from 'vitest';
import { daysUntilExpiry, expiresAtFromDays, expiryAriaLabel, expiryLabel, expiryStatus, localToday, SOON_WINDOW_DAYS } from './vault-calc';

const T = '2026-12-05';

describe('daysUntilExpiry', () => {
  it.each([
    ['hoje', '2026-12-05', 0],
    ['amanhã', '2026-12-06', 1],
    ['em 30 dias', '2027-01-04', 30],
    ['em 31 dias', '2027-01-05', 31],
    ['vencida ontem', '2026-12-04', -1],
  ])('%s', (_n, d, out) => expect(daysUntilExpiry(d, T)).toBe(out));

  it('ignora a hora de um ISO completo', () => expect(daysUntilExpiry('2026-12-06T23:59:00.000Z', T)).toBe(1));
  it('atravessa fevereiro e o ano sem efeito de fuso', () => {
    expect(daysUntilExpiry('2027-03-01', '2027-02-28')).toBe(1);
    expect(daysUntilExpiry('2028-03-01', '2028-02-28')).toBe(2);
  });
});

describe('expiryStatus', () => {
  it.each([
    ['hoje', '2026-12-05', 'soon'],
    ['amanhã', '2026-12-06', 'soon'],
    ['em 14 dias (padrão = janela da API)', '2026-12-19', 'soon'],
    ['em 15 dias', '2026-12-20', 'ok'],
    ['vencida ontem', '2026-12-04', 'expired'],
  ] as const)('%s → %s', (_n, d, out) => expect(expiryStatus(d, T)).toBe(out));

  it('null e undefined → none', () => {
    expect(expiryStatus(null, T)).toBe('none');
    expect(expiryStatus(undefined, T)).toBe('none');
    expect(expiryStatus('', T)).toBe('none');
  });

  it('janela configurável (padrão 14, igual à API; outro valor só se passado)', () => {
    expect(SOON_WINDOW_DAYS).toBe(14);
    expect(expiryStatus('2027-01-04', T, 30)).toBe('soon');
    expect(expiryStatus('2027-01-05', T, 30)).toBe('ok');
  });
});

describe('expiryLabel', () => {
  it.each([
    ['hoje', '2026-12-05', 'Vence hoje'],
    ['amanhã', '2026-12-06', 'Vence amanhã'],
    ['em 3 dias', '2026-12-08', 'Vence em 3 dias'],
    ['em 14 dias', '2026-12-19', 'Vence em 14 dias'],
    ['em 15 dias (fora da janela)', '2026-12-20', ''],
    ['vencida ontem', '2026-12-04', 'Vencida'],
  ])('%s → "%s"', (_n, d, out) => expect(expiryLabel(d, T)).toBe(out));

  it('null e undefined → vazio', () => {
    expect(expiryLabel(null, T)).toBe('');
    expect(expiryLabel(undefined, T)).toBe('');
  });
});

describe('expiryAriaLabel', () => {
  it('vencida ganha o sujeito; as demais repetem o texto', () => {
    expect(expiryAriaLabel('2026-12-01', T)).toBe('Senha vencida');
    expect(expiryAriaLabel('2026-12-08', T)).toBe('Vence em 3 dias');
    expect(expiryAriaLabel(null, T)).toBe('');
  });
});

describe('expiresAtFromDays', () => {
  it('volta ao mesmo número de dias', () => {
    for (const n of [-10, -1, 0, 1, 14, 30, 31, 365]) expect(daysUntilExpiry(expiresAtFromDays(n, T), T)).toBe(n);
  });
  it('localToday devolve YYYY-MM-DD', () => expect(localToday(new Date(2026, 11, 5, 23, 30))).toBe('2026-12-05'));
});
