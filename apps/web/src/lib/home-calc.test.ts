import { describe, expect, it } from 'vitest';
import type { MonthPoint } from '../components/home/charts';
import {
  countDelta,
  dayIndex,
  expenseDelta,
  habitsWeek,
  heatGrid,
  heatRange,
  moneyDelta,
  netDelta,
  paceDelta,
  pct,
  perDayCounts,
  previousMonth,
  slotOf,
  topSlices,
  weekPace,
  habitsPace,
} from './home-calc';

const finite = (v: unknown) => JSON.stringify(v).match(/NaN|Infinity|null(?=[,}\]])/) === null;
const mp = (month: string, incomeCents: number, expenseCents: number): MonthPoint => ({
  month,
  incomeCents,
  expenseCents,
  netCents: incomeCents - expenseCents,
});

describe('pct', () => {
  it('base zero, negativa ou inválida vira 0 (sem NaN/Infinity)', () => {
    expect(pct(3, 0)).toBe(0);
    expect(pct(0, 0)).toBe(0);
    expect(pct(3, -2)).toBe(0);
    expect(pct(NaN, 4)).toBe(0);
    expect(pct(1, 3)).toBe(33);
    expect(pct(2, 3)).toBe(67);
  });
});

describe('countDelta (Agenda de hoje × ontem)', () => {
  it('sem base: ontem desconhecido ou sem compromissos → sem selo', () => {
    expect(countDelta(3, undefined)).toBeNull();
    expect(countDelta(3, null)).toBeNull();
    expect(countDelta(0, 0)).toBeNull(); // conta nova
    expect(countDelta(5, 0)).toBeNull();
    expect(countDelta(2, NaN)).toBeNull();
  });
  it('compara quando há base, sempre em tom neutro', () => {
    expect(countDelta(3, 3)).toMatchObject({ dir: 'flat', tone: 'neutral', text: 'igual a ontem' });
    expect(countDelta(5, 3)).toMatchObject({ dir: 'up', tone: 'neutral', text: '+2 vs ontem' });
    expect(countDelta(0, 4)).toMatchObject({ dir: 'down', tone: 'neutral', text: '−4 vs ontem', sr: '4 a menos que ontem' });
  });
});

