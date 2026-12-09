import { describe, expect, it } from 'vitest';
import {
  planProgressText,
  planSessionGroups,
  HOUR,
  gridNeighbor,
  layoutDay,
  liveStatus,
  msToNextMinute,
  occurrenceLabel,
  periodAnnouncement,
  periodSummary,
  periodTitle,
  recurrenceSummary,
  span,
  stepCursor,
  timeAtOffset,
  weekStartOf,
} from './routine-calc';

const ev = (startTime: string | null, endTime: string | null = null, extra: Record<string, unknown> = {}) => ({
  title: 'X',
  date: '2026-12-03',
  kind: 'task',
  startTime,
  endTime,
  allDay: false,
  completed: false,
  ...extra,
});

describe('span', () => {
  it('fim ausente ou antes do início vira +30 min; dia inteiro e sem horário ficam de fora', () => {
    expect(span(ev('09:00', '10:15'))).toEqual({ s: 540, e: 615 });
    expect(span(ev('09:00'))).toEqual({ s: 540, e: 570 });
    expect(span(ev('09:00', '08:00'))).toEqual({ s: 540, e: 570 });
    expect(span(ev('09:00', '09:00'))).toEqual({ s: 540, e: 570 });
    expect(span(ev(null))).toBeNull();
    expect(span(ev('09:00', '10:00', { allDay: true }))).toBeNull();
  });
});

describe('layoutDay', () => {
  it('posiciona pelo horário e divide sobreposições em colunas', () => {
    const l = layoutDay([ev('09:00', '10:00', { title: 'a' }), ev('09:30', '10:30', { title: 'b' }), ev('11:00', '11:30', { title: 'c' })]);
    expect(l.map((p) => [p.o.title, p.col, p.cols])).toEqual([
      ['a', 0, 2],
      ['b', 1, 2],
      ['c', 0, 1],
    ]);
    expect(l[0]!.top).toBe(9 * HOUR);
    expect(l[0]!.height).toBe(HOUR);
  });
  it('itens curtos têm altura mínima de 20 min; dia inteiro fica fora', () => {
    const l = layoutDay([ev('08:00', '08:05'), ev('07:00', '08:00', { allDay: true })]);
    expect(l).toHaveLength(1);
    expect(l[0]!.height).toBeCloseTo((20 / 60) * HOUR);
  });
  it('lista vazia → nada', () => {
    expect(layoutDay([])).toEqual([]);
  });
});

describe('timeAtOffset (clique duplo na grade)', () => {
  it('arredonda para a meia hora de baixo e limita a 00:00–23:30', () => {
    expect(timeAtOffset(0)).toBe('00:00');
    expect(timeAtOffset(HOUR * 9 + 1)).toBe('09:00');
    expect(timeAtOffset(HOUR * 9.5)).toBe('09:30');
    expect(timeAtOffset(HOUR * 9.49)).toBe('09:00');
    expect(timeAtOffset(-40)).toBe('00:00');
    expect(timeAtOffset(HOUR * 30)).toBe('23:30');
    expect(timeAtOffset(NaN)).toBe('00:00');
  });
});

describe('periodSummary', () => {
  it('conta itens, minutos com horário e conclusão (eventos e hábitos não são concluíveis)', () => {
    const s = periodSummary([
      { occurrences: [ev('09:00', '10:00', { kind: 'event' }), ev('10:00', '10:30', { completed: true }), ev(null, null, { allDay: true })] },
      { occurrences: [ev('18:00', '19:30', { kind: 'study' }), ev('07:00', '07:30', { kind: 'habit', habitId: 'h' })] },
    ]);
    expect(s).toEqual({ items: 5, plannedMinutes: 60 + 30 + 90 + 30, completable: 3, done: 1, percent: 33 });
  });
  it('período vazio: tudo zero, sem NaN', () => {
    expect(periodSummary([])).toEqual({ items: 0, plannedMinutes: 0, completable: 0, done: 0, percent: 0 });
    expect(periodSummary([{ occurrences: [] }])).toEqual({ items: 0, plannedMinutes: 0, completable: 0, done: 0, percent: 0 });
  });
});

describe('liveStatus', () => {
  const list = [ev('09:00', '10:00', { title: 'manhã' }), ev('14:00', '15:00', { title: 'tarde' }), ev('20:00', '21:00', { title: 'feito', completed: true }), ev('08:00', null, { title: 'dia', allDay: true })];
  it('acontecendo agora (início incluído, fim excluído)', () => {
    expect(liveStatus(list, 9 * 60)).toMatchObject({ state: 'now', occ: { title: 'manhã' }, endsIn: 60 });
    expect(liveStatus(list, 9 * 60 + 59)).toMatchObject({ state: 'now', endsIn: 1 });
    expect(liveStatus(list, 10 * 60)).toMatchObject({ state: 'next', occ: { title: 'tarde' }, startsIn: 240 });
  });
  it('concluídos e dia inteiro não contam; depois do último → livre', () => {
    expect(liveStatus(list, 16 * 60)).toEqual({ state: 'free' });
    expect(liveStatus([], 600)).toEqual({ state: 'free' });
  });
  it('dois ao mesmo tempo: vale o que começou por último', () => {
    expect(liveStatus([ev('09:00', '12:00', { title: 'longo' }), ev('10:00', '11:00', { title: 'reunião' })], 630)).toMatchObject({ state: 'now', occ: { title: 'reunião' } });
  });
});

