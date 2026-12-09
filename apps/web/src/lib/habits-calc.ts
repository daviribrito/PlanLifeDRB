/**
 * Cálculos puros da tela Hábitos (etapa 3 da reformulação "Vidro calmo").
 * Especificação: docs/design/reformulacao-visual.md §12. Testes: habits-calc.test.ts.
 *
 * Datas civis em YYYY-MM-DD (UTC por dentro, ver format.ts), semanas de segunda a domingo. Nenhuma função
 * devolve NaN ou Infinity: entradas ruins viram 0, "sem base" vira null.
 */
import { addDays, diffDays, monthShort, plural, shortDate, startOfWeek } from './format';
import { pct } from './home-calc';

const finite = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
const nonNeg = (n: unknown) => Math.max(0, finite(n));

/** Limite da API para `history` e `checkin-times`: até 366 dias de diferença (367 contando as pontas). */
export const MAX_RANGE_DIFF = 366;

/** Janela dos últimos `days` dias terminando em `to`, sempre dentro do limite da API. */
export function lastDays(to: string, days: number): { from: string; to: string } {
  const n = Math.max(1, Math.min(MAX_RANGE_DIFF + 1, Math.floor(finite(days)) || 1));
  return { from: addDays(to, -(n - 1)), to };
}

/** Mapa anual: semanas inteiras (desde uma segunda) até a semana de hoje, ≤ 366 dias de diferença. 52 ou 53 colunas. */
export function yearRange(today: string): { from: string; to: string } {
  return { from: startOfWeek(addDays(today, -358)), to: today };
}

// ------------------------------------------------------------------ hoje

interface TodayHabit {
  frequencyType: string;
  today: { scheduled: boolean; done: boolean };
}

/**
 * Hábitos de hoje: só os com `today.scheduled`, a mesma regra de `GET /habits/today` (Início e contador do menu).
 * Um "x vezes por semana" já vem `scheduled: true` em qualquer dia a partir do início; antes do início não conta
 * (BUG-QA-N2).
 */
export function todayProgress(list: TodayHabit[]) {
  const due = list.filter((h) => h.today.scheduled);
  const done = due.filter((h) => h.today.done).length;
  return { done, total: due.length, left: due.length - done, percent: pct(done, due.length) };
}

/** Texto da pílula de status da tela. */
export function todayStatus(p: { done: number; total: number; left: number }): string {
  if (p.total === 0) return 'Nada programado hoje';
  if (p.left === 0) return 'Tudo feito hoje';
  return p.left === 1 ? 'Falta 1 hoje' : `Faltam ${p.left} hoje`;
}

// ------------------------------------------------------------------ sequência

interface StreakHabit {
  name: string;
  stats: { currentStreak: number; streakUnit: 'days' | 'weeks' };
}

/** Maior sequência atual entre os hábitos. Null quando nenhuma está ativa (todas 0). Empate: o primeiro da lista. */
export function bestStreak(list: StreakHabit[]): { name: string; value: number; unit: string } | null {
  let best: StreakHabit | null = null;
  for (const h of list) if (nonNeg(h.stats.currentStreak) > nonNeg(best?.stats.currentStreak)) best = h;
  if (!best) return null;
  const v = nonNeg(best.stats.currentStreak);
  return { name: best.name, value: v, unit: best.stats.streakUnit === 'weeks' ? (v === 1 ? 'semana' : 'semanas') : v === 1 ? 'dia' : 'dias' };
}

// ------------------------------------------------------------------ dias (mapa de calor do hábito)

export interface HistoryDay {
  date: string;
  scheduled: boolean;
  done: boolean;
  value: number | null;
  note?: string | null;
  time?: string | null;
}

export type DayKind = 'pre' | 'future' | 'open' | 'off' | 'miss' | 'done';
export type Level = 0 | 1 | 2 | 3 | 4;

