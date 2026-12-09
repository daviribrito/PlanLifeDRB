import { describe, expect, it } from 'vitest';
import { diffDays, weekdayOf } from './format';
import {
  bestStreak,
  cardWeeks,
  checkinDays,
  cleanGrid,
  coverageText,
  dayKind,
  dayLabel,
  dayLevel,
  firstDays,
  heatColumns,
  heatSummary,
  hourCellLabel,
  hourLevel,
  isNewHabit,
  lastDays,
  newHabitText,
  peakHour,
  recentNotes,
  relativeLabel,
  slotTotals,
  todayProgress,
  todayStatus,
  weekCell,
  weeklyEmptyState,
  weekCompare,
  weekLevel,
  weekMonths,
  weekPercent,
  weekStrip,
  yearRange,
  type HistoryDay,
} from './habits-calc';

const day = (date: string, done = false, extra: Partial<HistoryDay> = {}): HistoryDay => ({ date, scheduled: true, done, value: null, ...extra });
const noBad = (v: unknown) => JSON.stringify(v).match(/NaN|Infinity|null,null/) === null;

describe('intervalos dentro do limite da API (366 dias de diferença)', () => {
  it('lastDays limita a 367 dias contando as pontas e nunca devolve intervalo vazio', () => {
    expect(lastDays('2026-12-04', 90)).toEqual({ from: '2026-09-06', to: '2026-12-04' });
    expect(diffDays(lastDays('2026-12-04', 365).from, '2026-12-04')).toBe(364);
    expect(diffDays(lastDays('2026-12-04', 5000).from, '2026-12-04')).toBe(366);
    expect(lastDays('2026-12-04', 0)).toEqual({ from: '2026-12-04', to: '2026-12-04' });
    expect(lastDays('2026-12-04', Number.NaN)).toEqual({ from: '2026-12-04', to: '2026-12-04' });
  });

  it('yearRange começa numa segunda e fica ≤ 366 dias, em qualquer dia da semana (inclusive ano bissexto)', () => {
    for (let i = 0; i < 14; i++) {
      const today = `2028-02-${String(20 + (i % 9)).padStart(2, '0')}`;
      const r = yearRange(today);
      expect(weekdayOf(r.from)).toBe(1);
      expect(diffDays(r.from, today)).toBeLessThanOrEqual(366);
      expect(diffDays(r.from, today)).toBeGreaterThanOrEqual(358);
    }
  });
});

describe('hoje e sequência', () => {
  const h = (frequencyType: string, scheduled: boolean, done: boolean) => ({ frequencyType, today: { scheduled, done } });

  it('conta só os programados hoje (regra da API); "x vezes" já iniciado vem programado, antes do início e folga ficam de fora', () => {
    const p = todayProgress([
      h('daily', true, true),
      h('weekdays', false, false),
      h('times_per_week', true, false),
      h('times_per_week', false, false), // começa no futuro
      h('weekdays', true, false),
    ]);
    expect(p).toEqual({ done: 1, total: 3, left: 2, percent: 33 });
    expect(todayStatus(p)).toBe('Faltam 2 hoje');
    expect(todayStatus({ done: 2, total: 3, left: 1 })).toBe('Falta 1 hoje');
    expect(todayStatus({ done: 3, total: 3, left: 0 })).toBe('Tudo feito hoje');
  });

  it('lista vazia: 0 de 0, 0% e "Nada programado hoje" (sem NaN)', () => {
    const p = todayProgress([]);
    expect(p).toEqual({ done: 0, total: 0, left: 0, percent: 0 });
    expect(todayStatus(p)).toBe('Nada programado hoje');
  });

  it('melhor sequência com unidade no singular/plural; nenhuma ativa → null', () => {
    const s = (name: string, currentStreak: number, streakUnit: 'days' | 'weeks') => ({ name, stats: { currentStreak, streakUnit } });
    expect(bestStreak([s('Ler', 3, 'days'), s('Academia', 4, 'weeks')])).toEqual({ name: 'Academia', value: 4, unit: 'semanas' });
    expect(bestStreak([s('Ler', 1, 'days')])).toEqual({ name: 'Ler', value: 1, unit: 'dia' });
    expect(bestStreak([s('Ler', 0, 'days')])).toBeNull();
    expect(bestStreak([s('Ler', Number.NaN, 'days')])).toBeNull();
    expect(bestStreak([])).toBeNull();
  });
});

