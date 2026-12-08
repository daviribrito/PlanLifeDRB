import { afterEach, describe, expect, it } from 'vitest';
import { weekProgress } from '../src/modules/habits/habit-stats.js';
import { checkinLocalTime } from '../src/modules/habits/habits.service.js';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * Etapa 3 da reformulação visual (Hábitos) — `GET /habits/weekly`, `GET /habits/checkin-times` e a hora do check-in
 * no histórico. Relógio padrão do helper: terça 2026-12-01 12:00 em São Paulo (15:00 UTC); semana atual começa 2026-11-30.
 */

let t: TestApp;
afterEach(async () => t?.close());

type Week = { weekStart: string; weekEnd: string; done: number; target: number; percent: number };
const get = (url: string, token?: string) => t.req({ method: 'GET', url, ...(token ? { token } : {}) });
const create = async (payload: object, token?: string) => {
  const r = await t.req({ method: 'POST', url: '/api/habits', payload, ...(token ? { token } : {}) });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id as string;
};
const check = async (id: string, dates: string[], token?: string) => {
  for (const d of dates) {
    const r = await t.req({ method: 'PUT', url: `/api/habits/${id}/checkins/${d}`, ...(token ? { token } : {}) });
    expect(r.statusCode, r.body).toBe(200);
  }
};
const weekly = async (qs = '') => {
  const r = await get(`/api/habits/weekly${qs}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as { weeks: { weekStart: string; weekEnd: string }[]; habits: { habitId: string; weeks: Week[] }[]; totals: Week[] };
};
const counts = (ws: Week[]) => ws.map((w) => [w.weekStart, w.done, w.target, w.percent]);

describe('GET /habits/weekly', () => {
  it('conta sem dados: 12 semanas em ordem, terminando na semana de hoje, sem hábitos e totais zerados', async () => {
    t = await createTestApp();
    const w = await weekly();
    expect(w.weeks).toHaveLength(12);
    expect(w.weeks.at(-1)).toEqual({ weekStart: '2026-11-30', weekEnd: '2026-12-06' });
    expect(w.weeks[0]).toEqual({ weekStart: '2026-09-14', weekEnd: '2026-09-20' });
    expect(w.habits).toEqual([]);
    expect(w.totals.every((x) => x.done === 0 && x.target === 0 && x.percent === 0)).toBe(true);
  });

  it.each([
    ['?weeks=0', 400],
    ['?weeks=54', 400],
    ['?weeks=abc', 400],
    ['?weeks=2.5', 400],
    ['?to=2026-02-30', 400],
    ['?to=01/12/2026', 400],
    ['?extra=1', 400],
    ['?weeks=1', 200],
    ['?weeks=53', 200],
  ])('limites da consulta %s → %i', async (qs, status) => {
    t = await createTestApp();
    expect((await get(`/api/habits/weekly${qs}`)).statusCode).toBe(status);
  });

  it('`to` no passado escolhe a semana final (qualquer dia da semana serve)', async () => {
    t = await createTestApp();
    const w = await weekly('?weeks=2&to=2026-11-22'); // domingo
    expect(w.weeks).toEqual([
      { weekStart: '2026-11-09', weekEnd: '2026-11-15' },
      { weekStart: '2026-11-16', weekEnd: '2026-11-22' },
    ]);
  });

  it('diário criado no meio do período: semanas antes do início têm meta 0; a do início conta só dali em diante', async () => {
    t = await createTestApp();
    const id = await create({ name: 'Ler', frequencyType: 'daily', startDate: '2026-11-18' }); // quarta
    await check(id, ['2026-11-18', '2026-11-19', '2026-11-24', '2026-11-25', '2026-11-30', '2026-12-01']);
    const w = await weekly('?weeks=4');
    expect(counts(w.habits[0]!.weeks)).toEqual([
      ['2026-11-09', 0, 0, 0],
      ['2026-11-16', 2, 5, 40],
      ['2026-11-23', 2, 7, 29],
      ['2026-11-30', 2, 7, 29],
    ]);
    // a semana atual é a mesma de `stats.thisWeek`, que o Início usa
    const detail = (await get(`/api/habits/${id}`)).json();
    expect(detail.stats.thisWeek).toEqual({ done: 2, target: 7, percent: 29 });
  });

  it('dias específicos: só contam check-ins nos dias programados', async () => {
    t = await createTestApp();
    const id = await create({ name: 'Treino', frequencyType: 'weekdays', weekdays: [1, 3, 5], startDate: '2026-11-01' });
    await check(id, ['2026-11-30', '2026-12-01']); // segunda (programada) e terça (não programada)
    const w = await weekly('?weeks=1');
    expect(counts(w.habits[0]!.weeks)).toEqual([['2026-11-30', 1, 3, 33]]);
  });

  it('x vezes por semana: meta x a partir da semana do início, qualquer dia conta, excesso limitado no total', async () => {
    t = await createTestApp();
    const a = await create({ name: 'Violão', frequencyType: 'times_per_week', timesPerWeek: 3, startDate: '2026-11-25' });
    const b = await create({ name: 'Ler', frequencyType: 'daily', startDate: '2026-11-23' });
    await check(a, ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
    await check(b, ['2026-11-23']);
    const w = await weekly('?weeks=2&to=2026-11-29');
    expect(counts(w.habits[0]!.weeks)).toEqual([
      ['2026-11-16', 0, 0, 0],
      ['2026-11-23', 4, 3, 100],
    ]);
    // total: min(4,3) + 1 = 4 de 3 + 7 = 10
    expect(counts(w.totals)).toEqual([
      ['2026-11-16', 0, 0, 0],
      ['2026-11-23', 4, 10, 40],
    ]);
  });

  it('check-in desfeito sai da contagem; hábito arquivado sai da comparação', async () => {
    t = await createTestApp();
    const a = await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-30' });
    const b = await create({ name: 'B', frequencyType: 'daily', startDate: '2026-11-30' });
    await check(a, ['2026-11-30', '2026-12-01']);
    await check(b, ['2026-12-01']);
    await t.req({ method: 'DELETE', url: `/api/habits/${a}/checkins/2026-12-01` });
    await t.req({ method: 'PATCH', url: `/api/habits/${b}`, payload: { archived: true } });
    const w = await weekly('?weeks=1');
    expect(w.habits.map((h) => h.habitId)).toEqual([a]);
    expect(counts(w.habits[0]!.weeks)).toEqual([['2026-11-30', 1, 7, 14]]);
    expect(counts(w.totals)).toEqual([['2026-11-30', 1, 7, 14]]);
  });

  it('isolamento: hábitos e check-ins de outro usuário nunca entram', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    const other = (await t.req({ method: 'POST', url: '/api/auth/register', token: null, payload: { email: 'outra@example.com', name: 'O', password: 'outra-senha-777' } })).json().token as string;
    const theirs = await create({ name: 'Dela', frequencyType: 'daily', startDate: '2026-11-30' }, other);
    await check(theirs, ['2026-11-30', '2026-12-01'], other);
    const mine = await weekly('?weeks=1');
    expect(mine.habits).toEqual([]);
    expect(counts(mine.totals)).toEqual([['2026-11-30', 0, 0, 0]]);
    const r = (await get('/api/habits/weekly?weeks=1', other)).json();
    expect(r.habits).toHaveLength(1);
    expect(r.totals[0].done).toBe(2);
  });
});

describe('BUG-QA-N1: regra única da semana atual (weekly = stats.thisWeek = Início)', () => {
  // semana atual: seg 2026-11-30 … dom 2026-12-06; hoje é terça 2026-12-01
  const freqs = {
    daily: { frequencyType: 'daily' },
    weekdays: { frequencyType: 'weekdays', weekdays: [1, 3, 5] }, // seg, qua, sex
    x3: { frequencyType: 'times_per_week', timesPerWeek: 3 },
  } as const;
  const starts = {
    segunda: ['2026-11-30', ['2026-11-30', '2026-12-01']],
    'meio da semana (hoje)': ['2026-12-01', ['2026-12-01']],
    'meio da semana (quinta, futuro)': ['2026-12-03', []],
    'semana que vem': ['2026-12-07', []],
  } as const;
  // [done, target, percent] esperados na semana atual
  const expected: Record<keyof typeof freqs, Record<keyof typeof starts, [number, number, number]>> = {
    daily: { segunda: [2, 7, 29], 'meio da semana (hoje)': [1, 6, 17], 'meio da semana (quinta, futuro)': [0, 4, 0], 'semana que vem': [0, 0, 0] },
    // terça não é programada: o check-in de 01/12 não conta
    weekdays: { segunda: [1, 3, 33], 'meio da semana (hoje)': [0, 2, 0], 'meio da semana (quinta, futuro)': [0, 1, 0], 'semana que vem': [0, 0, 0] },
    // x vezes: meta cheia já na semana do início; 0 só quando a semana inteira é anterior ao início
    x3: { segunda: [2, 3, 67], 'meio da semana (hoje)': [1, 3, 33], 'meio da semana (quinta, futuro)': [0, 3, 0], 'semana que vem': [0, 0, 0] },
  };

  it('3 frequências × 4 inícios: os três lugares dão o mesmo número, e o total do Início = total do weekly', async () => {
    t = await createTestApp();
    const ids = new Map<string, [number, number, number]>();
    for (const [fk, f] of Object.entries(freqs) as [keyof typeof freqs, (typeof freqs)[keyof typeof freqs]][]) {
      for (const [sk, [startDate, checks]] of Object.entries(starts) as [keyof typeof starts, (typeof starts)[keyof typeof starts]][]) {
        const id = await create({ name: `${fk} ${sk}`, ...f, startDate });
        await check(id, [...checks]);
        ids.set(id, expected[fk][sk]);
      }
    }
    const w = await weekly('?weeks=1');
    const habits = (await get('/api/habits')).json() as { id: string; name: string; stats: { thisWeek: { done: number; target: number; percent: number } } }[];
    const wp = (await get('/api/dashboard/week-progress')).json() as { habits: { habitId: string; done: number; target: number; percent: number }[] };
    const dash = (await get('/api/dashboard')).json().weekProgress as typeof wp;
    for (const h of habits) {
      const exp = ids.get(h.id)!;
      const cur = w.habits.find((x) => x.habitId === h.id)!.weeks[0]!;
      expect([cur.done, cur.target, cur.percent], `weekly ${h.name}`).toEqual(exp);
      expect([h.stats.thisWeek.done, h.stats.thisWeek.target, h.stats.thisWeek.percent], `thisWeek ${h.name}`).toEqual(exp);
      for (const [label, src] of [['week-progress', wp], ['dashboard', dash]] as const) {
        const x = src.habits.find((y) => y.habitId === h.id)!;
        expect([x.done, x.target, x.percent], `${label} ${h.name}`).toEqual(exp);
      }
    }
    const done = wp.habits.reduce((a, h) => a + Math.min(h.done, h.target), 0);
    const target = wp.habits.reduce((a, h) => a + h.target, 0);
    expect([w.totals[0]!.done, w.totals[0]!.target]).toEqual([done, target]);
    expect([done, target]).toEqual([7, 32]); // 3+1+3 de 17+6+9
  });

  it('"x vezes" com início adiado para a semana que vem: check-in antigo desta semana não conta em nenhum lugar', async () => {
    t = await createTestApp();
    const id = await create({ name: '3x', frequencyType: 'times_per_week', timesPerWeek: 3, startDate: '2026-11-30' });
    await check(id, ['2026-11-30', '2026-12-01']);
    expect((await t.req({ method: 'PATCH', url: `/api/habits/${id}`, payload: { startDate: '2026-12-07' } })).statusCode).toBe(200);
    expect((await get(`/api/habits/${id}`)).json().stats.thisWeek).toEqual({ done: 0, target: 0, percent: 0 });
    expect((await weekly('?weeks=1')).habits[0]!.weeks[0]).toMatchObject({ done: 0, target: 0, percent: 0 });
    expect((await get('/api/dashboard/week-progress')).json().habits[0]).toMatchObject({ done: 0, target: 0, percent: 0 });
  });

  it('"Hábitos de hoje" do Início: "x vezes" ainda não começado fica fora (como diário); começado hoje entra', async () => {
    t = await createTestApp();
    const future = await create({ name: '3x futuro', frequencyType: 'times_per_week', timesPerWeek: 3, startDate: '2026-12-07' });
    await create({ name: 'diário futuro', frequencyType: 'daily', startDate: '2026-12-07' });
    const now = await create({ name: '3x hoje', frequencyType: 'times_per_week', timesPerWeek: 3, startDate: '2026-12-01' });
    const habits = (await get('/api/dashboard')).json().habits as { total: number; items: { id: string }[] };
    expect(habits.items.map((h) => h.id)).toEqual([now]);
    expect(habits.total).toBe(1);
    expect(habits.items.some((h) => h.id === future)).toBe(false);
  });
});

describe('hora do check-in', () => {
  it('histórico: `time` local quando registrado no próprio dia; nulo em marcação retroativa e em dia sem check-in', async () => {
    t = await createTestApp();
    const id = await create({ name: 'Ler', frequencyType: 'daily', startDate: '2026-11-25' });
    await check(id, ['2026-11-29', '2026-12-01']);
    const hist = (await get(`/api/habits/${id}/history?from=2026-11-29&to=2026-12-01`)).json();
    expect(hist.days.map((d: { date: string; time: string | null }) => [d.date, d.time])).toEqual([
      ['2026-11-29', null], // registrado em 01/12
      ['2026-11-30', null], // sem check-in
      ['2026-12-01', '12:00'], // 15:00 UTC em São Paulo
    ]);
  });

  it('desfazer e refazer registra a hora nova', async () => {
    t = await createTestApp();
    const id = await create({ name: 'Ler', frequencyType: 'daily', startDate: '2026-11-25' });
    await check(id, ['2026-12-01']);
    t.clock.advance(3 * 3600_000);
    await check(id, ['2026-12-01']); // repetir não muda a hora do primeiro registro
    const at = async () => (await get(`/api/habits/${id}/history?from=2026-12-01&to=2026-12-01`)).json().days[0].time;
    expect(await at()).toBe('12:00');
    await t.req({ method: 'DELETE', url: `/api/habits/${id}/checkins/2026-12-01` });
    await check(id, ['2026-12-01']);
    expect(await at()).toBe('15:00');
  });

  it('checkin-times: grade dia da semana × hora, total e com hora; fuso do usuário', async () => {
    t = await createTestApp();
    const a = await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-20' });
    const b = await create({ name: 'B', frequencyType: 'daily', startDate: '2026-11-20' });
    await check(a, ['2026-12-01', '2026-11-28']); // a 2ª é retroativa
    t.clock.advance(8 * 3600_000); // 20:00 em São Paulo
    await check(b, ['2026-12-01']);
    const r = await get('/api/habits/checkin-times?from=2026-11-01&to=2026-12-01');
    expect(r.statusCode, r.body).toBe(200);
    const body = r.json();
    expect(body).toMatchObject({ from: '2026-11-01', to: '2026-12-01', timezone: 'America/Sao_Paulo', total: 3, withTime: 2 });
    expect(body.grid).toHaveLength(7);
    expect(body.grid[2][12]).toBe(1); // terça, 12h
    expect(body.grid[2][20]).toBe(1); // terça, 20h
    expect(body.grid.flat().reduce((x: number, y: number) => x + y, 0)).toBe(2);
    const onlyB = (await get(`/api/habits/checkin-times?from=2026-11-01&to=2026-12-01&habitId=${b}`)).json();
    expect([onlyB.total, onlyB.withTime, onlyB.grid[2][20]]).toEqual([1, 1, 1]);

    // em UTC o mesmo registro do hábito B cai às 23h do mesmo dia
    expect((await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { timezone: 'UTC' } })).statusCode).toBe(200);
    const utc = (await get('/api/habits/checkin-times?from=2026-11-01&to=2026-12-01')).json();
    expect([utc.timezone, utc.grid[2][15], utc.grid[2][23]]).toEqual(['UTC', 1, 1]);
    // em Tóquio os dois registros já são de 02/12: deixam de ter hora para o check-in de 01/12
    await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { timezone: 'Asia/Tokyo' } });
    const tokyo = (await get('/api/habits/checkin-times?from=2026-11-01&to=2026-12-01')).json();
    expect([tokyo.total, tokyo.withTime]).toEqual([3, 0]);
  });

  it('checkin-times: conta sem dados, padrão de 90 dias e limites', async () => {
    t = await createTestApp();
    const empty = (await get('/api/habits/checkin-times')).json();
    expect(empty).toMatchObject({ from: '2026-09-03', to: '2026-12-01', total: 0, withTime: 0 });
    expect(empty.grid.flat().every((n: number) => n === 0)).toBe(true);
    for (const qs of ['?from=2026-12-02&to=2026-12-01', '?from=2025-01-01&to=2026-12-01', '?from=x', '?extra=1', '?habitId=']) {
      expect((await get(`/api/habits/checkin-times${qs}`)).statusCode, qs).toBe(400);
    }
    expect((await get('/api/habits/checkin-times?from=2025-11-30&to=2026-12-01')).statusCode).toBe(200); // 366 dias
  });

  it('checkin-times: hábito de outro usuário → 404; os check-ins dele nunca entram na grade', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    const other = (await t.req({ method: 'POST', url: '/api/auth/register', token: null, payload: { email: 'outra@example.com', name: 'O', password: 'outra-senha-777' } })).json().token as string;
    const theirs = await create({ name: 'Dela', frequencyType: 'daily', startDate: '2026-11-30' }, other);
    await check(theirs, ['2026-12-01'], other);
    expect((await get(`/api/habits/checkin-times?habitId=${theirs}`)).statusCode).toBe(404);
    expect((await get('/api/habits/checkin-times')).json().total).toBe(0);
  });

  it('funções puras: hora nula para registro inválido ou de outro dia; início corrompido não lança', () => {
    expect(checkinLocalTime('2026-12-01', '2026-12-01T15:00:00.000Z', 'America/Sao_Paulo')).toBe('12:00');
    expect(checkinLocalTime('2026-12-01', '2026-12-02T02:59:00.000Z', 'America/Sao_Paulo')).toBe('23:59');
    expect(checkinLocalTime('2026-12-01', '2026-12-02T03:00:00.000Z', 'America/Sao_Paulo')).toBeNull();
    expect(checkinLocalTime('2026-12-01', 'lixo', 'America/Sao_Paulo')).toBeNull();
    const h = { frequencyType: 'daily' as const, weekdays: null, timesPerWeek: null, startDate: 'corrompido' };
    expect(weekProgress(h, new Set(['2026-12-01']), '2026-11-30')).toEqual({ done: 0, target: 0, percent: 0 });
  });
});
