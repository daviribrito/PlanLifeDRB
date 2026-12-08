import { describe, expect, it } from 'vitest';
import type { FinanceSummary, Goal, GoalProgress } from '../api/types';
import { cashflowAxis, cashflowBars, goalMeterText, goalProgress, kpiTiles, monthsText, niceStep } from './finance-calc';
import { moneyRound } from './format';

const summary = (over: { total?: number; income?: number; expense?: number; rate?: number | null; coverage?: number | null; reserve?: number; cats?: [string, number][]; accounts?: number } = {}): FinanceSummary => ({
  totalBalanceCents: over.total ?? 150_000,
  accounts: Array.from({ length: over.accounts ?? 2 }, (_, i) => ({ id: `a${i}`, name: `Conta ${i}`, type: 'checking' as const, initialBalanceCents: 0, balanceCents: 0, archived: false })),
  month: {
    month: '2026-12',
    incomeCents: over.income ?? 500_000,
    expenseCents: over.expense ?? 320_000,
    netCents: (over.income ?? 500_000) - (over.expense ?? 320_000),
    savingsRate: over.rate === undefined ? 36 : over.rate,
    categories: (over.cats ?? [['Moradia', 200_000], ['Lazer', 120_000]]).map(([category, spentCents]) => ({ category, spentCents, limitCents: null, percentUsed: null, status: 'no_budget' as const })),
  },
  reserve: {
    reserveCents: over.reserve ?? 900_000,
    avgMonthlyExpenseCents: 300_000,
    coverageMonths: over.coverage === undefined ? 3 : over.coverage,
    recommendedCents: 1_800_000,
    recommendedMonths: 6,
    percentOfRecommended: 50,
  },
  goals: [],
  alerts: { budgetsOver: [], budgetsWarning: [], goalsBehind: [] },
});

const progress = (over: Partial<GoalProgress> = {}): Pick<Goal, 'progress'> => ({
  progress: {
    savedCents: 50_000,
    remainingCents: 150_000,
    percent: 25,
    monthsLeft: 6,
    requiredMonthlyCents: 25_000,
    avgMonthlyCents: 10_000,
    projectedCompletion: null,
    status: 'on_track',
    ...over,
  },
});

describe('kpiTiles', () => {
  it('monta os 4 tiles na ordem saldo, entradas, saídas, reserva com os tons certos', () => {
    const t = kpiTiles(summary());
    expect(t.map((x) => x.key)).toEqual(['balance', 'income', 'expense', 'reserve']);
    expect(t.map((x) => x.tone)).toEqual(['neutral', 'sky', 'coral', 'lemon']);
    expect(t[0]!.value).toBe(moneyRound(150_000));
    expect(t[0]!.sign).toBe('pos');
    expect(t[0]!.secondary).toBe('em 2 contas');
    expect(t[1]!.secondary).toBe('poupou 36%');
    expect(t[2]!.secondary).toBe('mais em Moradia');
    expect(t[3]!.value).toBe('3 meses');
    expect(t[3]!.cents).toBeNull();
    expect(t[3]!.secondary).toBe(`${moneyRound(900_000)} guardados`);
  });

  it('saldo negativo fica com sinal "neg"; zero não tem sinal', () => {
    expect(kpiTiles(summary({ total: -45_000 }))[0]!.sign).toBe('neg');
    expect(kpiTiles(summary({ total: -45_000 }))[0]!.value).toBe(moneyRound(-45_000));
    expect(kpiTiles(summary({ total: 0 }))[0]!.sign).toBeNull();
  });

  it('reserva sem gasto médio (coverage null) mostra "— meses" e ainda o valor guardado', () => {
    const r = kpiTiles(summary({ coverage: null, reserve: 0 }))[3]!;
    expect(r.value).toBe('— meses');
    expect(r.secondary).toBe(`${moneyRound(0)} guardados`);
  });

  it('mês vazio e sem contas: legendas explicam o motivo', () => {
    const t = kpiTiles(summary({ income: 0, expense: 0, rate: null, cats: [], accounts: 0 }));
    expect(t[0]!.secondary).toBe('nenhuma conta cadastrada');
    expect(t[1]!.secondary).toBe('sem entradas ainda');
    expect(t[2]!.secondary).toBe('sem gastos ainda');
  });

  it('"mais em" ignora categoria só com limite (gasto 0) e escolhe a maior', () => {
    const t = kpiTiles(summary({ cats: [['Lazer', 0], ['Mercado', 10_000], ['Saúde', 30_000]] }));
    expect(t[2]!.secondary).toBe('mais em Saúde');
  });
});

