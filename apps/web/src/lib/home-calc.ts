/**
 * Cálculos puros do Início (tiles KPI, índice do dia, mapa de calor e donut).
 * Regras de "sem base" (BUG-QA-L5): quando não há com o que comparar, a função devolve `null` e o selo some.
 * Especificação: docs/design/reformulacao-visual.md §3–§4.
 */
import type { DeltaInfo } from '../components/home/kpi';
import type { HeatCell, MonthPoint, Slice } from '../components/home/charts';
import { addDays, addMonths, monthName, moneyRound, weekdayOf } from './format';

/** Porcentagem inteira; base 0 (ou inválida) vira 0, nunca NaN/Infinity. */
export const pct = (a: number, b: number) => (b > 0 && Number.isFinite(a) ? Math.round((a / b) * 100) : 0);

// ------------------------------------------------------------------ Agenda de hoje

/**
 * Hoje vs. ontem. **Sem base** (null): ontem desconhecido (dados ainda não chegaram) ou ontem sem nenhum compromisso.
 * Tom sempre neutro: mais ou menos compromissos não é bom nem ruim.
 */
export function countDelta(today: number, yesterday: number | null | undefined): DeltaInfo | null {
  if (yesterday == null || !Number.isFinite(yesterday) || yesterday <= 0) return null;
  const diff = today - yesterday;
  if (diff === 0) return { dir: 'flat', tone: 'neutral', text: 'igual a ontem', sr: 'mesmo número de ontem' };
  return {
    dir: diff > 0 ? 'up' : 'down',
    tone: 'neutral',
    text: `${diff > 0 ? '+' : '−'}${Math.abs(diff)} vs ontem`,
    sr: `${Math.abs(diff)} ${diff > 0 ? 'a mais' : 'a menos'} que ontem`,
  };
}

/** Itens da agenda por dia nos 7 dias que terminam em `today` (índice 6 = hoje, 5 = ontem). */
export function perDayCounts(list: { date: string }[], today: string, days = 7): number[] {
  const keys = Array.from({ length: days }, (_, i) => addDays(today, i - (days - 1)));
  return keys.map((k) => list.filter((o) => o.date === k).length);
}

// ------------------------------------------------------------------ Hábitos na semana

/** Fração da semana (seg→dom) já alcançada em `today`, em %: seg = 14, dom = 100. */
export const weekPace = (today: string) => Math.round(((((weekdayOf(today) + 6) % 7) + 1) / 7) * 100);

/**
 * Ritmo esperado dos hábitos até hoje, em %: Σ esperado ÷ Σ metas, contando só os dias programados de cada hábito
 * (seg a sex, na terça = 40%, não 29%). Sem o campo `expected` (API antiga), cai nos dias corridos (`weekPace`).
 */
export function habitsPace(list: { target: number; expected?: number }[], today: string): number {
  const withGoal = list.filter((h) => h.target > 0);
  const target = withGoal.reduce((a, h) => a + h.target, 0);
  if (!target || withGoal.some((h) => typeof h.expected !== 'number')) return weekPace(today);
  return Math.round((withGoal.reduce((a, h) => a + Math.min(h.expected!, h.target), 0) / target) * 100);
}

/** % feito vs. ritmo esperado. **Sem base** (null): nenhum hábito com meta na semana. */
export function paceDelta(value: number, pace: number, target: number): DeltaInfo | null {
  if (!(target > 0)) return null;
  const pts = Math.round(value - pace);
  if (pts === 0) return { dir: 'flat', tone: 'good', text: 'no ritmo', sr: 'exatamente no ritmo esperado da semana' };
  return {
    dir: pts > 0 ? 'up' : 'down',
    tone: pts > 0 ? 'good' : 'bad',
    text: `${pts > 0 ? '+' : '−'}${Math.abs(pts)} pts`,
    sr: `${Math.abs(pts)} pontos ${pts > 0 ? 'acima' : 'abaixo'} do ritmo esperado para hoje (${pace}%)`,
  };
}

/** Σ min(feitos, meta) ÷ Σ metas, em %. */
export function habitsWeek(list: { done: number; target: number }[]) {
  const target = list.reduce((a, h) => a + Math.max(0, h.target), 0);
  const done = list.reduce((a, h) => a + Math.min(Math.max(0, h.done), Math.max(0, h.target)), 0);
  return { target, percent: pct(done, target) };
}

// ------------------------------------------------------------------ Saldo e gastos do mês

/**
 * Mês anterior a `currentMonth` ("YYYY-MM") dentro da série do fluxo de caixa, ou null se ele não está na série.
 * Procura pelo mês (não pela posição), para não comparar com o mês errado.
 */
export function previousMonth(series: MonthPoint[] | undefined, currentMonth: string): MonthPoint | null {
  if (!series?.length) return null;
  const prev = addMonths(`${currentMonth.slice(0, 7)}-01`, -1).slice(0, 7);
  return series.find((m) => m.month.slice(0, 7) === prev) ?? null;
}

/** Mês sem nenhum lançamento (entradas e saídas zeradas). */
const emptyMonth = (m: MonthPoint) => !m.incomeCents && !m.expenseCents;

/**
 * Variação de dinheiro mês atual vs. mês anterior. `higherIsBetter`: saldo sim, gastos não.
 * Retorna null quando `prev` é null (base ausente).
 */
