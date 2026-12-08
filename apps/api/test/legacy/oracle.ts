/**
 * ORÁCULO de caracterização (refatoração de desempenho, dez/2026).
 *
 * Cópia congelada das implementações ANTERIORES de datas, recorrência, estatísticas de hábito
 * e geração de slots do planner. Os testes em `perf-equivalence.test.ts` comparam a versão
 * otimizada com esta, em milhares de entradas, para provar que o comportamento não mudou.
 * Não otimize nem "corrija" este arquivo: ele é a referência.
 */
import type { HabitSchedule, HabitStats } from '../../src/modules/habits/habit-stats.js';
import type { RecurringSource } from '../../src/modules/routine/recurrence.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_DAY = 86_400_000;

export function toUtcDate(date: string): Date {
  if (!DATE_RE.test(date)) throw new Error(`Data inválida: ${date}`);
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) throw new Error(`Data inválida: ${date}`);
  return dt;
}
export const fromUtcDate = (dt: Date) => dt.toISOString().slice(0, 10);
export const addDays = (date: string, days: number) => fromUtcDate(new Date(toUtcDate(date).getTime() + days * MS_DAY));
export function daysInMonth(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}
export function addMonths(date: string, months: number): string {
  const dt = toUtcDate(date);
  const day = dt.getUTCDate();
  const target = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + months, 1));
  const lastDay = daysInMonth(target.getUTCFullYear(), target.getUTCMonth() + 1);
  target.setUTCDate(Math.min(day, lastDay));
  return fromUtcDate(target);
}
export const diffDays = (from: string, to: string) => Math.round((toUtcDate(to).getTime() - toUtcDate(from).getTime()) / MS_DAY);
export const weekday = (date: string) => toUtcDate(date).getUTCDay();
export function startOfWeek(date: string, weekStartsOn: 0 | 1 = 1): string {
  const delta = (weekday(date) - weekStartsOn + 7) % 7;
  return addDays(date, -delta);
}
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
const timeToMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return h * 60 + m;
};
export function localNow(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  const time = `${get('hour')}:${get('minute')}`;
  return { date, time, minutes: timeToMinutes(time), weekday: weekday(date) };
}

// ------------------------------------------------------------------ recorrência

const MAX_ITER = 20_000;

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
    let d = src.date;
    if (r.count === undefined && from > src.date) {
      const skip = Math.floor(diffDays(src.date, from) / r.interval) * r.interval;
      d = addDays(src.date, skip);
    }
    for (let i = 0; d <= hardEnd && i < MAX_ITER && !limitReached(); i++, d = addDays(d, r.interval)) {
      produced++;
      if (inRange(d)) out.push(d);
    }
    return out;
  }
  if (r.freq === 'weekly') {
    const days = new Set(r.byWeekday ?? [weekday(src.date)]);
    const anchorWeek = startOfWeek(src.date);
    let d = src.date;
    if (r.count === undefined && from > src.date) d = startOfWeek(from) > src.date ? startOfWeek(from) : src.date;
    for (let i = 0; d <= hardEnd && i < MAX_ITER && !limitReached(); i++, d = addDays(d, 1)) {
      const weekIndex = diffDays(anchorWeek, startOfWeek(d)) / 7;
      if (weekIndex % r.interval !== 0 || !days.has(weekday(d))) continue;
      produced++;
      if (inRange(d)) out.push(d);
    }
    return out;
  }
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

// ------------------------------------------------------------------ hábitos