describe('recurrenceSummary', () => {
  const base = { date: '2026-12-04' };
  it('frases para cada tipo', () => {
    expect(recurrenceSummary({ ...base, repeat: 'none' })).toBe('Não se repete');
    expect(recurrenceSummary({ ...base, repeat: 'daily' })).toBe('Todos os dias');
    expect(recurrenceSummary({ ...base, repeat: 'monthly' })).toBe('Todo mês no dia 4');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [5, 1, 3] })).toBe('Toda seg, qua e sex');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [1, 2, 3, 4, 5] })).toBe('De segunda a sexta');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [0, 6] })).toBe('Sábados e domingos');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [0, 1, 2, 3, 4, 5, 6] })).toBe('Todos os dias');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [2] })).toBe('Toda terça');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [6] })).toBe('Todo sábado');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [0] })).toBe('Todo domingo');
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [] })).toBe('Toda semana (escolha os dias)');
  });
  it('domingo vai para o fim; repetidos e inválidos são ignorados; "até" em dd/mm/aaaa', () => {
    expect(recurrenceSummary({ ...base, repeat: 'weekly', byWeekday: [0, 1, 1, 9] })).toBe('Toda seg e dom');
    expect(recurrenceSummary({ ...base, repeat: 'daily', until: '2027-01-31' })).toBe('Todos os dias, até 31/01/2027');
  });
});

describe('rótulos e período', () => {
  it('occurrenceLabel junta título, data, horário, tipo e estado', () => {
    expect(occurrenceLabel({ ...ev('09:00', '10:00'), title: 'Dentista', recurring: true, important: true, completed: true }, 'Evento')).toBe(
      'Dentista, quinta-feira, 3 de dezembro, das 09:00 às 10:00, Evento, repete, importante, concluído',
    );
    expect(occurrenceLabel({ ...ev(null), title: 'Feriado', allDay: true }, 'Lembrete')).toBe('Feriado, quinta-feira, 3 de dezembro, dia inteiro, Lembrete');
    expect(occurrenceLabel({ ...ev('07:00'), title: 'Remédio' }, 'Lembrete')).toBe('Remédio, quinta-feira, 3 de dezembro, às 07:00, Lembrete');
  });
  it('semana começa na segunda', () => {
    expect(weekStartOf('2026-12-03')).toBe('2026-11-30');
    expect(weekStartOf('2026-12-06')).toBe('2026-11-30'); // domingo
    expect(weekStartOf('2026-11-30')).toBe('2026-11-30');
  });
  it('periodTitle', () => {
    expect(periodTitle('month', '2026-12-03')).toBe('dezembro de 2026');
    expect(periodTitle('week', '2026-12-10')).toBe('dezembro de 2026');
    expect(periodTitle('week', '2026-12-03')).toBe('seg, 30 nov – dom, 6 dez');
    expect(periodTitle('day', '2026-12-03')).toBe('qui, 3 dez');
  });
  it('periodAnnouncement', () => {
    expect(periodAnnouncement('week', '2026-12-03', 3)).toBe('Semana de seg, 30 nov a dom, 6 dez: 3 itens');
    expect(periodAnnouncement('day', '2026-12-03', 1)).toBe('Quinta-feira, 3 de dezembro: 1 item');
    expect(periodAnnouncement('month', '2026-12-03', 0)).toBe('Dezembro de 2026: nenhum item');
    expect(periodAnnouncement('month', '2026-12-03', null)).toBe('Carregando dezembro de 2026');
  });
  it('stepCursor anda por dia, semana ou mês (fim de mês e de ano)', () => {
    expect(stepCursor('day', '2026-12-31', 1)).toBe('2027-01-01');
    expect(stepCursor('week', '2026-12-03', -1)).toBe('2026-11-26');
    expect(stepCursor('month', '2026-12-31', 1)).toBe('2027-01-01');
    expect(stepCursor('month', '2026-01-15', -1)).toBe('2025-12-01');
  });
});