describe('perDayCounts', () => {
  it('7 dias terminando hoje, índice 5 = ontem', () => {
    const list = [{ date: '2026-12-03' }, { date: '2026-12-02' }, { date: '2026-12-02' }, { date: '2026-11-26' }, { date: '2026-11-27' }];
    expect(perDayCounts(list, '2026-12-03')).toEqual([1, 0, 0, 0, 0, 2, 1]);
    expect(perDayCounts([], '2026-12-03')).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('Hábitos na semana', () => {
  it('habitsPace: conta os dias programados (seg a sex na terça = 40%); sem expected cai em weekPace', () => {
    expect(habitsPace([{ target: 5, expected: 2 }], '2026-12-22')).toBe(40);
    expect(habitsPace([{ target: 5, expected: 2 }, { target: 3, expected: 1 }], '2026-12-22')).toBe(38);
    expect(habitsPace([{ target: 5, expected: 5 }], '2026-12-27')).toBe(100); // domingo, semana cumprida
    expect(habitsPace([{ target: 5 }], '2026-12-22')).toBe(weekPace('2026-12-22'));
    expect(habitsPace([], '2026-12-22')).toBe(weekPace('2026-12-22'));
  });

  it('weekPace: seg 14%, qui 57%, dom 100%', () => {
    expect(weekPace('2026-11-30')).toBe(14); // segunda
    expect(weekPace('2026-12-03')).toBe(57); // quinta
    expect(weekPace('2026-12-06')).toBe(100); // domingo
  });
  it('habitsWeek limita feitos à meta e ignora negativos', () => {
    expect(habitsWeek([{ done: 5, target: 2 }, { done: 0, target: 3 }])).toEqual({ target: 5, percent: 40 });
    expect(habitsWeek([{ done: -1, target: 2 }])).toEqual({ target: 2, percent: 0 });
    expect(habitsWeek([])).toEqual({ target: 0, percent: 0 });
  });
  it('paceDelta: sem meta → sem selo; acima verde, abaixo vermelho, igual "no ritmo"', () => {
    expect(paceDelta(0, 57, 0)).toBeNull();
    expect(paceDelta(57, 57, 10)).toMatchObject({ dir: 'flat', tone: 'good', text: 'no ritmo' });
    expect(paceDelta(80, 57, 10)).toMatchObject({ dir: 'up', tone: 'good', text: '+23 pts' });
    expect(paceDelta(11, 57, 10)).toMatchObject({ dir: 'down', tone: 'bad', text: '−46 pts' });
  });
});

describe('Saldo e gastos do mês', () => {
  const series = [mp('2026-10', 500_000, 300_000), mp('2026-11', 600_000, 400_000), mp('2026-12', 100_000, 20_000)];

  it('previousMonth procura pelo mês, não pela posição', () => {
    expect(previousMonth(series, '2026-12')?.month).toBe('2026-11');
    expect(previousMonth(series, '2026-11')?.month).toBe('2026-10');
    expect(previousMonth([mp('2026-12', 1, 1)], '2026-12')).toBeNull(); // série curta
    expect(previousMonth(undefined, '2026-12')).toBeNull();
    expect(previousMonth([], '2026-12')).toBeNull();
    expect(previousMonth([mp('2025-12', 1, 1)], '2026-01')?.month).toBe('2025-12'); // virada de ano
  });

  it('sem base: mês anterior ausente → sem selo', () => {
    expect(netDelta(80_000, null)).toBeNull();
    expect(expenseDelta(20_000, null)).toBeNull();
  });

  it('sem base: mês anterior sem lançamentos (conta nova ou só este mês) → sem selo (BUG-QA-L5)', () => {
    const empty = mp('2026-11', 0, 0);
    expect(netDelta(0, empty)).toBeNull();
    expect(expenseDelta(0, empty)).toBeNull();
    expect(netDelta(80_000, empty)).toBeNull(); // antes: "+R$ 800 acima de novembro"
    expect(expenseDelta(20_000, empty)).toBeNull(); // antes: "+R$ 200", vermelho
  });

  it('gastos sem base quando o mês anterior teve só entradas', () => {
    expect(expenseDelta(20_000, mp('2026-11', 50_000, 0))).toBeNull();
    expect(netDelta(80_000, mp('2026-11', 50_000, 0))).toMatchObject({ dir: 'up', tone: 'good', text: '+60%' });
  });

  it('saldo anterior exatamente zero com movimento → variação em reais (não há % sobre zero)', () => {
    const d = netDelta(80_000, mp('2026-11', 30_000, 30_000));
    expect(d).toMatchObject({ dir: 'up', tone: 'good' });
    expect(d!.text.startsWith('+R$')).toBe(true);
  });

  it('valores negativos: saldo que melhora de −R$ 1.000 para −R$ 500 é favorável', () => {
    expect(netDelta(-50_000, mp('2026-11', 0, 100_000))).toMatchObject({ dir: 'up', tone: 'good', text: '+50%' });
    expect(netDelta(-150_000, mp('2026-11', 0, 100_000))).toMatchObject({ dir: 'down', tone: 'bad', text: '−50%' });
  });

  it('gastar menos é verde, mais é vermelho; ≈ quando arredonda a 0%', () => {
    expect(expenseDelta(20_000, series[1]!)).toMatchObject({ dir: 'down', tone: 'good', text: '−95%' });
    expect(expenseDelta(800_000, series[1]!)).toMatchObject({ dir: 'up', tone: 'bad', text: '+100%' });
    expect(expenseDelta(400_100, series[1]!)).toMatchObject({ dir: 'flat', tone: 'neutral', text: '≈ novembro' });
    expect(expenseDelta(400_000, series[1]!)).toMatchObject({ dir: 'flat', text: '≈ novembro' });
  });

  it('variação muito grande é limitada a ">999%"', () => {
    expect(expenseDelta(10_000_000, mp('2026-11', 0, 100))).toMatchObject({ text: '+>999%' });
  });

  it('moneyDelta nunca devolve NaN/Infinity', () => {
    expect(moneyDelta(NaN, 100, '2026-11', true)).toBeNull();
    expect(moneyDelta(100, Infinity, '2026-11', true)).toBeNull();
    for (const [c, p] of [[0, 1], [1, -1], [-1, 1], [5, 0], [0, -5]] as const) {
      expect(finite(moneyDelta(c, p, '2026-11', true))).toBe(true);
    }
  });
});

describe('dayIndex (Índice do dia)', () => {
  it('conta tarefas/estudos/treinos e hábitos agendados; eventos e ocorrências de hábito ficam de fora', () => {
    const r = dayIndex(
      [
        { kind: 'event', completed: false },
        { kind: 'task', completed: true },
        { kind: 'study', completed: false },
        { kind: 'habit', habitId: 'h1', completed: true },
      ],
      [
        { scheduled: true, done: true },
        { scheduled: true, done: false },
        { scheduled: false, done: false },
      ],
    );
    expect(r).toEqual({ total: 4, done: 2, score: 50, habitsLeft: 1, tasksLeft: 1 });
  });
  it('dia sem nada para concluir: 0, sem NaN', () => {
    expect(dayIndex([], [])).toEqual({ total: 0, done: 0, score: 0, habitsLeft: 0, tasksLeft: 0 });
    expect(dayIndex([{ kind: 'event' }], [{ scheduled: false, done: false }]).score).toBe(0);
  });
  it('1 de 6 arredonda para 17', () => {
    expect(dayIndex([], [{ scheduled: true, done: true }, ...Array.from({ length: 5 }, () => ({ scheduled: true, done: false }))]).score).toBe(17);
  });
});

describe('Ritmo da agenda (heatGrid)', () => {
  const today = '2026-12-03'; // quinta
  const span = heatRange(today, 4);

  it('intervalo de 4 semanas = hoje−27 … hoje', () => {
    expect(span).toEqual({ from: '2026-11-06', to: '2026-12-03' });
  });

  it('bordas das faixas: 05:59/06:00, 11:59/12:00, 17:59/18:00', () => {
    expect(slotOf('00:00')).toBe(0);
    expect(slotOf('05:59')).toBe(0);
    expect(slotOf('06:00')).toBe(1);
    expect(slotOf('11:59')).toBe(1);
    expect(slotOf('12:00')).toBe(2);
    expect(slotOf('17:59')).toBe(2);
    expect(slotOf('18:00')).toBe(3);
    expect(slotOf('23:59')).toBe(3);
    expect(slotOf('xx:00')).toBeNull();
    expect(slotOf('24:00')).toBeNull();
  });

  it('coloca na faixa e no dia (seg→dom) certos e conta concluídos', () => {
    const g = heatGrid(
      [
        { date: today, startTime: '05:59', completed: true },
        { date: today, startTime: '06:00' },
        { date: '2026-11-30', startTime: '12:00' }, // segunda
        { date: '2026-11-29', startTime: '18:00' }, // domingo
      ],
      span,
    );
    expect(g[0]![3]).toEqual({ total: 1, done: 1 });
    expect(g[1]![3]).toEqual({ total: 1, done: 0 });
    expect(g[2]![0]).toEqual({ total: 1, done: 0 });
    expect(g[3]![6]).toEqual({ total: 1, done: 0 });
  });

  it('limite de 4 semanas: −27 entra, −28 fica fora; futuro fica fora', () => {
    const g = heatGrid(
      [
        { date: '2026-11-06', startTime: '09:00' }, // hoje−27 (sexta)
        { date: '2026-11-05', startTime: '09:00' }, // hoje−28 (quinta)
        { date: '2026-12-04', startTime: '09:00' }, // amanhã (sexta)
      ],
      span,
    );
    expect(g[1]![4]).toEqual({ total: 1, done: 0 }); // sexta: só o de −27
    expect(g[1]![3]).toEqual({ total: 0, done: 0 }); // quinta: −28 não entra
  });

  it('dia inteiro e sem horário ficam de fora', () => {
    const g = heatGrid(
      [
        { date: today, startTime: '09:00', allDay: true },
        { date: today, startTime: null },
        { date: today },
      ],
      span,
    );
    expect(g.flat().every((c) => c.total === 0)).toBe(true);
  });

  it('grade sempre 4×7, inclusive vazia', () => {
    const g = heatGrid([]);
    expect(g).toHaveLength(4);
    expect(g.every((r) => r.length === 7)).toBe(true);
  });
});

describe('topSlices (Gastos por categoria)', () => {
  const s = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `c${i}`, cents: (i + 1) * 100 }));

  it('até 6 categorias aparecem inteiras e ordenadas', () => {
    expect(topSlices(s(6)).map((x) => x.label)).toEqual(['c5', 'c4', 'c3', 'c2', 'c1', 'c0']);
    expect(topSlices([])).toEqual([]);
  });
  it('com 7 ou mais: 5 maiores + "Outras" com a soma do resto', () => {
    const r = topSlices(s(8));
    expect(r.map((x) => x.label)).toEqual(['c7', 'c6', 'c5', 'c4', 'c3', 'Outras']);
    expect(r[5]!.cents).toBe(100 + 200 + 300);
    expect(r.reduce((a, x) => a + x.cents, 0)).toBe(s(8).reduce((a, x) => a + x.cents, 0));
  });
  it('ignora zero, negativo e não-finito', () => {
    expect(topSlices([{ label: 'a', cents: 0 }, { label: 'b', cents: -5 }, { label: 'c', cents: NaN }, { label: 'd', cents: 10 }])).toEqual([{ label: 'd', cents: 10 }]);
  });
});