describe('monthsText', () => {
  it('singular, decimal e nulo', () => {
    expect(monthsText(1)).toBe('1 mês');
    expect(monthsText(2.54)).toBe('2,5 meses');
    expect(monthsText(0)).toBe('0 meses');
    expect(monthsText(null)).toBe('— meses');
    expect(monthsText(Number.NaN)).toBe('— meses');
  });
});

describe('cashflowAxis / cashflowBars', () => {
  const data = [
    { month: '2026-07', incomeCents: 400_000, expenseCents: 300_000, netCents: 100_000 },
    { month: '2026-08', incomeCents: 0, expenseCents: 0, netCents: 0 },
    { month: '2026-09', incomeCents: 500_000, expenseCents: 620_000, netCents: -120_000 },
  ];

  it('passo redondo 1·2·5', () => {
    expect(niceStep(130)).toBe(200);
    expect(niceStep(400)).toBe(500);
    expect(niceStep(155_000)).toBe(200_000);
    expect(niceStep(0)).toBe(1);
  });

  it('eixo com 4 marcas acima do zero e topo ≥ maior valor', () => {
    const a = cashflowAxis(data);
    expect(a.ticks).toHaveLength(5);
    expect(a.ticks[0]).toBe(0);
    expect(a.top).toBeGreaterThanOrEqual(620_000);
    expect(a.top).toBe(a.ticks[4]);
  });

  it('mês sem movimento: barras zeradas, marcado como vazio e descrito assim', () => {
    const b = cashflowBars(data);
    expect(b[1]!.empty).toBe(true);
    expect(b[1]!.inPct).toBe(0);
    expect(b[1]!.outPct).toBe(0);
    expect(b[1]!.describe).toBe('Agosto de 2026: sem lançamentos');
  });

  it('percentuais relativos ao topo do eixo e rótulo de 3 letras', () => {
    const { top } = cashflowAxis(data);
    const b = cashflowBars(data);
    expect(b[2]!.outPct).toBeCloseTo((620_000 / top) * 100);
    expect(b[0]!.label).toBe('jul');
    expect(b[2]!.describe).toContain('saldo');
  });

  it('6 meses todos vazios não divide por zero', () => {
    const empty = Array.from({ length: 6 }, (_, i) => ({ month: `2026-0${i + 1}`, incomeCents: 0, expenseCents: 0, netCents: 0 }));
    const a = cashflowAxis(empty);
    expect(a.top).toBeGreaterThan(0);
    expect(cashflowBars(empty).every((x) => x.empty && x.inPct === 0 && x.outPct === 0)).toBe(true);
  });
});

describe('goalProgress', () => {
  it('meta em andamento com prazo', () => {
    expect(goalProgress(progress())).toEqual({ percent: 25, monthsLeft: 6, monthlyNeeded: 25_000 });
    expect(goalMeterText(goalProgress(progress()))).toBe(`Faltam 6 meses · ${moneyRound(25_000)}/mês`);
  });

  it('meta sem prazo: sem meses e sem aporte necessário', () => {
    const m = goalProgress(progress({ monthsLeft: null, requiredMonthlyCents: null, status: 'no_deadline' }));
    expect(m.monthsLeft).toBeNull();
    expect(m.monthlyNeeded).toBeNull();
    expect(goalMeterText(m)).toBe('Sem prazo definido');
  });

  it('meta já concluída: 100% e nada a cumprir, mesmo com percent > 100', () => {
    const m = goalProgress(progress({ status: 'completed', percent: 130, remainingCents: 0, monthsLeft: 2, requiredMonthlyCents: 0 }));
    expect(m).toEqual({ percent: 100, monthsLeft: null, monthlyNeeded: null });
    expect(goalMeterText(m)).toBe('Meta alcançada');
  });

  it('não mostra 100% antes de concluir e limita valores inválidos', () => {
    expect(goalProgress(progress({ percent: 99.7 })).percent).toBe(99);
    expect(goalProgress(progress({ percent: -5 })).percent).toBe(0);
    expect(goalProgress(progress({ percent: Number.NaN })).percent).toBe(0);
  });

  it('prazo vencido ou neste mês e singular', () => {
    expect(goalMeterText(goalProgress(progress({ monthsLeft: 0, status: 'overdue' })))).toBe('Prazo neste mês');
    expect(goalMeterText(goalProgress(progress({ monthsLeft: 1, requiredMonthlyCents: null })))).toBe('Falta 1 mês');
  });
});