/**
 * Nível de um dia feito, de 1 a 4. Sem meta de minutos (ou sem minutos informados): 3 = feito.
 * Com meta: < 50% = 1, < 100% = 2, < 150% = 3, ≥ 150% = 4. Dia não feito = 0.
 */
export function dayLevel(d: { done: boolean; value: number | null }, targetMinutes: number | null | undefined): Level {
  if (!d.done) return 0;
  const t = finite(targetMinutes);
  if (t <= 0 || d.value == null || !Number.isFinite(d.value)) return 3;
  const r = Math.max(0, d.value) / t;
  return r < 0.5 ? 1 : r < 1 ? 2 : r < 1.5 ? 3 : 4;
}

/**
 * Situação de um dia: antes do início, futuro, feito, hoje ainda em aberto ("open"), programado e não feito ("miss")
 * ou folga ("off").
 * Em "x vezes por semana" (`flexible`) qualquer dia vale, então um dia sem marcação é neutro, não falta.
 */
export function dayKind(date: string, info: HistoryDay | undefined, today: string, startDate: string, flexible = false): DayKind {
  if (date < startDate) return 'pre';
  if (date > today) return 'future';
  if (info?.done) return 'done';
  if (date === today) return 'open'; // hoje ainda não acabou: não é falta
  return info?.scheduled && !flexible ? 'miss' : 'off';
}

const KIND_TEXT: Record<DayKind, string> = {
  open: 'hoje, ainda em aberto',
  pre: 'antes do início',
  future: 'ainda não chegou',
  off: 'sem marcação',
  miss: 'programado, não feito',
  done: 'feito',
};

export interface HeatDay {
  date: string;
  kind: DayKind;
  level: Level;
  today: boolean;
  label: string;
}

/** Texto de um dia para dica, leitor de tela e leitura abaixo do mapa. */
export function dayLabel(date: string, kind: DayKind, info: HistoryDay | undefined, flexible = false): string {
  let what = kind === 'off' && !flexible ? 'folga' : KIND_TEXT[kind];
  if (kind === 'done' && info) {
    const extra = [info.value != null && Number.isFinite(info.value) ? `${info.value} min` : '', info.time ? `marcado às ${info.time}` : '', info.note ? `nota: ${info.note}` : '']
      .filter(Boolean)
      .join(', ');
    if (extra) what += `, ${extra}`;
  }
  return `${shortDate(date)}: ${what}`;
}

/**
 * Colunas de semanas (segunda → domingo) de `from` até a semana de `today`, com rótulos de mês na primeira
 * semana de cada mês que já tenha algum dia a partir do início do hábito.
 */
export function heatColumns(
  days: HistoryDay[],
  o: { from: string; today: string; startDate: string; targetMinutes?: number | null; flexible?: boolean },
): { weeks: HeatDay[][]; months: string[] } {
  const by = new Map(days.map((d) => [d.date, d]));
  const first = startOfWeek(o.from);
  const last = startOfWeek(o.today);
  const n = Math.max(1, Math.floor(diffDays(first, last) / 7) + 1);
  const weeks: HeatDay[][] = [];
  const months: string[] = [];
  for (let w = 0; w < n; w++) {
    const ws = addDays(first, w * 7);
    const col: HeatDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = addDays(ws, i);
      const info = by.get(date);
      const kind = dayKind(date, info, o.today, o.startDate, o.flexible);
      col.push({ date, kind, level: kind === 'done' ? dayLevel(info!, o.targetMinutes) : 0, today: date === o.today, label: dayLabel(date, kind, info, o.flexible) });
    }
    weeks.push(col);
  }
  // Rótulo do mês na semana que contém o dia 1 (o mês do domingo muda), ou na primeira coluna que já tenha dia do hábito.
  let labeled = '';
  for (const col of weeks) {
    const end = col[6]!.date;
    const key = end.slice(0, 7);
    months.push(end >= o.startDate && key !== labeled ? monthShort(key) : '');
    if (end >= o.startDate) labeled = key;
  }
  return { weeks, months };
}

