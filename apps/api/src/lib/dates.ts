/**
 * Utilitários de data "civil" (sem fuso). Datas são strings `YYYY-MM-DD` e horários `HH:mm`.
 * A agenda trabalha com horário local do usuário (fuso guardado no perfil), então toda a
 * aritmética de calendário é feita em UTC puro para não sofrer com DST.
 */

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const MS_DAY = 86_400_000;

export function toUtcDate(date: string): Date {
  if (!DATE_RE.test(date)) throw new Error(`Data inválida: ${date}`);
  // slice em vez de split+map: evita 2 arrays intermediários na função mais chamada do backend
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) throw new Error(`Data inválida: ${date}`);
  return dt;
}

export function isValidDate(date: string): boolean {
  try {
    toUtcDate(date);
    return true;
  } catch {
    return false;
  }
}

export function fromUtcDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromUtcDate(new Date(toUtcDate(date).getTime() + days * MS_DAY));
}

/**
 * Número do dia (dias desde 1970-01-01). Para laços quentes de calendário (recorrência, streaks,
 * planner): iterar com inteiros evita re-validar/parsear a string a cada passo.
 */
export function toDayNumber(date: string): number {
  return toUtcDate(date).getTime() / MS_DAY;
}

export function fromDayNumber(day: number): string {
  return fromUtcDate(new Date(day * MS_DAY));
}

/** 0 = domingo ... 6 = sábado (1970-01-01 foi quinta-feira). */
export function weekdayOfDayNumber(day: number): number {
  return ((day % 7) + 11) % 7;
}

/** Dia (número) da segunda-feira da semana de `day`. */
export function mondayOfDayNumber(day: number): number {
  return day - ((weekdayOfDayNumber(day) + 6) % 7);
}

/** Soma meses mantendo o dia; se o mês destino não tiver o dia, usa o último dia do mês. */
export function addMonths(date: string, months: number): string {
  const dt = toUtcDate(date);
  const day = dt.getUTCDate();
  const target = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + months, 1));
  const lastDay = daysInMonth(target.getUTCFullYear(), target.getUTCMonth() + 1);
  target.setUTCDate(Math.min(day, lastDay));
  return fromUtcDate(target);
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function diffDays(from: string, to: string): number {
  return Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / MS_DAY);
}

/** 0 = domingo ... 6 = sábado */
export function weekday(date: string): number {
  return toUtcDate(date).getUTCDay();
}

/** Segunda-feira da semana da data (semana ISO, começa na segunda). */
export function startOfWeek(date: string, weekStartsOn: 0 | 1 = 1): string {
  const dt = toUtcDate(date); // um parse só (antes: weekday() + addDays() parseavam duas vezes)
  const delta = (dt.getUTCDay() - weekStartsOn + 7) % 7;
  return fromUtcDate(new Date(dt.getTime() - delta * MS_DAY));
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return `${date.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
}

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return h * 60 + m;
}

export function minutesToTime(total: number): string {
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  if (from > to) return out;
  let n = toDayNumber(from);
  for (let d = from; d <= to; d = fromDayNumber(++n)) out.push(d);
  return out;
}

export interface LocalNow {
  date: string;
  time: string;
  minutes: number;
  weekday: number;
}

/** Data/hora local de um instante em um fuso IANA (ex.: America/Sao_Paulo). */
/**
 * Criar um Intl.DateTimeFormat é caro (carrega dados do ICU); userNow() roda dezenas de vezes por
 * requisição do dashboard. Cache por fuso, com teto para não crescer sem limite.
 */
const localFormatters = new Map<string, Intl.DateTimeFormat>();
const MAX_CACHED_FORMATTERS = 64;

function localFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = localFormatters.get(timeZone);
  if (!f) {
    // fuso inválido lança RangeError aqui, antes de entrar no cache (mesmo comportamento de antes)
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    if (localFormatters.size >= MAX_CACHED_FORMATTERS) localFormatters.clear();
    localFormatters.set(timeZone, f);
  }
  return f;
}

export function localNow(instant: Date, timeZone: string): LocalNow {
  const parts = localFormatter(timeZone).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const time = `${get('hour')}:${get('minute')}`;
  return { date, time, minutes: timeToMinutes(time), weekday: weekday(date) };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export type DurationUnit = 'days' | 'weeks' | 'months';

/** Data final (inclusiva) de um período que começa em `start` e dura `value` `unit`. */
export function periodEnd(start: string, value: number, unit: DurationUnit): string {
  switch (unit) {
    case 'days':
      return addDays(start, value - 1);
    case 'weeks':
      return addDays(start, value * 7 - 1);
    case 'months':
      return addDays(addMonths(start, value), -1);
  }
}
