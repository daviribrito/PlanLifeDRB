import { addDays, fromDayNumber, isValidDate, mondayOfDayNumber, toDayNumber, weekday, weekdayOfDayNumber } from '../../lib/dates.js';
import type { FrequencyType } from './habit-templates.js';

export interface HabitSchedule {
  frequencyType: FrequencyType;
  weekdays: number[] | null;
  timesPerWeek: number | null;
  startDate: string;
}

export interface HabitStats {
  currentStreak: number;
  longestStreak: number;
  /** 'days' para daily/weekdays, 'weeks' para times_per_week */
  streakUnit: 'days' | 'weeks';
  completionRate30d: number;
  totalCheckins: number;
  lastCheckin: string | null;
  thisWeek: { done: number; target: number; percent: number };
}

/** O hábito está programado para este dia? (times_per_week aceita qualquer dia) */
export function isScheduled(h: HabitSchedule, date: string): boolean {
  if (date < h.startDate) return false;
  if (h.frequencyType === 'weekdays') return (h.weekdays ?? []).includes(weekday(date));
  return true;
}

/**
 * Meta da semana (`weekStart` = segunda): dias programados da semana (a partir do início do hábito) ou x vezes.
 * "x vezes" tem meta x cheia a partir da semana do início (mesmo começando no meio dela) e 0 em semana inteira
 * anterior ao início (BUG-QA-N1). Mesma regra de `weekCount` abaixo.
 */
export function weeklyTarget(h: HabitSchedule, weekStart: string): number {
  if (h.frequencyType === 'times_per_week') return addDays(weekStart, 6) < h.startDate ? 0 : (h.timesPerWeek ?? 1);
  let n = 0;
  for (let i = 0; i < 7; i++) if (isScheduled(h, addDays(weekStart, i))) n++;
  return n;
}

/*
 * Os cálculos abaixo trabalham com números de dia (inteiros). Antes, cada passo dos laços de
 * streak (que vão do início do hábito até hoje — anos, para hábitos antigos) fazia addDays() +
 * isScheduled(), ou seja, vários parses de string por dia. Agora: um parse por check-in e
 * laços puramente inteiros. A semântica é a mesma de isScheduled/weeklyTarget acima.
 */

/** Versão numérica de isScheduled, pré-computada por hábito. */
function scheduleTester(h: HabitSchedule, startDay: number): (day: number) => boolean {
  if (h.frequencyType !== 'weekdays') return (day) => day >= startDay;
  const days = new Set(h.weekdays ?? []);
  return (day) => day >= startDay && days.has(weekdayOfDayNumber(day));
}

/**
 * Número do dia de início. `startDate` corrompido no banco (BUG-QA-A1) segue a versão anterior,
 * que comparava strings (`date < startDate`) e só parseava o início quando o laço chegava nele:
 * - times_per_week, ou início <= hoje: a versão anterior lançava "Data inválida" — mantido
 *   (toDayNumber lança com a mesma mensagem);
 * - daily/weekdays com início > hoje: ela devolvia números. Só a semana de hoje (até hoje + 6)
 *   é consultada depois de hoje, então basta achar o 1º dia nessa janela cuja string é >= início.
 */
function startDayNumber(h: HabitSchedule, today: string, todayDay: number): number {
  if (h.frequencyType === 'times_per_week' || h.startDate <= today || isValidDate(h.startDate)) {
    return toDayNumber(h.startDate);
  }
  let day = todayDay + 1;
  while (day <= todayDay + 7 && fromDayNumber(day) < h.startDate) day++;
  return day;
}

/** Check-ins como números de dia. Strings que não são datas válidas nunca coincidiam com um dia gerado. */
function toDaySet(done: ReadonlySet<string>): Set<number> {
  const out = new Set<number>();
  for (const d of done) if (isValidDate(d)) out.add(toDayNumber(d));
  return out;
}

