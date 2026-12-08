import type { FinanceSummary, Goal } from '../api/types';
import { monthName, moneyRound, plural } from './format';

/* Cálculos puros da tela Finanças (etapa 4 da reformulação "Vidro calmo").
   Especificação: docs/design/reformulacao-visual.md §13. Sem React: testado em finance-calc.test.ts. */

// --------------------------------------------------------------------- faixa KPI

export type KpiTone = 'neutral' | 'sky' | 'coral' | 'lemon';

export interface KpiTile {
  key: 'balance' | 'income' | 'expense' | 'reserve';
  label: string;
  /** Valor já formatado (o que o leitor de tela e o tile sem animação mostram). */
  value: string;
  /** Centavos para o count-up; null quando o número não é dinheiro (reserva em meses). */
  cents: number | null;
  /** Sinal só no saldo: positivo em verde, negativo em vermelho. */
  sign: 'pos' | 'neg' | null;
  secondary: string;
  tone: KpiTone;
}

/** "3 meses", "1 mês", "2,5 meses", "— meses" (sem gasto médio para calcular). */
export function monthsText(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '— meses';
  const v = Math.round(n * 10) / 10;
  return `${v.toLocaleString('pt-BR')} ${v === 1 ? 'mês' : 'meses'}`;
}

export function kpiTiles(s: FinanceSummary): KpiTile[] {
  const spent = s.month.categories.filter((c) => c.spentCents > 0).sort((a, b) => b.spentCents - a.spentCents);
  const nAcc = s.accounts.filter((a) => !a.archived).length;
  return [
    {
      key: 'balance',
      label: 'Saldo total',
      value: moneyRound(s.totalBalanceCents),
      cents: s.totalBalanceCents,
      sign: s.totalBalanceCents < 0 ? 'neg' : s.totalBalanceCents > 0 ? 'pos' : null,
      secondary: nAcc ? `em ${plural(nAcc, 'conta', 'contas')}` : 'nenhuma conta cadastrada',
      tone: 'neutral',
    },
    {
      key: 'income',
      label: 'Entradas do mês',
      value: moneyRound(s.month.incomeCents),
      cents: s.month.incomeCents,
      sign: null,
      secondary: s.month.savingsRate !== null ? `poupou ${s.month.savingsRate}%` : 'sem entradas ainda',
      tone: 'sky',
    },
    {
      key: 'expense',
      label: 'Saídas do mês',
      value: moneyRound(s.month.expenseCents),
      cents: s.month.expenseCents,
      sign: null,
      secondary: spent[0] ? `mais em ${spent[0].category}` : 'sem gastos ainda',
      tone: 'coral',
    },
    {
      key: 'reserve',
      label: 'Reserva',
      value: monthsText(s.reserve.coverageMonths),
      cents: null,
      sign: null,
      secondary: `${moneyRound(s.reserve.reserveCents)} guardados`,
      tone: 'lemon',
    },
  ];
}

// --------------------------------------------------------------------- fluxo de caixa

export interface CashflowMonth {
  month: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

export interface CashflowBar extends CashflowMonth {
  /** Rótulo curto do eixo X ("dez"). */
  label: string;
  /** Altura das barras em % do topo do eixo (0–100). */
  inPct: number;
  outPct: number;
  /** Mês sem nenhum lançamento. */
  empty: boolean;
  /** Texto completo (lente, aria-live, tabela). */
  describe: string;
}

/** Passo "redondo" (1, 2, 5 × 10ⁿ) para o eixo Y. */
export function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** Eixo Y com 4 marcas acima do zero: [0, passo, 2·passo, 3·passo, topo]. Sem movimento: topo 100 reais. */
export function cashflowAxis(data: CashflowMonth[]): { top: number; ticks: number[] } {
  const max = Math.max(0, ...data.flatMap((d) => [d.incomeCents, d.expenseCents]).filter(Number.isFinite));
  const step = niceStep((max || 10_000) / 4);
  const top = step * 4 >= max ? step * 4 : Math.ceil(max / step) * step;
  const n = Math.round(top / step);
  return { top, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
}

export function cashflowBars(data: CashflowMonth[], top = cashflowAxis(data).top): CashflowBar[] {
  const pct = (v: number) => (top > 0 && v > 0 ? Math.min(100, (v / top) * 100) : 0);
  return data.map((d) => {
    const label = monthName(d.month).slice(0, 3);
    const empty = !d.incomeCents && !d.expenseCents;
    return {
      ...d,
      label,
      inPct: pct(d.incomeCents),
      outPct: pct(d.expenseCents),
      empty,
      describe: empty
        ? `${capitalize(monthName(d.month))}: sem lançamentos`
        : `${capitalize(monthName(d.month))}: entradas ${moneyRound(d.incomeCents)}, saídas ${moneyRound(d.expenseCents)}, saldo ${moneyRound(d.netCents)}`,
    };
  });
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// --------------------------------------------------------------------- metas

export interface GoalMeter {
  /** 0–100, inteiro. */
  percent: number;
  /** Meses até o prazo; null sem prazo ou já concluída. */
  monthsLeft: number | null;
  /** Aporte mensal necessário para chegar no prazo; null sem prazo ou já concluída. */
  monthlyNeeded: number | null;
}

export function goalProgress(goal: Pick<Goal, 'progress'>): GoalMeter {
  const p = goal.progress;
  const done = p.status === 'completed' || p.remainingCents <= 0;
  const raw = Number.isFinite(p.percent) ? p.percent : 0;
  return {
    percent: done ? 100 : Math.max(0, Math.min(99, Math.floor(raw))),
    monthsLeft: done || p.monthsLeft === null ? null : Math.max(0, p.monthsLeft),
    monthlyNeeded: done || p.requiredMonthlyCents === null ? null : Math.max(0, p.requiredMonthlyCents),
  };
}

/** Texto auxiliar sob o medidor da meta. */
export function goalMeterText(m: GoalMeter): string {
  if (m.percent >= 100) return 'Meta alcançada';
  if (m.monthsLeft === null) return 'Sem prazo definido';
  if (m.monthsLeft === 0) return 'Prazo neste mês';
  const per = m.monthlyNeeded ? ` · ${moneyRound(m.monthlyNeeded)}/mês` : '';
  return `${m.monthsLeft === 1 ? 'Falta 1 mês' : `Faltam ${m.monthsLeft} meses`}${per}`;
}
