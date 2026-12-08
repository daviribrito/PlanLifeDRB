/**
 * Cofre — vencimento das senhas (etapa 5 da reformulação "Vidro calmo", docs/design/reformulacao-visual.md §14).
 * Funções puras, sem segredos: só datas civis (YYYY-MM-DD, tratadas em UTC para não deslocar o dia).
 * Aceita também ISO completo ("2026-12-05T10:00:00Z"): só o dia conta.
 */
import { addDays, diffDays } from './format';

export type ExpiryStatus = 'expired' | 'soon' | 'ok' | 'none';

/** Janela padrão de "vence em breve" (dias). A tela usa a mesma janela da API (14) para concordar com o filtro "Vencendo". */
export const SOON_WINDOW_DAYS = 14;

const day = (d: string) => d.slice(0, 10);

/** Hoje no fuso do aparelho, como data civil. */
export function localToday(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Dias até o vencimento: 0 = hoje, 1 = amanhã, negativo = já venceu. */
export function daysUntilExpiry(expiresAt: string, today: string = localToday()): number {
  return diffDays(day(today), day(expiresAt));
}

export function expiryStatus(expiresAt: string | null | undefined, today: string = localToday(), windowDays = SOON_WINDOW_DAYS): ExpiryStatus {
  if (!expiresAt) return 'none';
  const n = daysUntilExpiry(expiresAt, today);
  if (n < 0) return 'expired';
  if (n <= windowDays) return 'soon';
  return 'ok';
}

/** Texto curto da pílula. Vazio quando não há data ou quando falta mais que a janela. */
export function expiryLabel(expiresAt: string | null | undefined, today: string = localToday(), windowDays = SOON_WINDOW_DAYS): string {
  const s = expiryStatus(expiresAt, today, windowDays);
  if (s === 'none' || s === 'ok') return '';
  if (s === 'expired') return 'Vencida';
  const n = daysUntilExpiry(expiresAt!, today);
  if (n === 0) return 'Vence hoje';
  if (n === 1) return 'Vence amanhã';
  return `Vence em ${n} dias`;
}

/** Nome acessível da pílula (o texto curto "Vencida" sozinho não diz do quê). */
export function expiryAriaLabel(expiresAt: string | null | undefined, today: string = localToday(), windowDays = SOON_WINDOW_DAYS): string {
  const label = expiryLabel(expiresAt, today, windowDays);
  return label === 'Vencida' ? 'Senha vencida' : label;
}

/** A API manda `daysUntilExpiry` (contado no fuso do usuário); a data de vencimento sai de hoje + esses dias. */
export function expiresAtFromDays(days: number, today: string = localToday()): string {
  return addDays(day(today), days);
}