export function moneyDelta(cur: number, prev: number | null, prevMonth: string, higherIsBetter: boolean): DeltaInfo | null {
  if (prev == null || !Number.isFinite(prev) || !Number.isFinite(cur)) return null;
  const diff = cur - prev;
  const name = monthName(prevMonth).split(' de ')[0];
  const p = prev !== 0 ? Math.round((Math.abs(diff) / Math.abs(prev)) * 100) : null;
  if (diff === 0 || p === 0) return { dir: 'flat', tone: 'neutral', text: `≈ ${name}`, sr: `praticamente igual a ${name}` };
  const good = higherIsBetter ? diff > 0 : diff < 0;
  const amount = p === null ? moneyRound(Math.abs(diff)) : p > 999 ? '>999%' : `${p}%`;
  return {
    dir: diff > 0 ? 'up' : 'down',
    tone: good ? 'good' : 'bad',
    text: `${diff > 0 ? '+' : '−'}${amount}`,
    sr: `${amount} ${diff > 0 ? 'acima' : 'abaixo'} de ${name}`,
  };
}

/**
 * Selo do tile "Saldo do mês". **Sem base** (null): mês anterior fora da série ou sem nenhum lançamento.
 * Mês anterior com movimento mas saldo exatamente 0: a variação aparece em reais (não há % sobre zero).
 */
export function netDelta(curNet: number, prev: MonthPoint | null): DeltaInfo | null {
  if (!prev || emptyMonth(prev)) return null;
  return moneyDelta(curNet, prev.netCents, prev.month, true);
}

/** Selo do tile "Gastos do mês". **Sem base** (null): mês anterior fora da série ou sem saídas. */
export function expenseDelta(curExpense: number, prev: MonthPoint | null): DeltaInfo | null {
  if (!prev || !(prev.expenseCents > 0)) return null;
  return moneyDelta(curExpense, prev.expenseCents, prev.month, false);
}

// ------------------------------------------------------------------ Índice do dia

interface TodayOcc {
  kind: string;
  habitId?: string | null;
  completed?: boolean;
}

/**
 * Concluídos ÷ concluíveis de hoje: hábitos agendados hoje + itens da agenda que se concluem
 * (tudo menos "evento"; ocorrências de hábito contam pelo próprio hábito).
 */
export function dayIndex(today: TodayOcc[], habits: { scheduled: boolean; done: boolean }[]) {
  const actionable = today.filter((o) => o.kind !== 'event' && !o.habitId);
  const scheduled = habits.filter((h) => h.scheduled);
  const total = actionable.length + scheduled.length;
  const done = actionable.filter((o) => o.completed).length + scheduled.filter((h) => h.done).length;
  return {
    total,
    done,
    score: pct(done, total),
    habitsLeft: scheduled.filter((h) => !h.done).length,
    tasksLeft: actionable.filter((o) => !o.completed).length,
  };
}

// ------------------------------------------------------------------ Ritmo da agenda (mapa de calor)

/** Intervalo da consulta: `weeks` semanas que terminam hoje (4 semanas = hoje−27 … hoje). */
export const heatRange = (today: string, weeks: number) => ({ from: addDays(today, -(weeks * 7 - 1)), to: today });

/** Faixa do dia pela hora de início: 0–5h madrugada, 6–11h manhã, 12–17h tarde, 18–23h noite. */
export function slotOf(startTime: string): number | null {
  const h = Number(startTime.slice(0, 2));
  if (!Number.isInteger(h) || h < 0 || h > 23) return null;
  return h < 6 ? 0 : h < 12 ? 1 : h < 18 ? 2 : 3;
}

interface HeatOcc {
  date: string;
  startTime?: string | null;
  allDay?: boolean;
  completed?: boolean;
}

/**
 * Grade 4 faixas × 7 dias (seg→dom). Ignora itens de dia inteiro, sem horário ou fora de [from, to]
 * (quando o intervalo é informado).
 */
export function heatGrid(list: HeatOcc[], range?: { from: string; to: string }): HeatCell[][] {
  const grid = Array.from({ length: 4 }, () => Array.from({ length: 7 }, () => ({ total: 0, done: 0 })));
  for (const o of list) {
    if (o.allDay || !o.startTime) continue;
    if (range && (o.date < range.from || o.date > range.to)) continue;
    const slot = slotOf(o.startTime);
    if (slot === null) continue;
    const cell = grid[slot]![(weekdayOf(o.date) + 6) % 7]!;
    cell.total++;
    if (o.completed) cell.done++;
  }
  return grid;
}

// ------------------------------------------------------------------ Gastos por categoria (donut)

/** Até 6 categorias aparecem inteiras; com mais, as 5 maiores + "Outras" com a soma do resto. Ignora valores ≤ 0. */
export function topSlices(list: Slice[]): Slice[] {
  const sorted = list.filter((s) => s.cents > 0 && Number.isFinite(s.cents)).sort((a, b) => b.cents - a.cents);
  if (sorted.length <= 6) return sorted;
  const rest = sorted.slice(5).reduce((a, s) => a + s.cents, 0);
  return [...sorted.slice(0, 5), { label: 'Outras', cents: rest }];
}