export function isScheduled(h: HabitSchedule, date: string): boolean {
  if (date < h.startDate) return false;
  if (h.frequencyType === 'weekdays') return (h.weekdays ?? []).includes(weekday(date));
  return true;
}
export function weeklyTarget(h: HabitSchedule, weekStart: string): number {
  if (h.frequencyType === 'times_per_week') return h.timesPerWeek ?? 1;
  let n = 0;
  for (let i = 0; i < 7; i++) if (isScheduled(h, addDays(weekStart, i))) n++;
  return n;
}
function thisWeek(h: HabitSchedule, done: ReadonlySet<string>, today: string) {
  const ws = startOfWeek(today);
  const target = weeklyTarget(h, ws);
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(ws, i);
    if (done.has(d) && (h.frequencyType === 'times_per_week' || isScheduled(h, d))) n++;
  }
  return { done: n, target, percent: target ? Math.min(100, Math.round((n / target) * 100)) : 0 };
}
function countInWeek(done: ReadonlySet<string>, weekStart: string): number {
  let n = 0;
  for (let i = 0; i < 7; i++) if (done.has(addDays(weekStart, i))) n++;
  return n;
}
export function computeStats(h: HabitSchedule, done: ReadonlySet<string>, today: string): HabitStats {
  const sorted = [...done].filter((d) => d <= today).sort();
  const base = {
    totalCheckins: sorted.length,
    lastCheckin: sorted.at(-1) ?? null,
    thisWeek: thisWeek(h, done, today),
    completionRate30d: completionRate(h, done, today),
  };
  if (h.frequencyType === 'times_per_week') {
    const target = h.timesPerWeek ?? 1;
    const firstWeek = startOfWeek(h.startDate);
    const met = (ws: string) => countInWeek(done, ws) >= target;
    let ws = startOfWeek(today);
    if (!met(ws)) ws = addDays(ws, -7);
    let current = 0;
    while (ws >= firstWeek && met(ws)) {
      current++;
      ws = addDays(ws, -7);
    }
    let longest = 0;
    let run = 0;
    for (let w = firstWeek; w <= startOfWeek(today); w = addDays(w, 7)) {
      run = met(w) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return { ...base, currentStreak: current, longestStreak: longest, streakUnit: 'weeks' };
  }
  let d = today;
  if (isScheduled(h, d) && !done.has(d)) d = addDays(d, -1);
  let current = 0;
  for (; d >= h.startDate; d = addDays(d, -1)) {
    if (!isScheduled(h, d)) continue;
    if (!done.has(d)) break;
    current++;
  }
  let longest = 0;
  let run = 0;
  for (let x = h.startDate; x <= today; x = addDays(x, 1)) {
    if (!isScheduled(h, x)) continue;
    if (done.has(x)) {
      run++;
      longest = Math.max(longest, run);
    } else if (x !== today) {
      run = 0;
    }
  }
  return { ...base, currentStreak: current, longestStreak: longest, streakUnit: 'days' };
}
function completionRate(h: HabitSchedule, done: ReadonlySet<string>, today: string): number {
  const from = addDays(today, -29) > h.startDate ? addDays(today, -29) : h.startDate;
  if (from > today) return 0;
  let doneCount = 0;
  let expected = 0;
  if (h.frequencyType === 'times_per_week') {
    let days = 0;
    for (let d = from; d <= today; d = addDays(d, 1)) {
      days++;
      if (done.has(d)) doneCount++;
    }
    expected = Math.max(1, Math.round(((h.timesPerWeek ?? 1) * days) / 7));
    return Math.min(100, Math.round((doneCount / expected) * 100));
  }
  for (let d = from; d <= today; d = addDays(d, 1)) {
    if (!isScheduled(h, d)) continue;
    expected++;
    if (done.has(d)) doneCount++;
  }
  return expected ? Math.round((doneCount / expected) * 100) : 0;
}

// ------------------------------------------------------------------ planner

/** Slots do planner como eram calculados antes (materializa todos os dias e filtra). */
export function plannerSlots(startDate: string, endDate: string, weekdays: number[], skipDates: string[]): string[] {
  const wd = new Set(weekdays);
  const skip = new Set(skipDates);
  return eachDay(startDate, endDate).filter((d) => wd.has(weekday(d)) && !skip.has(d));
}
