import { describe, expect, it } from 'vitest';
import type { MonthPoint } from '../components/home/charts';
import { countDelta, dayIndex, expenseDelta, habitsWeek, heatGrid, heatRange, netDelta, paceDelta, perDayCounts, previousMonth, topSlices, weekPace } from './home-calc';

/** Conjunto de dados conhecido conferido à mão pelo QA (rodada 1 da etapa 1, sexta 2026-12-04). */
const today = '2026-12-04';
const mp = (month: string, i: number, e: number): MonthPoint => ({ month, incomeCents: i, expenseCents: e, netCents: i - e });

describe('QA etapa 1: dados conhecidos', () => {
  it('agenda: 3 hoje contra 2 ontem = "+1 vs ontem"', () => {
    const occ = [today, today, today, '2026-12-03', '2026-12-03', '2026-12-02'].map((date) => ({ date }));
    const per = perDayCounts(occ, today);
    expect(per[5]).toBe(2);
    expect(countDelta(3, per[5])).toMatchObject({ text: '+1 vs ontem', tone: 'neutral' });
  });

  it('hábitos: 8/17 = 47% contra ritmo de sexta (71%) = "−24 pts" vermelho', () => {
    const w = habitsWeek([{ done: 5, target: 7 }, { done: 5, target: 3 }, { done: 0, target: 7 }]);
    expect(w).toEqual({ target: 17, percent: 47 });
    expect(weekPace(today)).toBe(71);
    expect(paceDelta(w.percent, weekPace(today), w.target)).toMatchObject({ text: '−24 pts', tone: 'bad' });
  });

  it('saldo −32% e gastos +59% contra novembro (série de 12 meses, mês anterior achado pelo mês)', () => {
    const series = [mp('2026-10', 300_000, 350_000), mp('2026-11', 400_000, 250_000), mp('2026-12', 500_000, 397_400)];
    const prev = previousMonth(series, '2026-12');
    expect(netDelta(102_600, prev)).toMatchObject({ text: '−32%', tone: 'bad' });
    expect(expenseDelta(397_400, prev)).toMatchObject({ text: '+59%', tone: 'bad' });
  });

  it('virada de ano: janeiro compara com dezembro do ano anterior, mesmo fora de ordem', () => {
    const series = [mp('2027-01', 10, 5), mp('2026-11', 1, 1), mp('2026-12', 200_000, 100_000)];
    expect(previousMonth(series, '2027-01')?.month).toBe('2026-12');
    expect(netDelta(150_000, previousMonth(series, '2027-01'))).toMatchObject({ text: '+50%', tone: 'good' });
  });

  it('índice do dia 3/5 = 60 (faltam 1 hábito e 1 item)', () => {
    const r = dayIndex(
      [
        { kind: 'event', completed: false },
        { kind: 'study', completed: true },
        { kind: 'task', completed: false },
      ],
      [{ scheduled: true, done: true }, { scheduled: true, done: true }, { scheduled: true, done: false }],
    );
    expect(r).toEqual({ total: 5, done: 3, score: 60, habitsLeft: 1, tasksLeft: 1 });
  });

  it('top 5 + Outras: R$ 425 (11%) com 9 categorias', () => {
    const r = topSlices([
      ['Moradia', 120000], ['Futuro', 99900], ['Alimentação', 80000], ['Transporte', 30000], ['Lazer', 25000],
      ['Saúde', 20000], ['Educação', 15000], ['Assinaturas', 5000], ['Outros', 2500],
    ].map(([label, cents]) => ({ label: label as string, cents: cents as number })));
    expect(r.map((x) => x.label)).toEqual(['Moradia', 'Futuro', 'Alimentação', 'Transporte', 'Lazer', 'Outras']);
    expect(r[5]!.cents).toBe(42_500);
    const total = r.reduce((a, x) => a + x.cents, 0);
    expect(r.map((x) => Math.round((x.cents / total) * 100))).toEqual([30, 25, 20, 8, 6, 11]);
  });

  it('ritmo da agenda: grade idêntica à conferida à mão (sáb. manhã = 4, bordas, −27/−28, dia inteiro fora)', () => {
    const r = heatRange(today, 4);
    expect(r).toEqual({ from: '2026-11-07', to: today });
    const list = [
      { date: today, startTime: '09:00' }, { date: today, startTime: '14:00', completed: true }, { date: today, startTime: '20:00' },
      { date: '2026-12-03', startTime: '10:00' }, { date: '2026-12-03', startTime: '15:30' },
      { date: '2026-12-02', startTime: '02:00' }, { date: '2026-12-02', startTime: '05:59' },
      { date: '2026-12-01', startTime: '06:00' }, { date: '2026-12-01', startTime: '11:59' },
      { date: '2026-11-30', startTime: '12:00' }, { date: '2026-11-30', startTime: '17:59' },
      { date: '2026-11-29', startTime: '18:00' }, { date: '2026-11-29', startTime: '23:59' },
      { date: '2026-11-28', startTime: '08:00' }, { date: '2026-11-21', startTime: '08:00' }, { date: '2026-11-14', startTime: '08:00' },
      { date: '2026-11-07', startTime: '10:00' }, // −27: entra
      { date: '2026-11-06', startTime: '10:00' }, // −28: fora
      { date: '2026-11-28', allDay: true },
    ];
    const g = heatGrid(list, r).map((row) => row.map((c) => c.total));
    expect(g).toEqual([
      [0, 0, 2, 0, 0, 0, 0], // madrugada
      [0, 2, 0, 1, 1, 4, 0], // manhã
      [2, 0, 0, 1, 1, 0, 0], // tarde
      [0, 0, 0, 0, 1, 0, 2], // noite
    ]);
  });
});
