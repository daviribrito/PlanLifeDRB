import { afterEach, describe, expect, it } from 'vitest';
import { emergencyReserve, goalProgress, simulateSavings } from '../src/modules/finance/finance-calc.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

describe('finance-calc (puro)', () => {
  it('progresso de meta com prazo: aporte necessário e status', () => {
    const goal = { targetCents: 1_200_000, deadline: '2027-12-01', createdAt: '2026-09-01T00:00:00Z' };
    const p = goalProgress(goal, [{ amountCents: 100_000, date: '2026-10-01' }, { amountCents: 100_000, date: '2026-11-01' }], '2026-12-01');
    expect(p.savedCents).toBe(200_000);
    expect(p.remainingCents).toBe(1_000_000);
    expect(p.monthsLeft).toBe(12);
    expect(p.requiredMonthlyCents).toBe(83_334);
    // ritmo médio ~66.666/mês → faltariam 15 meses, passa do prazo
    expect(p.avgMonthlyCents).toBe(66_667);
    expect(p.status).toBe('behind');
    const faster = goalProgress(goal, [{ amountCents: 200_000, date: '2026-10-01' }, { amountCents: 200_000, date: '2026-11-01' }], '2026-12-01');
    expect(faster.status).toBe('on_track');
  });

  it('marca atrasada quando o ritmo não alcança o prazo', () => {
    const goal = { targetCents: 1_000_000, deadline: '2027-03-01', createdAt: '2026-11-01T00:00:00Z' };
    const p = goalProgress(goal, [{ amountCents: 10_000, date: '2026-11-15' }], '2026-12-01');
    expect(p.status).toBe('behind');
    const done = goalProgress(goal, [{ amountCents: 1_000_000, date: '2026-11-15' }], '2026-12-01');
    expect(done.status).toBe('completed');
    expect(done.percent).toBe(100);
  });

  it('reserva de emergência em meses de cobertura', () => {
    const r = emergencyReserve(1_500_000, 500_000);
    expect(r.coverageMonths).toBe(3);
    expect(r.recommendedCents).toBe(3_000_000);
    expect(r.percentOfRecommended).toBe(50);
  });

  it('simulação com juros compostos', () => {
    const noInterest = simulateSavings({ initialCents: 0, monthlyCents: 100_000, annualRatePercent: 0, targetCents: 1_000_000 });
    expect(noInterest.monthsToTarget).toBe(10);
    const withInterest = simulateSavings({ initialCents: 0, monthlyCents: 100_000, annualRatePercent: 12, months: 12 });
    expect(withInterest.finalCents).toBeGreaterThan(1_200_000);
    expect(withInterest.totalInterestCents).toBeGreaterThan(0);
    expect(withInterest.timeline).toHaveLength(12);
  });
});