describe('gridNeighbor (setas na grade)', () => {
  // seg: 9h, 14h · ter: vazio · qua: 10h, 13h30, 20h
  const starts = [[540, 840], [], [600, 810, 1200]];
  it('↑/↓ no mesmo dia, sem passar das pontas', () => {
    expect(gridNeighbor(starts, 0, 0, 'ArrowDown')).toEqual({ day: 0, idx: 1 });
    expect(gridNeighbor(starts, 0, 1, 'ArrowDown')).toBeNull();
    expect(gridNeighbor(starts, 0, 0, 'ArrowUp')).toBeNull();
  });
  it('←/→ pula dias vazios e vai para o horário mais próximo', () => {
    expect(gridNeighbor(starts, 0, 1, 'ArrowRight')).toEqual({ day: 2, idx: 1 }); // 14h → 13h30
    expect(gridNeighbor(starts, 2, 2, 'ArrowLeft')).toEqual({ day: 0, idx: 1 }); // 20h → 14h
    expect(gridNeighbor(starts, 2, 0, 'ArrowRight')).toBeNull();
    expect(gridNeighbor(starts, 0, 0, 'ArrowLeft')).toBeNull();
  });
  it('Home/End e dia sem itens', () => {
    expect(gridNeighbor(starts, 2, 1, 'Home')).toEqual({ day: 2, idx: 0 });
    expect(gridNeighbor(starts, 2, 0, 'End')).toEqual({ day: 2, idx: 2 });
    expect(gridNeighbor(starts, 1, 0, 'ArrowDown')).toBeNull();
    expect(gridNeighbor([], 0, 0, 'ArrowRight')).toBeNull();
  });
});

describe('pílula ao vivo: BUG-QA-M1 e relógio alinhado ao minuto (etapa 3)', () => {
  const now = (startTime: string, endTime: string | null, min: number) => liveStatus([{ title: 'X', startTime, endTime, allDay: false }], min);

  it('endsAt = endTime; sem fim (ou fim antes do início) = início + 30 min; perto da meia-noite dá a volta', () => {
    expect(now('09:00', '10:15', 9 * 60 + 5)).toMatchObject({ state: 'now', endsAt: '10:15', endsIn: 70 });
    expect(now('10:26', null, 10 * 60 + 27)).toMatchObject({ state: 'now', endsAt: '10:56', endsIn: 29 });
    expect(now('10:00', '09:00', 10 * 60 + 1)).toMatchObject({ state: 'now', endsAt: '10:30' });
    expect(now('23:50', null, 23 * 60 + 55)).toMatchObject({ state: 'now', endsAt: '00:20' });
  });

  it('na virada do minuto o item que terminou dá lugar ao próximo', () => {
    const occ = [
      { title: 'A', startTime: '10:00', endTime: '10:30', allDay: false },
      { title: 'B', startTime: '10:45', endTime: null, allDay: false },
    ];
    expect(liveStatus(occ, 10 * 60 + 29)).toMatchObject({ state: 'now', endsIn: 1 });
    expect(liveStatus(occ, 10 * 60 + 30)).toMatchObject({ state: 'next', startsIn: 15 });
  });

  it('msToNextMinute cai logo depois da virada do minuto do relógio', () => {
    expect(msToNextMinute(new Date(2026, 11, 4, 10, 0, 59, 990))).toBe(30);
    expect(msToNextMinute(new Date(2026, 11, 4, 10, 0, 0, 0))).toBe(60_020);
    expect(msToNextMinute(new Date(2026, 11, 4, 10, 0, 30, 0))).toBe(30_020);
    expect(msToNextMinute(new Date(Number.NaN))).toBe(60_020);
  });
});

describe('planSessionGroups', () => {
  const s = (date: string, completed = false, startTime: string | null = '19:00') => ({ date, completed, startTime });
  it('separa atrasadas, próximas e feitas na ordem certa', () => {
    const g = planSessionGroups([s('2026-12-05'), s('2026-12-01', true), s('2026-11-28'), s('2026-12-03'), s('2026-11-30', true), s('2026-12-03', false, '07:00')], '2026-12-03');
    expect(g.late.map((x) => x.date)).toEqual(['2026-11-28']);
    expect(g.upcoming.map((x) => `${x.date} ${x.startTime}`)).toEqual(['2026-12-03 07:00', '2026-12-03 19:00', '2026-12-05 19:00']);
    expect(g.done.map((x) => x.date)).toEqual(['2026-12-01', '2026-11-30']);
  });
  it('lista vazia', () => {
    expect(planSessionGroups([], '2026-12-03')).toEqual({ late: [], upcoming: [], done: [] });
  });
});

describe('planProgressText', () => {
  it('singular, plural e total zero', () => {
    expect(planProgressText(3, 40)).toBe('3 de 40 sessões · 8%');
    expect(planProgressText(0, 1)).toBe('0 de 1 sessão · 0%');
    expect(planProgressText(0, 0)).toBe('0 de 0 sessões · 0%');
  });
});