describe('dias: nível e situação', () => {
  it('nível 1–4 pelos minutos contra a meta; sem meta ou sem minutos = 3; não feito = 0', () => {
    expect(dayLevel({ done: false, value: 90 }, 30)).toBe(0);
    expect(dayLevel({ done: true, value: null }, 30)).toBe(3);
    expect(dayLevel({ done: true, value: 50 }, null)).toBe(3);
    expect(dayLevel({ done: true, value: 10 }, 30)).toBe(1);
    expect(dayLevel({ done: true, value: 15 }, 30)).toBe(2);
    expect(dayLevel({ done: true, value: 30 }, 30)).toBe(3);
    expect(dayLevel({ done: true, value: 45 }, 30)).toBe(4);
    expect(dayLevel({ done: true, value: 0 }, 30)).toBe(1);
    expect(dayLevel({ done: true, value: 10 }, 0)).toBe(3); // meta 0 não divide
    expect(dayLevel({ done: true, value: Number.NaN }, 30)).toBe(3);
  });

  it('antes do início, futuro, feito, falta e folga; "x vezes" nunca marca falta', () => {
    const today = '2026-12-04';
    expect(dayKind('2026-11-30', day('2026-11-30'), today, '2026-12-01')).toBe('pre');
    expect(dayKind('2026-12-05', undefined, today, '2026-12-01')).toBe('future');
    expect(dayKind('2026-12-02', day('2026-12-02', true), today, '2026-12-01')).toBe('done');
    expect(dayKind('2026-12-02', day('2026-12-02'), today, '2026-12-01')).toBe('miss');
    expect(dayKind('2026-12-02', { ...day('2026-12-02'), scheduled: false }, today, '2026-12-01')).toBe('off');
    expect(dayKind('2026-12-02', day('2026-12-02'), today, '2026-12-01', true)).toBe('off');
    expect(dayKind('2026-12-02', undefined, today, '2026-12-01')).toBe('off');
    // hoje não feito ainda não é falta (nem entra no "programados" do resumo)
    expect(dayKind(today, day(today), today, '2026-12-01')).toBe('open');
    expect(dayLabel(today, 'open', day(today))).toBe('sex, 4 dez: hoje, ainda em aberto');
  });

  it('rótulo traz minutos, hora e nota quando houver', () => {
    expect(dayLabel('2026-12-03', 'done', day('2026-12-03', true, { value: 25, time: '07:12', note: 'capítulo 3' }))).toBe(
      'qui, 3 dez: feito, 25 min, marcado às 07:12, nota: capítulo 3',
    );
    expect(dayLabel('2026-12-03', 'off', undefined)).toBe('qui, 3 dez: folga');
    expect(dayLabel('2026-12-03', 'off', undefined, true)).toBe('qui, 3 dez: sem marcação');
  });
});