/** Resumo do mapa: dias feitos e dias programados (já passados, desde o início) no intervalo. */
export function heatSummary(weeks: HeatDay[][]) {
  const all = weeks.flat();
  const done = all.filter((d) => d.kind === 'done').length;
  const due = done + all.filter((d) => d.kind === 'miss').length;
  return { done, due, percent: pct(done, due) };
}

/** Semanas que o cartão mostra: desde a semana do início até a de hoje, entre 1 e `max`. */
export function cardWeeks(startDate: string, today: string, max = 26): number {
  const n = Math.floor(diffDays(startOfWeek(startDate), startOfWeek(today)) / 7) + 1;
  return Math.max(1, Math.min(max, Number.isFinite(n) ? n : 1));
}

/** Dias de vida do hábito (0 = começou hoje; negativo = começa no futuro). */
export const habitAge = (startDate: string, today: string) => diffDays(startDate, today);

/** Hábito novo: menos de 14 dias. O cartão troca o mapa (quase vazio) pelo estado "Primeiras duas semanas". */
export const NEW_HABIT_DAYS = 14;
export const isNewHabit = (startDate: string, today: string) => habitAge(startDate, today) < NEW_HABIT_DAYS;

/** As duas primeiras semanas do hábito (14 dias desde o início), para o estado de hábito novo. */
export function firstDays(days: HistoryDay[], startDate: string, today: string, flexible = false): HeatDay[] {
  const by = new Map(days.map((d) => [d.date, d]));
  return Array.from({ length: NEW_HABIT_DAYS }, (_, i) => {
    const date = addDays(startDate, i);
    const info = by.get(date);
    const kind = dayKind(date, info, today, startDate, flexible);
    return { date, kind, level: kind === 'done' ? 3 : 0, today: date === today, label: dayLabel(date, kind, info, flexible) } as HeatDay;
  });
}

/** Frase do estado de hábito novo. */
export function newHabitText(startDate: string, today: string, doneCount: number): string {
  const age = habitAge(startDate, today);
  if (age < 0) return `Começa ${shortDate(startDate)}. O mapa começa a acender no primeiro dia.`;
  const left = NEW_HABIT_DAYS - age;
  const head = age === 0 ? 'Começou hoje.' : `${plural(age + 1, 'dia', 'dias')} de hábito, ${plural(doneCount, 'feito', 'feitos')}.`;
  return `${head} O mapa completo aparece em ${plural(left, 'dia', 'dias')}.`;
}

/** Semana atual (seg → dom) do hábito, para a faixa de 7 pontos do cartão. */
export function weekStrip(days: HistoryDay[], today: string, startDate: string, flexible = false): HeatDay[] {
  const by = new Map(days.map((d) => [d.date, d]));
  const ws = startOfWeek(today);
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(ws, i);
    const info = by.get(date);
    const kind = dayKind(date, info, today, startDate, flexible);
    return { date, kind, level: kind === 'done' ? 3 : 0, today: date === today, label: dayLabel(date, kind, info, flexible) } as HeatDay;
  });
}

/** Dias que a folha "Registrar" oferece: hoje e os 6 anteriores, sem passar do início do hábito. */
export function checkinDays(today: string, startDate: string, n = 7): string[] {
  return Array.from({ length: n }, (_, i) => addDays(today, -i)).filter((d) => d >= startDate);
}

/** Rótulo curto de um dia na folha "Registrar". */
export function relativeLabel(date: string, today: string): string {
  const n = diffDays(date, today);
  return n === 0 ? 'Hoje' : n === 1 ? 'Ontem' : shortDate(date);
}

