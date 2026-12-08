/**
 * Equivalência da refatoração de desempenho: a implementação atual tem de produzir exatamente
 * o mesmo que o oráculo (cópia congelada da versão anterior) em milhares de entradas aleatórias
 * (PRNG com semente fixa → determinístico).
 */
import { describe, expect, it } from 'vitest';
import * as dates from '../src/lib/dates.js';
import { computeStats, isScheduled, weeklyTarget, type HabitSchedule } from '../src/modules/habits/habit-stats.js';
import { buildStudyPlan, studyPlanSchema } from '../src/modules/routine/planner.js';
import { expandOccurrences, type Recurrence } from '../src/modules/routine/recurrence.js';
import * as legacy from './legacy/oracle.js';

/** mulberry32 */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = rng(20261201);
const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]!;
const randomDate = (from = '1960-01-01', span = 365 * 140) => legacy.addDays(from, int(0, span));
const subset = (xs: number[]) => {
  const s = xs.filter(() => rand() < 0.4);
  return s.length ? s : [pick(xs)];
};

describe('dates: equivalência com a versão anterior', () => {
  it('addDays/diffDays/weekday/startOfWeek/addMonths/eachDay', () => {
    for (let i = 0; i < 5000; i++) {
      const d = randomDate();
      const n = int(-800, 800);
      expect(dates.addDays(d, n)).toBe(legacy.addDays(d, n));
      const e = randomDate();
      expect(dates.diffDays(d, e)).toBe(legacy.diffDays(d, e));
      expect(dates.weekday(d)).toBe(legacy.weekday(d));
      expect(dates.startOfWeek(d)).toBe(legacy.startOfWeek(d));
      expect(dates.startOfWeek(d, 0)).toBe(legacy.startOfWeek(d, 0));
      const m = int(-30, 30);
      expect(dates.addMonths(d, m)).toBe(legacy.addMonths(d, m));
    }
    expect(dates.eachDay('2024-02-25', '2024-03-03')).toEqual(legacy.eachDay('2024-02-25', '2024-03-03'));
    expect(dates.eachDay('2024-03-03', '2024-02-25')).toEqual([]);
  });

  it('continua rejeitando datas inválidas da mesma forma', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '2026-00-10', 'abc', '2026-1-01', '', '2023-02-29']) {
      expect(() => dates.addDays(bad, 1)).toThrow(`Data inválida: ${bad}`);
      expect(() => legacy.addDays(bad, 1)).toThrow(`Data inválida: ${bad}`);
      expect(dates.isValidDate(bad)).toBe(false);
    }
    expect(dates.isValidDate('2024-02-29')).toBe(true);
  });

  it('localNow (formatter em cache) devolve o mesmo que criar o formatter a cada chamada', () => {
    const zones = ['America/Sao_Paulo', 'UTC', 'Asia/Kolkata', 'America/New_York', 'Pacific/Chatham', 'Europe/Lisbon'];
    for (let i = 0; i < 1500; i++) {
      const instant = new Date(Date.UTC(2020, 0, 1) + Math.floor(rand() * 10 * 365 * 86_400_000));
      const tz = pick(zones);
      expect(dates.localNow(instant, tz)).toEqual(legacy.localNow(instant, tz));
    }
    expect(() => dates.localNow(new Date(), 'Nao/Existe')).toThrow(RangeError);
  });
});

describe('expandOccurrences: equivalência com a versão anterior', () => {
  it('daily/weekly/monthly com interval, byWeekday, until, count e exceções', () => {
    for (let i = 0; i < 4000; i++) {
      const start = randomDate('2024-01-01', 365 * 3);
      const freq = pick(['daily', 'weekly', 'monthly'] as const);
      const r: Recurrence = { freq, interval: pick([1, 1, 1, 2, 3, 4, 5, 52]) };
      if (freq === 'weekly' && rand() < 0.8) r.byWeekday = subset([0, 1, 2, 3, 4, 5, 6]);
      const end = rand();
      if (end < 0.3) r.until = legacy.addDays(start, int(-5, 500));
      else if (end < 0.6) r.count = int(1, 60);
      const from = legacy.addDays(start, int(-60, 400));
      const to = legacy.addDays(from, int(0, 366));
      const exceptions = Array.from({ length: int(0, 6) }, () => legacy.addDays(start, int(0, 200)));
      const src = { date: start, recurrence: rand() < 0.05 ? null : r, exceptions };
      expect(expandOccurrences(src, from, to), JSON.stringify({ src, from, to })).toEqual(legacy.expandOccurrences(src, from, to));
    }
  }, 60_000);

  it('aceita exceções como Set e mantém o teto de iterações', () => {
    const src = { date: '2026-01-05', recurrence: { freq: 'weekly' as const, interval: 1, byWeekday: [1] }, exceptions: new Set(['2026-01-12']) };
    expect(expandOccurrences(src, '2026-01-01', '2026-02-28')).toEqual(legacy.expandOccurrences(src, '2026-01-01', '2026-02-28'));
    const huge = { date: '1960-01-01', recurrence: { freq: 'daily' as const, interval: 1, count: 1000 } };
    expect(expandOccurrences(huge, '1960-01-01', '2100-01-01')).toEqual(legacy.expandOccurrences(huge, '1960-01-01', '2100-01-01'));
    const longWeekly = { date: '1960-01-01', recurrence: { freq: 'weekly' as const, interval: 1, count: 1000 } };
    expect(expandOccurrences(longWeekly, '2000-01-01', '2100-01-01')).toEqual(legacy.expandOccurrences(longWeekly, '2000-01-01', '2100-01-01'));
  });
});