describe('mapa de calor do hábito', () => {
  it('colunas de segunda a domingo até a semana de hoje; futuro e pré-início marcados', () => {
    const days = [day('2026-11-30', true), day('2026-12-01'), day('2026-12-02', true, { value: 60 }), day('2026-12-03'), day('2026-12-04', true)];
    const { weeks, months } = heatColumns(days, { from: '2026-11-25', today: '2026-12-04', startDate: '2026-11-26', targetMinutes: 30 });
    expect(weeks).toHaveLength(2); // semana de 23/11 e semana de 30/11
    expect(weeks[0]![0]!.date).toBe('2026-11-23');
    expect(weeks[0]![2]!.kind).toBe('pre'); // 25/11 é antes de 26/11
    expect(weeks[1]![2]!.level).toBe(4); // 60 min com meta 30
    expect(weeks[1]![4]!.today).toBe(true);
    expect(weeks[1]![5]!.kind).toBe('future');
    expect(months).toEqual(['nov', 'dez']);
    expect(heatSummary(weeks)).toEqual({ done: 3, due: 5, percent: 60 });
  });

  it('virada de ano: semana de 28/12 a 03/01 recebe o rótulo "jan" e nada quebra', () => {
    const { weeks, months } = heatColumns([], { from: '2026-12-21', today: '2027-01-06', startDate: '2026-01-01' });
    expect(weeks.map((w) => w[0]!.date)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
    expect(months).toEqual(['dez', 'jan', '']);
  });

  it('sem dados: tudo "folga" ou "pré", resumo 0/0 sem NaN', () => {
    const { weeks } = heatColumns([], { from: '2026-12-01', today: '2026-12-04', startDate: '2026-12-10' });
    expect(weeks.flat().every((d) => d.kind === 'pre')).toBe(true);
    expect(heatSummary(weeks)).toEqual({ done: 0, due: 0, percent: 0 });
  });

  it('cartão mostra só as semanas desde o início (1 a 26)', () => {
    expect(cardWeeks('2026-12-04', '2026-12-04')).toBe(1);
    expect(cardWeeks('2026-11-29', '2026-11-30')).toBe(2); // domingo → segunda: duas semanas
    expect(cardWeeks('2025-01-01', '2026-12-04')).toBe(26);
    expect(cardWeeks('2027-01-01', '2026-12-04')).toBe(1); // início no futuro
  });
});

describe('hábito novo (estado vazio do mapa)', () => {
  it('menos de 14 dias = novo', () => {
    expect(isNewHabit('2026-12-04', '2026-12-04')).toBe(true);
    expect(isNewHabit('2026-11-21', '2026-12-04')).toBe(true); // 13 dias
    expect(isNewHabit('2026-11-20', '2026-12-04')).toBe(false); // 14 dias
    expect(isNewHabit('2026-12-10', '2026-12-04')).toBe(true); // começa no futuro
  });

  it('as 14 primeiras casas a partir do início e a frase do que falta', () => {
    const cells = firstDays([day('2026-12-01', true), day('2026-12-02')], '2026-12-01', '2026-12-04');
    expect(cells).toHaveLength(14);
    expect(cells[0]).toMatchObject({ date: '2026-12-01', kind: 'done' });
    expect(cells[1]!.kind).toBe('miss');
    expect(cells[3]!.today).toBe(true);
    expect(cells[13]).toMatchObject({ date: '2026-12-14', kind: 'future' });
    expect(newHabitText('2026-12-01', '2026-12-04', 1)).toBe('4 dias de hábito, 1 feito. O mapa completo aparece em 11 dias.');
    expect(newHabitText('2026-12-04', '2026-12-04', 0)).toBe('Começou hoje. O mapa completo aparece em 14 dias.');
    expect(newHabitText('2026-12-07', '2026-12-04', 0)).toBe('Começa seg, 7 dez. O mapa começa a acender no primeiro dia.');
  });

  it('faixa da semana: 7 dias de seg a dom com hoje marcado', () => {
    const s = weekStrip([day('2026-11-30', true)], '2026-12-04', '2026-12-01');
    expect(s.map((d) => d.kind)).toEqual(['pre', 'off', 'off', 'off', 'open', 'future', 'future']);
    expect(s[4]!.today).toBe(true);
  });

  it('dias da folha Registrar: hoje e 6 anteriores, sem passar do início', () => {
    expect(checkinDays('2026-12-04', '2026-01-01')).toEqual(['2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28']);
    expect(checkinDays('2026-12-04', '2026-12-03')).toEqual(['2026-12-04', '2026-12-03']);
    expect(checkinDays('2026-12-04', '2026-12-10')).toEqual([]);
    expect(relativeLabel('2026-12-04', '2026-12-04')).toBe('Hoje');
    expect(relativeLabel('2026-12-03', '2026-12-04')).toBe('Ontem');
    expect(relativeLabel('2026-12-01', '2026-12-04')).toBe('ter, 1 dez');
  });

  it('notas recentes: só dias feitos com nota não vazia, da mais nova para a mais antiga', () => {
    const notes = recentNotes([day('2026-12-01', true, { note: 'a' }), day('2026-12-03', true, { note: '  b ' }), day('2026-12-02', true, { note: '' }), day('2026-12-04', false, { note: 'x' })]);
    expect(notes).toEqual([
      { date: '2026-12-03', note: 'b' },
      { date: '2026-12-01', note: 'a' },
    ]);
  });
});

describe('semana a semana', () => {
  const w = (weekStart: string, weekEnd: string, done: number, target: number, percent = 0) => ({ weekStart, weekEnd, done, target, percent });

  it('% limitado a 0–100 e meta 0 sem divisão', () => {
    expect(weekPercent({ done: 5, target: 3 })).toBe(100);
    expect(weekPercent({ done: 1, target: 3 })).toBe(33);
    expect(weekPercent({ done: 2, target: 0 })).toBe(0);
    expect(weekPercent({ done: Number.NaN, target: 3 })).toBe(0);
    expect(weekPercent({ done: 1, target: Number.POSITIVE_INFINITY })).toBe(0);
  });

  it('níveis: 0, <40, <70, <100, 100', () => {
    expect([0, 1, 39, 40, 69, 70, 99, 100, Number.NaN].map(weekLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 0]);
  });

  it('célula antes do início, sem meta, em andamento e normal', () => {
    const today = '2026-12-04';
    expect(weekCell(w('2026-11-16', '2026-11-22', 0, 0), { startDate: '2026-11-25', today })).toMatchObject({ kind: 'pre', level: 0 });
    expect(weekCell(w('2026-11-23', '2026-11-29', 0, 0), { startDate: '2026-11-25', today })).toMatchObject({ kind: 'none' });
    const cur = weekCell(w('2026-11-30', '2026-12-06', 2, 5), { startDate: '2026-11-25', today });
    expect(cur).toMatchObject({ kind: 'open', level: 2, percent: 40, current: true });
    expect(cur.label).toBe('Semana de seg, 30 nov a dom, 6 dez (em andamento): 2 de 5, 40%');
  });

  it('rótulos de mês nas semanas que contêm o dia 1', () => {
    expect(weekMonths([w('2026-11-16', '2026-11-22', 0, 0), w('2026-11-23', '2026-11-29', 0, 0), w('2026-11-30', '2026-12-06', 0, 0)])).toEqual(['nov', '', 'dez']);
    expect(weekMonths([])).toEqual([]);
  });

  it('comparação: semana anterior sem meta = sem base (null); lista vazia não quebra', () => {
    expect(weekCompare([w('a', 'b', 3, 4), w('c', 'd', 1, 2)])).toEqual({ current: { percent: 50, target: 2 }, previous: { percent: 75 } });
    expect(weekCompare([w('a', 'b', 0, 0), w('c', 'd', 1, 2)]).previous).toBeNull();
    expect(weekCompare([])).toEqual({ current: null, previous: null });
  });
});

describe('horários dos check-ins (dia 0 = domingo)', () => {
  const grid = () => Array.from({ length: 7 }, () => Array<number>(24).fill(0));

  it('grade limpa: tamanho fixo 7×24, inválidos viram 0', () => {
    const g = cleanGrid([[1, -2, Number.NaN, 'x'], null]);
    expect(g).toHaveLength(7);
    expect(g.every((r) => r.length === 24)).toBe(true);
    expect(g[0]!.slice(0, 4)).toEqual([1, 0, 0, 0]);
    expect(noBad(cleanGrid(undefined))).toBe(true);
  });

  it('faixa com mais check-ins e hora de pico, com empate na mais cedo', () => {
    const g = grid();
    g[0]![7] = 2; // domingo 7h
    g[3]![19] = 2; // quarta 19h
    g[2]![13] = 1;
    const s = slotTotals(g);
    expect(s.totals).toEqual([0, 2, 1, 2]);
    expect(s.peak).toEqual({ slot: 1, name: 'Manhã', count: 2, share: 40 });
    expect(peakHour(g)).toEqual({ weekday: 0, hour: 7, count: 2 });
  });

  it('sem check-ins com hora: sem pico (null) e sem NaN', () => {
    expect(slotTotals(grid()).peak).toBeNull();
    expect(peakHour(grid())).toBeNull();
    expect(noBad(slotTotals(grid()))).toBe(true);
  });

  it('níveis relativos ao máximo; máximo 0 não divide', () => {
    expect([0, 1, 2, 3, 4].map((v) => hourLevel(v, 4))).toEqual([0, 1, 2, 3, 4]);
    expect(hourLevel(3, 0)).toBe(0);
    expect(hourLevel(1, 100)).toBe(1);
  });

  it('textos de célula e de cobertura (retroativos fora do mapa)', () => {
    expect(hourCellLabel(0, 23, 1)).toBe('Domingo, 23h–00h: 1 check-in');
    expect(hourCellLabel(1, 7, 0)).toBe('Segunda, 07h–08h: nenhum check-in');
    expect(coverageText(0, 0)).toBe('Nenhum check-in no período.');
    expect(coverageText(5, 5)).toBe('5 check-ins, todos com horário.');
    expect(coverageText(5, 3)).toBe('3 de 5 check-ins com horário. Os marcados depois do dia ficam fora do mapa.');
    expect(coverageText(2, 9)).toBe('2 check-ins, todos com horário.');
  });
});


describe('weeklyEmptyState', () => {
  const weeks = [{ weekStart: '2026-11-23' }, { weekStart: '2026-11-30' }, { weekStart: '2026-12-07' }];
  const habit = (startDate: string, done: number[]) => ({ startDate, weeks: done.map((d) => ({ done: d })) });
  it('conta nova sem check-in → new', () => {
    expect(weeklyEmptyState({ weeks, habits: [habit('2026-12-09', [0, 0, 0])] })).toBe('new');
  });
  it('hábito antigo sem check-in no período → idle', () => {
    expect(weeklyEmptyState({ weeks, habits: [habit('2026-12-09', [0, 0, 0]), habit('2026-01-01', [0, 0, 0])] })).toBe('idle');
  });
  it('um check-in em qualquer semana → mostra a grade', () => {
    expect(weeklyEmptyState({ weeks, habits: [habit('2026-01-01', [0, 1, 0])] })).toBeNull();
  });
  it('lixo na contagem não vira check-in', () => {
    expect(weeklyEmptyState({ weeks, habits: [habit('2026-12-09', [Number.NaN, -3, 0])] })).toBe('new');
  });
});