/** Notas mais recentes (dias feitos com nota), da mais nova para a mais antiga. */
export function recentNotes(days: HistoryDay[], limit = 5): { date: string; note: string }[] {
  return days
    .filter((d) => d.done && typeof d.note === 'string' && d.note.trim() !== '')
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, Math.max(0, limit))
    .map((d) => ({ date: d.date, note: d.note!.trim() }));
}

// ------------------------------------------------------------------ semana a semana

export interface WeekCount {
  weekStart: string;
  weekEnd: string;
  done: number;
  target: number;
  percent: number;
}

/** % de uma semana, recalculado e limitado a 0–100 (min(feitos, meta) ÷ meta). Meta 0 → 0. */
export const weekPercent = (w: { done: number; target: number }) => {
  const t = nonNeg(w.target);
  return t > 0 ? Math.min(100, pct(Math.min(nonNeg(w.done), t), t)) : 0;
};

/** Nível 0–4 pela % da semana: 0, < 40, < 70, < 100, 100. */
export function weekLevel(percent: number): Level {
  const p = finite(percent);
  if (p <= 0) return 0;
  return p < 40 ? 1 : p < 70 ? 2 : p < 100 ? 3 : 4;
}

export type WeekCellKind = 'pre' | 'none' | 'open';

export interface WeekCell {
  kind: WeekCellKind;
  level: Level;
  percent: number;
  current: boolean;
  label: string;
}

const weekName = (ws: string, we: string) => `Semana de ${shortDate(ws)} a ${shortDate(we)}`;

/**
 * Célula da comparação semanal. Meta 0 numa semana que termina antes do início do hábito = "antes do início";
 * meta 0 depois disso = "sem meta" (ex.: nenhum dia programado). A semana de hoje fica marcada "em andamento".
 */
export function weekCell(w: WeekCount, o: { startDate?: string; today: string }): WeekCell {
  const current = w.weekStart <= o.today && o.today <= w.weekEnd;
  const name = weekName(w.weekStart, w.weekEnd) + (current ? ' (em andamento)' : '');
  if (!(nonNeg(w.target) > 0)) {
    const pre = !!o.startDate && w.weekEnd < o.startDate;
    return { kind: pre ? 'pre' : 'none', level: 0, percent: 0, current, label: `${name}: ${pre ? 'antes do início' : 'sem meta'}` };
  }
  const p = weekPercent(w);
  return { kind: 'open', level: weekLevel(p), percent: p, current, label: `${name}: ${nonNeg(w.done)} de ${nonNeg(w.target)}, ${p}%` };
}

/**
 * Estado vazio da comparação semanal: sem nenhum check-in no período a grade fica toda apagada e não diz nada.
 * - `'new'`: todos os hábitos começaram dentro do período (conta nova): ainda não há semanas registradas;
 * - `'idle'`: algum hábito é mais antigo que o período, mas não teve check-in nessas semanas;
 * - `null`: há pelo menos um check-in, mostra a grade.
 */
export function weeklyEmptyState(data: { weeks: { weekStart: string }[]; habits: { startDate: string; weeks: { done: number }[] }[] }): 'new' | 'idle' | null {
  if (data.habits.some((h) => h.weeks.some((w) => nonNeg(w.done) > 0))) return null;
  const first = data.weeks[0]?.weekStart;
  return first && data.habits.some((h) => h.startDate < first) ? 'idle' : 'new';
}

/** Rótulos de mês das colunas de semana (na semana que contém o dia 1, ou na primeira coluna). */
export function weekMonths(weeks: { weekStart: string; weekEnd: string }[]): string[] {
  return weeks.map((w, i) => {
    if (i === 0) return monthShort(w.weekEnd.slice(0, 7));
    return w.weekEnd.slice(0, 7) !== weeks[i - 1]!.weekEnd.slice(0, 7) ? monthShort(w.weekEnd.slice(0, 7)) : '';
  });
}