export function computeStats(h: HabitSchedule, done: ReadonlySet<string>, today: string): HabitStats {
  // total e último check-in em um passe (antes: cópia do Set + filter + sort só para pegar o máximo)
  let totalCheckins = 0;
  let lastCheckin: string | null = null;
  for (const d of done) {
    if (d > today) continue;
    totalCheckins++;
    if (lastCheckin === null || d > lastCheckin) lastCheckin = d;
  }

  const todayDay = toDayNumber(today);
  const startDay = startDayNumber(h, today, todayDay);
  const scheduled = scheduleTester(h, startDay);
  const doneDays = toDaySet(done);
  const base = {
    totalCheckins,
    lastCheckin,
    thisWeek: weekCount(h, scheduled, doneDays, todayDay, startDay),
    completionRate30d: completionRate(h, scheduled, doneDays, todayDay, startDay),
  };

  if (h.frequencyType === 'times_per_week') {
    const target = h.timesPerWeek ?? 1;
    // check-ins por semana num único passe (antes: 7 lookups com addDays por semana visitada)
    const perWeek = new Map<number, number>();
    for (const d of doneDays) {
      const ws = mondayOfDayNumber(d);
      perWeek.set(ws, (perWeek.get(ws) ?? 0) + 1);
    }
    const met = (ws: number) => (perWeek.get(ws) ?? 0) >= target;
    const firstWeek = mondayOfDayNumber(startDay);
    const currentWeek = mondayOfDayNumber(todayDay);
    // semana atual ainda em andamento não quebra a sequência
    let ws = currentWeek;
    if (!met(ws)) ws -= 7;
    let current = 0;
    while (ws >= firstWeek && met(ws)) {
      current++;
      ws -= 7;
    }
    let longest = 0;
    let run = 0;
    for (let w = firstWeek; w <= currentWeek; w += 7) {
      run = met(w) ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return { ...base, currentStreak: current, longestStreak: longest, streakUnit: 'weeks' };
  }

  // daily / weekdays: dias programados consecutivos cumpridos
  let d = todayDay;
  if (scheduled(d) && !doneDays.has(d)) d--; // hoje ainda pendente não quebra
  let current = 0;
  for (; d >= startDay; d--) {
    if (!scheduled(d)) continue;
    if (!doneDays.has(d)) break;
    current++;
  }
  let longest = 0;
  let run = 0;
  for (let x = startDay; x <= todayDay; x++) {
    if (!scheduled(x)) continue;
    if (doneDays.has(x)) {
      run++;
      longest = Math.max(longest, run);
    } else if (x !== todayDay) {
      run = 0;
    }
  }
  return { ...base, currentStreak: current, longestStreak: longest, streakUnit: 'days' };
}

/**
 * Progresso de uma semana qualquer (segunda a domingo), com a mesma regra (`weekCount`) do `stats.thisWeek` que o
 * Início usa. Início corrompido (BUG-QA-A1) = nunca programado, meta 0, sem lançar.
 */
export function weekProgress(h: HabitSchedule, done: ReadonlySet<string>, weekStart: string): { done: number; target: number; percent: number } {
  const ws = mondayOfDayNumber(toDayNumber(weekStart));
  const startDay = isValidDate(h.startDate) ? toDayNumber(h.startDate) : Number.POSITIVE_INFINITY;
  return weekCount(h, scheduleTester(h, startDay), toDaySet(done), ws, startDay);
}

/**
 * Regra única da semana (segunda a domingo que contém `day`), usada por `stats.thisWeek` (Início) e por `weekProgress`
 * (`/habits/weekly`):
 * - semana inteira antes do início: o hábito ainda não existe → 0/0, em qualquer frequência (BUG-QA-N1);
 * - diário / dias específicos: meta = dias programados da semana a partir do início; só contam check-ins nesses dias;
 * - x vezes por semana: meta x **cheia** já na semana do início (mesmo começando no meio dela, como a sequência em
 *   semanas, que exige x nessa semana); qualquer dia conta e `done` pode passar da meta (`percent` para em 100).
 */
function weekCount(h: HabitSchedule, scheduled: (day: number) => boolean, doneDays: ReadonlySet<number>, day: number, startDay: number) {
  const ws = mondayOfDayNumber(day);
  if (ws + 6 < startDay) return { done: 0, target: 0, percent: 0 };
  const perDay = h.frequencyType !== 'times_per_week';
  let target = 0;
  let n = 0;
  for (let d = ws; d < ws + 7; d++) {
    if (perDay && scheduled(d)) target++;
    // para frequências por dia, só contam check-ins em dias programados
    if (doneDays.has(d) && (!perDay || scheduled(d))) n++;
  }
  if (!perDay) target = h.timesPerWeek ?? 1;
  return { done: n, target, percent: target ? Math.min(100, Math.round((n / target) * 100)) : 0 };
}

/**
 * Quanto da meta desta semana já era esperado até `today` (inclusive), para o ritmo do Início e de Hábitos:
 * - diário e dias específicos: dias programados da semana que já chegaram (seg a sex, na terça = 2);
 * - x vezes por semana: a meta proporcional aos dias já passados desde a segunda (ou desde o início do hábito).
 * Antes o ritmo contava os 7 dias corridos para qualquer hábito (seg a sex na terça = 29% em vez de 40%).
 */
export function weekExpected(h: HabitSchedule, today: string): number {
  if (!isValidDate(today)) return 0;
  const todayDay = toDayNumber(today);
  const startDay = isValidDate(h.startDate) ? toDayNumber(h.startDate) : Number.POSITIVE_INFINITY;
  const ws = mondayOfDayNumber(todayDay);
  if (ws + 6 < startDay) return 0;
  if (h.frequencyType === 'times_per_week') {
    const target = h.timesPerWeek ?? 1;
    const from = Math.max(ws, startDay);
    if (todayDay < from) return 0;
    return Math.min(target, Math.round((target * (todayDay - from + 1)) / (ws + 7 - from)));
  }
  const scheduled = scheduleTester(h, startDay);
  let n = 0;
  for (let d = ws; d <= todayDay; d++) if (scheduled(d)) n++;
  return n;
}

function completionRate(
  h: HabitSchedule,
  scheduled: (day: number) => boolean,
  doneDays: ReadonlySet<number>,
  todayDay: number,
  startDay: number,
): number {
  const from = Math.max(todayDay - 29, startDay);
  if (from > todayDay) return 0;
  let doneCount = 0;
  let expected = 0;
  if (h.frequencyType === 'times_per_week') {
    const days = todayDay - from + 1;
    for (let d = from; d <= todayDay; d++) if (doneDays.has(d)) doneCount++;
    expected = Math.max(1, Math.round(((h.timesPerWeek ?? 1) * days) / 7));
    return Math.min(100, Math.round((doneCount / expected) * 100));
  }
  for (let d = from; d <= todayDay; d++) {
    if (!scheduled(d)) continue;
    expected++;
    if (doneDays.has(d)) doneCount++;
  }
  return expected ? Math.round((doneCount / expected) * 100) : 0;
}
