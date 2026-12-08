import { addMonths, diffDays } from '../../lib/dates.js';

/** Cálculos financeiros puros. Todos os valores monetários são inteiros em centavos. */

export interface GoalLike {
  targetCents: number;
  deadline: string | null;
  createdAt: string;
}

export interface Contribution {
  amountCents: number;
  date: string;
}

export type GoalStatus = 'completed' | 'on_track' | 'behind' | 'overdue' | 'no_deadline';

export interface GoalProgress {
  savedCents: number;
  remainingCents: number;
  percent: number;
  monthsLeft: number | null;
  requiredMonthlyCents: number | null;
  avgMonthlyCents: number;
  projectedCompletion: string | null;
  status: GoalStatus;
}

/** Meses (fracionados para cima) entre duas datas, mínimo 1. */
export function monthsBetween(from: string, to: string): number {
  return Math.max(1, Math.ceil(diffDays(from, to) / 30.4375));
}

export function goalProgress(goal: GoalLike, contributions: Contribution[], today: string): GoalProgress {
  const savedCents = contributions.reduce((a, c) => a + c.amountCents, 0);
  const remainingCents = Math.max(0, goal.targetCents - savedCents);
  const percent = Math.min(100, Math.round((savedCents / goal.targetCents) * 1000) / 10);

  // Média mensal dos aportes nos últimos 3 meses (ou desde a criação, se mais recente)
  const windowStart = addMonths(today, -3);
  const start = goal.createdAt.slice(0, 10) > windowStart ? goal.createdAt.slice(0, 10) : windowStart;
  const recent = contributions.filter((c) => c.date >= start && c.date <= today).reduce((a, c) => a + c.amountCents, 0);
  const avgMonthlyCents = Math.max(0, Math.round(recent / monthsBetween(start, today)));

  const projectedCompletion =
    remainingCents === 0 ? today : avgMonthlyCents > 0 ? addMonths(today, Math.ceil(remainingCents / avgMonthlyCents)) : null;

  if (remainingCents === 0) {
    return { savedCents, remainingCents, percent, monthsLeft: 0, requiredMonthlyCents: 0, avgMonthlyCents, projectedCompletion, status: 'completed' };
  }
  if (!goal.deadline) {
    return { savedCents, remainingCents, percent, monthsLeft: null, requiredMonthlyCents: null, avgMonthlyCents, projectedCompletion, status: 'no_deadline' };
  }
  if (goal.deadline < today) {
    return { savedCents, remainingCents, percent, monthsLeft: 0, requiredMonthlyCents: remainingCents, avgMonthlyCents, projectedCompletion, status: 'overdue' };
  }
  const monthsLeft = monthsBetween(today, goal.deadline);
  const requiredMonthlyCents = Math.ceil(remainingCents / monthsLeft);
  const status: GoalStatus = projectedCompletion && projectedCompletion <= goal.deadline ? 'on_track' : 'behind';
  return { savedCents, remainingCents, percent, monthsLeft, requiredMonthlyCents, avgMonthlyCents, projectedCompletion, status };
}

export interface EmergencyReserve {
  reserveCents: number;
  avgMonthlyExpenseCents: number;
  coverageMonths: number | null;
  recommendedCents: number;
  /** 6 meses de despesas é a recomendação padrão */
  recommendedMonths: number;
  percentOfRecommended: number | null;
}

export function emergencyReserve(reserveCents: number, avgMonthlyExpenseCents: number, recommendedMonths = 6): EmergencyReserve {
  const recommendedCents = avgMonthlyExpenseCents * recommendedMonths;
  return {
    reserveCents,
    avgMonthlyExpenseCents,
    coverageMonths: avgMonthlyExpenseCents > 0 ? Math.round((reserveCents / avgMonthlyExpenseCents) * 10) / 10 : null,
    recommendedCents,
    recommendedMonths,
    percentOfRecommended: recommendedCents > 0 ? Math.min(100, Math.round((reserveCents / recommendedCents) * 100)) : null,
  };
}

export interface SimulationInput {
  initialCents: number;
  monthlyCents: number;
  annualRatePercent: number;
  months?: number;
  targetCents?: number;
}

export interface SimulationResult {
  monthsToTarget: number | null;
  finalCents: number;
  totalContributedCents: number;
  totalInterestCents: number;
  timeline: { month: number; balanceCents: number; contributedCents: number }[];
}

/** Juros compostos mensais com aporte no fim de cada mês. Limite de 50 anos. */
export function simulateSavings(input: SimulationInput): SimulationResult {
  const monthlyRate = Math.pow(1 + input.annualRatePercent / 100, 1 / 12) - 1;
  const horizon = input.months ?? 600;
  let balance = input.initialCents;
  let contributed = input.initialCents;
  let monthsToTarget: number | null = input.targetCents !== undefined && balance >= input.targetCents ? 0 : null;
  const timeline: SimulationResult['timeline'] = [];
  for (let m = 1; m <= horizon; m++) {
    balance = balance * (1 + monthlyRate) + input.monthlyCents;
    contributed += input.monthlyCents;
    timeline.push({ month: m, balanceCents: Math.round(balance), contributedCents: contributed });
    if (monthsToTarget === null && input.targetCents !== undefined && balance >= input.targetCents) {
      monthsToTarget = m;
      if (input.months === undefined) break;
    }
  }
  const finalCents = Math.round(balance);
  return {
    monthsToTarget,
    finalCents,
    totalContributedCents: contributed,
    totalInterestCents: finalCents - contributed,
    // timeline enxuta: no máximo ~120 pontos
    timeline: timeline.filter((_, i) => timeline.length <= 120 || i % Math.ceil(timeline.length / 120) === 0 || i === timeline.length - 1),
  };
}