describe('finanças (API)', () => {
  it('contas com saldo calculado a partir dos lançamentos', async () => {
    t = await createTestApp();
    const acc = (await t.req({ method: 'POST', url: '/api/finance/accounts', payload: { name: 'Nubank', type: 'checking', initialBalanceCents: 100_000 } })).json();
    await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'income', amountCents: 500_000, category: 'Salário', date: '2026-12-01', accountId: acc.id } });
    await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: 150_000, category: 'Moradia', date: '2026-12-01', accountId: acc.id } });
    const accounts = (await t.req({ method: 'GET', url: '/api/finance/accounts' })).json();
    expect(accounts[0].balanceCents).toBe(450_000);
  });

  it('valida valores (centavos inteiros e positivos)', async () => {
    t = await createTestApp();
    for (const amountCents of [10.5, -100, 0]) {
      const res = await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents, category: 'X', date: '2026-12-01' } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('CRUD e filtros de lançamentos', async () => {
    t = await createTestApp();
    const tx = (await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: 5_000, category: 'Lazer', date: '2026-11-20' } })).json();
    await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: 9_000, category: 'Alimentação', date: '2026-12-01' } });
    const filtered = (await t.req({ method: 'GET', url: '/api/finance/transactions?from=2026-12-01' })).json();
    expect(filtered).toHaveLength(1);
    const upd = (await t.req({ method: 'PATCH', url: `/api/finance/transactions/${tx.id}`, payload: { amountCents: 6_000 } })).json();
    expect(upd.amountCents).toBe(6_000);
    expect((await t.req({ method: 'DELETE', url: `/api/finance/transactions/${tx.id}` })).statusCode).toBe(204);
  });

  it('metas: aportes, retirada e validação de saldo', async () => {
    t = await createTestApp();
    const goal = (
      await t.req({ method: 'POST', url: '/api/finance/goals', payload: { name: 'Notebook novo', kind: 'purchase', targetCents: 800_000, deadline: '2027-06-01', initialCents: 100_000 } })
    ).json();
    expect(goal.progress.savedCents).toBe(100_000);

    const after = (await t.req({ method: 'POST', url: `/api/finance/goals/${goal.id}/contributions`, payload: { amountCents: 200_000 } })).json();
    expect(after.progress.savedCents).toBe(300_000);
    expect(after.contributions).toHaveLength(2);

    const tooMuch = await t.req({ method: 'POST', url: `/api/finance/goals/${goal.id}/contributions`, payload: { amountCents: -400_000 } });
    expect(tooMuch.statusCode).toBe(400);

    const removed = (await t.req({ method: 'DELETE', url: `/api/finance/goals/${goal.id}/contributions/${after.contributions[0].id}` })).json();
    expect(removed.progress.savedCents).toBe(100_000);
  });

  it('orçamento por categoria com alertas e cópia para o mês seguinte', async () => {
    t = await createTestApp();
    await t.req({ method: 'PUT', url: '/api/finance/budgets', payload: { month: '2026-12', category: 'Lazer', limitCents: 50_000 } });
    await t.req({ method: 'PUT', url: '/api/finance/budgets', payload: { month: '2026-12', category: 'Alimentação', limitCents: 100_000 } });
    await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: 60_000, category: 'Lazer', date: '2026-12-01' } });
    await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: 85_000, category: 'Alimentação', date: '2026-12-01' } });

    const rep = (await t.req({ method: 'GET', url: '/api/finance/reports/month?month=2026-12' })).json();
    const lazer = rep.categories.find((c: { category: string }) => c.category === 'Lazer');
    expect(lazer).toMatchObject({ spentCents: 60_000, limitCents: 50_000, percentUsed: 120, status: 'over' });
    expect(rep.categories.find((c: { category: string }) => c.category === 'Alimentação').status).toBe('warning');

    const copied = (await t.req({ method: 'POST', url: '/api/finance/budgets/copy', payload: { fromMonth: '2026-12', toMonth: '2027-01' } })).json();
    expect(copied.categories).toHaveLength(2);
  });

  it('resumo: saldo total, reserva de emergência e alertas', async () => {
    t = await createTestApp();
    // despesas dos 3 meses anteriores: média 300.000
    for (const [d, v] of [['2026-09-10', 300_000], ['2026-10-10', 250_000], ['2026-11-10', 350_000]] as const) {
      await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: v, category: 'Moradia', date: d } });
    }
    await t.req({ method: 'POST', url: '/api/finance/goals', payload: { name: 'Reserva', kind: 'emergency_reserve', targetCents: 1_800_000, initialCents: 900_000 } });
    const s = (await t.req({ method: 'GET', url: '/api/finance/summary' })).json();
    expect(s.reserve).toMatchObject({ reserveCents: 900_000, avgMonthlyExpenseCents: 300_000, coverageMonths: 3, recommendedCents: 1_800_000 });
    expect(s.goals).toHaveLength(1);

    const cf = (await t.req({ method: 'GET', url: '/api/finance/reports/cashflow?months=4' })).json();
    expect(cf.map((m: { month: string }) => m.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
  });

  it('simulador via API', async () => {
    t = await createTestApp();
    const r = (await t.req({ method: 'POST', url: '/api/finance/simulate', payload: { monthlyCents: 50_000, targetCents: 600_000 } })).json();
    expect(r.monthsToTarget).toBe(12);
    expect((await t.req({ method: 'POST', url: '/api/finance/simulate', payload: { monthlyCents: 1 } })).statusCode).toBe(400);
  });
});
