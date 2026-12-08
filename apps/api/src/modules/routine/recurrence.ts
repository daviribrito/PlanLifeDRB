import { z } from 'zod';
import {
  DATE_RE,
  addDays,
  addMonths,
  diffDays,
  fromDayNumber,
  isValidDate,
  mondayOfDayNumber,
  startOfWeek,
  toDayNumber,
  toUtcDate,
  weekday,
  weekdayOfDayNumber,
} from '../../lib/dates.js';

/** Subconjunto prático do RRULE (RFC 5545): diário, semanal (por dias da semana) e mensal. */
export const recurrenceSchema = z
  .object({
    freq: z.enum(['daily', 'weekly', 'monthly']),
    interval: z.number().int().min(1).max(52).default(1),
    byWeekday: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    until: z.string().regex(DATE_RE).refine(isValidDate, 'Data inválida').optional(),
    count: z.number().int().min(1).max(1000).optional(),
  })
  .refine((r) => !(r.until && r.count), { message: 'Use "until" ou "count", não ambos' });

export type Recurrence = z.infer<typeof recurrenceSchema>;

export interface RecurringSource {
  date: string;
  recurrence: Recurrence | null;
  exceptions?: ReadonlySet<string> | string[];
}

const MAX_ITER = 20_000;

/**
 * Maior número de dia em [lo, hi] cuja data (string) é `<= end`, ou `lo` se nenhum for.
 * `end` pode ser uma string que não é data válida: datas válidas `YYYY-MM-DD` ordenam
 * lexicograficamente na ordem cronológica, então o predicado é monotônico e dá para buscar
 * em binário — reproduz exatamente o `d <= end` por string do laço antigo, sem parsear `end`.
 * Pressupõe que `lo` satisfaz o predicado (ou é a sentinela "antes do início").
 */
function lastDayAtOrBefore(end: string, lo: number, hi: number): number {
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fromDayNumber(mid) <= end) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Expande as ocorrências de um evento dentro de [from, to] (inclusivo).
 * Exceções (EXDATE) removem a ocorrência, mas continuam contando para `count` (como no RFC).
 */
export function expandOccurrences(src: RecurringSource, from: string, to: string): string[] {
  const exceptions = src.exceptions instanceof Set ? src.exceptions : new Set(src.exceptions ?? []);
  const inRange = (d: string) => d >= from && d <= to && !exceptions.has(d);
  const r = src.recurrence;

  if (!r) return inRange(src.date) ? [src.date] : [];

  const hardEnd = r.until && r.until < to ? r.until : to;
  if (hardEnd < src.date) return [];
  const out: string[] = [];
  let produced = 0;
  const limitReached = () => r.count !== undefined && produced >= r.count;

  if (r.freq === 'daily') {
    // Sem `count` podemos pular direto para perto de `from`.
    let d = src.date;
    if (r.count === undefined && from > src.date) {
      const skip = Math.floor(diffDays(src.date, from) / r.interval) * r.interval;
      d = addDays(src.date, skip);
    }
    let n = toDayNumber(d);
    for (let i = 0; d <= hardEnd && i < MAX_ITER && !limitReached(); i++, d = fromDayNumber((n += r.interval))) {
      produced++;
      if (inRange(d)) out.push(d);
    }
    return out;
  }

  if (r.freq === 'weekly') {
    // Laço dia a dia com inteiros (número do dia): antes cada passo fazia ~6 parses de string
    // (startOfWeek, diffDays, weekday, addDays). A string só é montada nos dias que batem.
    const days = new Set(r.byWeekday ?? [weekday(src.date)]);
    const startDay = toDayNumber(src.date);
    const anchorWeek = mondayOfDayNumber(startDay);
    let n = startDay;
    if (r.count === undefined && from > src.date) n = Math.max(startDay, toDayNumber(startOfWeek(from)));
    // `until` corrompido no banco (ex.: "2026-02-30") não pode lançar: a versão anterior comparava
    // strings (`d <= hardEnd`) e nunca parseava o fim. Mantemos essa semântica (BUG-QA-A1).
    const endDay = isValidDate(hardEnd) ? toDayNumber(hardEnd) : lastDayAtOrBefore(hardEnd, n - 1, n + MAX_ITER);
    for (let i = 0; n <= endDay && i < MAX_ITER && !limitReached(); i++, n++) {
      const weekIndex = (mondayOfDayNumber(n) - anchorWeek) / 7;
      if (weekIndex % r.interval !== 0 || !days.has(weekdayOfDayNumber(n))) continue;
      produced++;
      const d = fromDayNumber(n);
      if (inRange(d)) out.push(d);
    }
    return out;
  }

  // monthly: mesmo dia do mês; meses sem esse dia são pulados (ex.: dia 31)
  const day = toUtcDate(src.date).getUTCDate();
  for (let k = 0; k < MAX_ITER && !limitReached(); k++) {
    const candidate = addMonths(src.date, k * r.interval);
    if (candidate > hardEnd) break;
    if (toUtcDate(candidate).getUTCDate() !== day) continue;
    produced++;
    if (inRange(candidate)) out.push(candidate);
  }
  return out;
}

/** Verifica se `date` é uma ocorrência válida do evento (ignorando exceções se pedido). */
export function isOccurrence(src: RecurringSource, date: string): boolean {
  return expandOccurrences(src, date, date).length === 1;
}