/** Semana atual e anterior do total. `previous` é null quando a semana anterior não tem meta (sem base). */
export function weekCompare(totals: WeekCount[]) {
  const cur = totals[totals.length - 1];
  const prev = totals[totals.length - 2];
  return {
    current: cur ? { percent: weekPercent(cur), target: nonNeg(cur.target) } : null,
    previous: prev && nonNeg(prev.target) > 0 ? { percent: weekPercent(prev) } : null,
  };
}

// ------------------------------------------------------------------ horários dos check-ins

/** Ordem das linhas na tela: segunda a domingo (a API usa 0 = domingo). */
export const HOUR_ROWS = [1, 2, 3, 4, 5, 6, 0] as const;
export const SLOT_NAMES = ['Madrugada', 'Manhã', 'Tarde', 'Noite'] as const;
const DAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Grade limpa 7×24 na ordem da API: valores inválidos ou negativos viram 0; linhas faltando viram zeros. */
export function cleanGrid(grid: unknown): number[][] {
  const g = Array.isArray(grid) ? grid : [];
  return Array.from({ length: 7 }, (_, d) => {
    const row = Array.isArray(g[d]) ? (g[d] as unknown[]) : [];
    return Array.from({ length: 24 }, (_, h) => Math.floor(nonNeg(row[h])));
  });
}

/** Nível 0–4 relativo ao maior valor da grade. */
export const hourLevel = (v: number, max: number): Level => (v <= 0 || max <= 0 ? 0 : (Math.max(1, Math.min(4, Math.ceil((v / max) * 4))) as Level));

/** Soma por faixa do dia (0–5h, 6–11h, 12–17h, 18–23h) e a faixa com mais check-ins (empate: a mais cedo). */
export function slotTotals(grid: number[][]) {
  const g = cleanGrid(grid);
  const totals = [0, 0, 0, 0];
  for (const row of g) row.forEach((v, h) => (totals[h < 6 ? 0 : h < 12 ? 1 : h < 18 ? 2 : 3]! += v));
  const sum = totals.reduce((a, b) => a + b, 0);
  let best = 0;
  for (let i = 1; i < 4; i++) if (totals[i]! > totals[best]!) best = i;
  return { totals, sum, peak: sum > 0 ? { slot: best, name: SLOT_NAMES[best]!, count: totals[best]!, share: pct(totals[best]!, sum) } : null };
}

/** Hora com mais check-ins (empate: a mais cedo, depois o dia mais cedo da semana começando na segunda). */
export function peakHour(grid: number[][]): { weekday: number; hour: number; count: number } | null {
  const g = cleanGrid(grid);
  let best: { weekday: number; hour: number; count: number } | null = null;
  for (let h = 0; h < 24; h++)
    for (const d of HOUR_ROWS) {
      const v = g[d]![h]!;
      if (v > 0 && (!best || v > best.count)) best = { weekday: d, hour: h, count: v };
    }
  return best;
}

export const hourText = (h: number) => `${String(h).padStart(2, '0')}h`;

/** Texto de uma célula da grade de horários. */
export function hourCellLabel(weekday: number, hour: number, count: number): string {
  const day = DAY_NAMES[weekday] ?? '';
  const when = `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${hourText(hour)}–${hourText((hour + 1) % 24)}`;
  return `${when}: ${count === 0 ? 'nenhum check-in' : plural(count, 'check-in', 'check-ins')}`;
}

/** Legenda de cobertura: quantos check-ins têm hora (marcações feitas depois do dia não têm). */
export function coverageText(total: number, withTime: number): string {
  const t = Math.floor(nonNeg(total));
  const w = Math.min(t, Math.floor(nonNeg(withTime)));
  if (t === 0) return 'Nenhum check-in no período.';
  if (w === t) return `${plural(t, 'check-in', 'check-ins')}, todos com horário.`;
  return `${w} de ${plural(t, 'check-in', 'check-ins')} com horário. Os marcados depois do dia ficam fora do mapa.`;
}