/**
 * Única divergência intencional do oráculo (BUG-QA-N1): "x vezes por semana" numa semana inteira anterior ao início
 * tem meta 0 (o oráculo dava x). O resto continua idêntico.
 */
const futureXWeek = (h: HabitSchedule, weekStart: string) => h.frequencyType === 'times_per_week' && legacy.addDays(weekStart, 6) < h.startDate;
function expectedStats(h: HabitSchedule, done: ReadonlySet<string>, today: string) {
  const s = legacy.computeStats(h, done, today);
  return futureXWeek(h, legacy.startOfWeek(today)) ? { ...s, thisWeek: { done: 0, target: 0, percent: 0 } } : s;
}

describe('habit-stats: equivalência com a versão anterior', () => {
  it('computeStats/isScheduled/weeklyTarget para daily, weekdays e times_per_week', () => {
    for (let i = 0; i < 800; i++) {
      const today = randomDate('2025-01-01', 365 * 2);
      const startDate = legacy.addDays(today, int(-1200, 10));
      const frequencyType = pick(['daily', 'weekdays', 'times_per_week'] as const);
      const h: HabitSchedule = {
        frequencyType,
        weekdays: frequencyType === 'weekdays' ? subset([0, 1, 2, 3, 4, 5, 6]) : rand() < 0.5 ? null : [1, 2],
        timesPerWeek: frequencyType === 'times_per_week' ? (rand() < 0.1 ? null : int(1, 7)) : null,
        startDate,
      };
      const density = rand();
      const done = new Set<string>();
      for (let d = legacy.addDays(startDate, -10); d <= legacy.addDays(today, 10); d = legacy.addDays(d, 1)) {
        if (rand() < density) done.add(d);
      }
      expect(computeStats(h, done, today), JSON.stringify({ h, today })).toEqual(expectedStats(h, done, today));
      const probe = legacy.addDays(today, int(-40, 5));
      expect(isScheduled(h, probe)).toBe(legacy.isScheduled(h, probe));
      const ws = legacy.startOfWeek(probe);
      expect(weeklyTarget(h, ws)).toBe(futureXWeek(h, ws) ? 0 : legacy.weeklyTarget(h, ws));
    }
  }, 60_000);

  it('conjunto vazio e hábito que começa no futuro', () => {
    const h: HabitSchedule = { frequencyType: 'daily', weekdays: null, timesPerWeek: null, startDate: '2026-12-10' };
    expect(computeStats(h, new Set(), '2026-12-01')).toEqual(legacy.computeStats(h, new Set(), '2026-12-01'));
    const w: HabitSchedule = { frequencyType: 'times_per_week', weekdays: null, timesPerWeek: 3, startDate: '2026-12-10' };
    const legacyStats = legacy.computeStats(w, new Set(['2026-12-01']), '2026-12-01');
    expect(legacyStats.thisWeek).toEqual({ done: 1, target: 3, percent: 33 }); // o que o BUG-QA-N1 corrigiu
    expect(computeStats(w, new Set(['2026-12-01']), '2026-12-01')).toEqual({ ...legacyStats, thisWeek: { done: 0, target: 0, percent: 0 } });
  });
});

describe('planner: slots equivalentes', () => {
  it('sem tópicos, as sessões são exatamente os slots antigos', () => {
    for (let i = 0; i < 300; i++) {
      const startDate = randomDate('2025-01-01', 365 * 3);
      const weekdays = subset([0, 1, 2, 3, 4, 5, 6]);
      const skipDates = Array.from({ length: int(0, 10) }, () => legacy.addDays(startDate, int(0, 120)));
      const duration = { value: int(1, 24), unit: pick(['days', 'weeks', 'months'] as const) };
      const input = studyPlanSchema.parse({ title: 'X', startDate, duration, weekdays, skipDates, startTime: '19:00', endTime: '20:00' });
      const r = buildStudyPlan(input, startDate);
      expect(r.sessions.map((s) => s.date)).toEqual(legacy.plannerSlots(r.startDate, r.endDate, weekdays, skipDates));
      expect(r.slots).toBe(r.sessions.length);
    }
  });
});
