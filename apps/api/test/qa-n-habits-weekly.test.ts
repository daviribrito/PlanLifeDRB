import { afterEach, describe, expect, it } from 'vitest';
import type { FetchFn } from '../src/context.js';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * QA (2026-12-04) — etapa 3 da reformulação (Hábitos, backend): `GET /habits/weekly`, `GET /habits/checkin-times`
 * e `time` no histórico. Verificação independente da do dev (`habits-weekly.test.ts`).
 * Relógio do helper: terça 2026-12-01 12:00 em São Paulo (15:00 UTC).
 */

let t: TestApp;
afterEach(async () => t?.close());

type Week = { weekStart: string; weekEnd: string; done: number; target: number; percent: number };
type Weekly = { weeks: { weekStart: string; weekEnd: string }[]; habits: { habitId: string; startDate: string; weeks: Week[] }[]; totals: Week[] };
const get = (url: string, token?: string) => t.req({ method: 'GET', url, ...(token ? { token } : {}) });
const create = async (payload: object, token?: string) => {
  const r = await t.req({ method: 'POST', url: '/api/habits', payload, ...(token ? { token } : {}) });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; linkedEventId: string | null };
};
const check = async (id: string, dates: string[]) => {
  for (const d of dates) {
    const r = await t.req({ method: 'PUT', url: `/api/habits/${id}/checkins/${d}` });
    expect(r.statusCode, r.body).toBe(200);
  }
};
const weekly = async (qs = '') => {
  const r = await get(`/api/habits/weekly${qs}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as Weekly;
};
const times = async (qs = '') => {
  const r = await get(`/api/habits/checkin-times${qs}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as { from: string; to: string; timezone: string; total: number; withTime: number; grid: number[][] };
};
const histTime = async (id: string, d: string) => (await get(`/api/habits/${id}/history?from=${d}&to=${d}`)).json().days[0].time as string | null;
const setTz = async (tz: string) => expect((await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { timezone: tz } })).statusCode).toBe(200);
const sumGrid = (g: number[][]) => g.flat().reduce((a, b) => a + b, 0);

describe('QA weekly — semanas', () => {
  it('`to` em qualquer dia da semana (seg..dom) dá a mesma semana final; semanas contínuas de 7 dias', async () => {
    t = await createTestApp();
    for (const to of ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']) {
      const w = await weekly(`?weeks=3&to=${to}`);
      expect(w.weeks.at(-1), to).toEqual({ weekStart: '2026-11-23', weekEnd: '2026-11-29' });
    }
    const w53 = await weekly('?weeks=53');
    expect(w53.weeks).toHaveLength(53);
    for (let i = 0; i < 53; i++) {
      const s = new Date(`${w53.weeks[i]!.weekStart}T00:00:00Z`);
      expect(s.getUTCDay()).toBe(1); // segunda
      const e = new Date(`${w53.weeks[i]!.weekEnd}T00:00:00Z`);
      expect((e.getTime() - s.getTime()) / 86400000).toBe(6);
      if (i > 0) expect((s.getTime() - new Date(`${w53.weeks[i - 1]!.weekStart}T00:00:00Z`).getTime()) / 86400000).toBe(7);
    }
    expect(w53.totals.map((x) => x.weekStart)).toEqual(w53.weeks.map((x) => x.weekStart));
  });

  it('virada de ano: semana que cruza 31/12 → 01/01 e ano bissexto', async () => {
    t = await createTestApp();
    expect((await weekly('?weeks=3&to=2027-01-01')).weeks).toEqual([
      { weekStart: '2026-12-14', weekEnd: '2026-12-20' },
      { weekStart: '2026-12-21', weekEnd: '2026-12-27' },
      { weekStart: '2026-12-28', weekEnd: '2027-01-03' },
    ]);
    expect((await weekly('?weeks=1&to=2028-02-29')).weeks).toEqual([{ weekStart: '2028-02-28', weekEnd: '2028-03-05' }]);
    expect((await get('/api/habits/weekly?to=2027-02-29')).statusCode).toBe(400);
  });

  it('check-ins na semana da virada de ano contam na mesma semana', async () => {
    t = await createTestApp({ now: '2027-01-02T15:00:00.000Z' }); // sábado
    const { id } = await create({ name: 'Ler', frequencyType: 'daily', startDate: '2026-12-01' });
    await check(id, ['2026-12-28', '2026-12-31', '2027-01-01', '2027-01-02']);
    const w = await weekly('?weeks=2');
    expect(w.habits[0]!.weeks.map((x) => [x.weekStart, x.done, x.target])).toEqual([
      ['2026-12-21', 0, 7],
      ['2026-12-28', 4, 7],
    ]);
    const detail = (await get(`/api/habits/${id}`)).json();
    expect(detail.stats.thisWeek).toEqual({ done: 4, target: 7, percent: 57 });
  });
});

describe('QA weekly — metas e paridade com o Início', () => {
  it('cenário misto: semana atual = stats.thisWeek de cada hábito e total = weekProgress.habits do Início', async () => {
    t = await createTestApp();
    const daily = (await create({ name: 'Diário', frequencyType: 'daily', startDate: '2026-10-01' })).id;
    const wd = (await create({ name: 'Seg/Qua/Sex', frequencyType: 'weekdays', weekdays: [1, 3, 5], startDate: '2026-12-01' })).id; // começa terça
    const x3 = (await create({ name: '3x', frequencyType: 'times_per_week', timesPerWeek: 3, startDate: '2026-11-01' })).id;
    const late = (await create({ name: 'Começa quinta', frequencyType: 'daily', startDate: '2026-12-03' })).id; // futuro dentro da semana
    const arch = (await create({ name: 'Arquivado', frequencyType: 'daily', startDate: '2026-10-01' })).id;
    await check(daily, ['2026-11-30', '2026-12-01', '2026-11-25']);
    await check(wd, ['2026-12-01']); // terça não programada
    await check(x3, ['2026-11-30', '2026-12-01', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27']); // 4 na semana passada
    await check(arch, ['2026-11-30', '2026-12-01']);
    await t.req({ method: 'PATCH', url: `/api/habits/${arch}`, payload: { archived: true } });

    const w = await weekly('?weeks=2');
    const byId = new Map(w.habits.map((h) => [h.habitId, h]));
    expect([...byId.keys()]).toEqual([daily, wd, x3, late]);
    expect(byId.get(wd)!.weeks.map((x) => [x.done, x.target])).toEqual([[0, 0], [0, 2]]); // qua+sex desta semana
    expect(byId.get(x3)!.weeks.map((x) => [x.done, x.target, x.percent])).toEqual([[4, 3, 100], [2, 3, 67]]);
    expect(byId.get(late)!.weeks.map((x) => [x.done, x.target, x.percent])).toEqual([[0, 0, 0], [0, 4, 0]]); // quinta a domingo

    const habits = (await get('/api/habits')).json() as { id: string; stats: { thisWeek: object } }[];
    for (const h of habits) {
      const cur = byId.get(h.id)!.weeks.at(-1)!;
      expect({ done: cur.done, target: cur.target, percent: cur.percent }, h.id).toEqual(h.stats.thisWeek);
    }

    // total da semana passada: min(4,3)=3 de 3 + 1 de 7 (diário) = 4/10
    expect(w.totals.map((x) => [x.done, x.target, x.percent])).toEqual([[4, 10, 40], [4, 16, 25]]); // atual: 2/7 + 0/2 + 2/3 + 0/4

    for (const url of ['/api/dashboard/week-progress', '/api/dashboard']) {
      const body = (await get(url)).json();
      const wp = url === '/api/dashboard' ? body.weekProgress : body;
      const hs = wp.habits as { habitId: string; done: number; target: number }[];
      expect(hs.map((h) => h.habitId).sort()).toEqual([...byId.keys()].sort());
      const done = hs.reduce((a, h) => a + Math.min(h.done, h.target), 0);
      const target = hs.reduce((a, h) => a + h.target, 0);
      const cur = w.totals.at(-1)!;
      expect([cur.done, cur.target, cur.percent], url).toEqual([done, target, Math.round((done / target) * 100)]);
    }
  });

  it('meta 0 em todas as semanas: sem NaN, percent 0 e JSON válido', async () => {
    t = await createTestApp();
    await create({ name: 'Futuro', frequencyType: 'daily', startDate: '2027-03-01' });
    const r = await get('/api/habits/weekly?weeks=53');
    expect(r.body).not.toMatch(/NaN|Infinity|"(done|target|percent)":null/);
    const w = r.json() as Weekly;
    expect(w.habits[0]!.weeks.every((x) => x.target === 0 && x.percent === 0 && x.done === 0)).toBe(true);
    expect(w.totals.every((x) => x.percent === 0)).toBe(true);
  });

  it('desarquivar devolve o hábito à comparação; excluir remove', async () => {
    t = await createTestApp();
    const a = (await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-30' })).id;
    await check(a, ['2026-12-01']);
    await t.req({ method: 'PATCH', url: `/api/habits/${a}`, payload: { archived: true } });
    expect((await weekly('?weeks=1')).habits).toEqual([]);
    await t.req({ method: 'PATCH', url: `/api/habits/${a}`, payload: { archived: false } });
    expect((await weekly('?weeks=1')).totals[0]!.done).toBe(1);
    expect((await t.req({ method: 'DELETE', url: `/api/habits/${a}` })).statusCode).toBe(204);
    expect((await weekly('?weeks=1')).habits).toEqual([]);
  });

  /** Risco citado pelo dev (item 5): x vezes por semana com início numa semana futura. Corrigido no BUG-QA-N1. */
  it('RISCO item 5: "x vezes" começando na semana que vem — weekly, stats.thisWeek e Início dão meta 0', async () => {
    t = await createTestApp();
    const id = (await create({ name: '3x futuro', frequencyType: 'times_per_week', timesPerWeek: 3, startDate: '2026-12-07' })).id;
    const w = await weekly('?weeks=1');
    const cur = w.habits[0]!.weeks[0]!;
    expect(cur).toMatchObject({ done: 0, target: 0, percent: 0 });
    const thisWeek = (await get(`/api/habits/${id}`)).json().stats.thisWeek;
    expect(thisWeek).toEqual({ done: cur.done, target: cur.target, percent: cur.percent });
    for (const url of ['/api/dashboard/week-progress', '/api/dashboard']) {
      const body = (await get(url)).json();
      const wp = url === '/api/dashboard' ? body.weekProgress : body;
      expect(wp.habits[0], url).toMatchObject({ done: cur.done, target: cur.target, percent: cur.percent });
      expect(w.totals[0], url).toMatchObject({ done: 0, target: 0, percent: 0 });
    }
    // daily com início futuro é coerente nos dois lados (meta 0)
    const d = (await create({ name: 'diário futuro', frequencyType: 'daily', startDate: '2026-12-07' })).id;
    expect((await get(`/api/habits/${d}`)).json().stats.thisWeek.target).toBe(0);
  });
});

describe('QA weekly / checkin-times — validação e forma', () => {
  it.each([
    ['/api/habits/weekly?weeks=10&extra=1', 400],
    ['/api/habits/weekly?weeks=1&weeks=2', 400],
    ['/api/habits/weekly?weeks=', 400],
    ['/api/habits/weekly?weeks=-1', 400],
    ['/api/habits/weekly?to=2026-12-01T00:00', 400],
    ['/api/habits/weekly?to=', 400],
    ['/api/habits/checkin-times?habitId=x&foo=bar', 400],
    ['/api/habits/checkin-times?to=2026-13-01', 400],
    ['/api/habits/checkin-times?from=2026-12-01&from=2026-11-01', 400],
    ['/api/habits/checkin-times?habitId=' + 'a'.repeat(65), 400],
    ['/api/habits/checkin-times?habitId=nao-existe', 404],
  ])('%s → %i', async (url, status) => {
    t = await createTestApp();
    const r = await get(url);
    expect(r.statusCode, r.body).toBe(status);
    expect(r.body).not.toMatch(/stack|SELECT|sqlite/i);
  });

  it('sem login → 401', async () => {
    t = await createTestApp();
    for (const url of ['/api/habits/weekly', '/api/habits/checkin-times']) {
      expect((await t.req({ method: 'GET', url, token: null })).statusCode).toBe(401);
    }
  });

  it('limites de intervalo do checkin-times: invertido 400, 367 dias de diferença 400, só `to` → 90 dias', async () => {
    t = await createTestApp();
    expect((await get('/api/habits/checkin-times?from=2026-12-01&to=2026-11-30')).statusCode).toBe(400);
    expect((await get('/api/habits/checkin-times?from=2025-11-29&to=2026-12-01')).statusCode).toBe(400);
    expect((await get('/api/habits/checkin-times?from=2025-11-30&to=2026-12-01')).statusCode).toBe(200);
    expect((await get('/api/habits/checkin-times?from=2026-12-01&to=2026-12-01')).statusCode).toBe(200);
    expect(await times('?to=2026-06-30')).toMatchObject({ from: '2026-04-02', to: '2026-06-30' });
    expect((await get('/api/habits/checkin-times?from=2025-01-01')).statusCode).toBe(400); // to = hoje → > 366
  });

  it('respostas só com os campos do contrato; nada de usuário/e-mail/ids internos', async () => {
    t = await createTestApp();
    const a = (await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-30', description: 'segredo-da-descricao' })).id;
    await check(a, ['2026-12-01']);
    const w = await weekly('?weeks=1');
    expect(Object.keys(w).sort()).toEqual(['habits', 'totals', 'weeks']);
    expect(Object.keys(w.habits[0]!).sort()).toEqual(['color', 'frequencyType', 'habitId', 'icon', 'name', 'startDate', 'weeks']);
    expect(Object.keys(w.habits[0]!.weeks[0]!).sort()).toEqual(['done', 'percent', 'target', 'weekEnd', 'weekStart']);
    const c = await times();
    expect(Object.keys(c).sort()).toEqual(['from', 'grid', 'timezone', 'to', 'total', 'withTime']);
    const raw = JSON.stringify(w) + JSON.stringify(c);
    expect(raw).not.toMatch(/davi@example|segredo-da-descricao|user_?id|created_?at|password/i);
    // history: contrato antigo + time
    const h = (await get(`/api/habits/${a}/history?from=2026-11-30&to=2026-12-01`)).json();
    expect(Object.keys(h).sort()).toEqual(['days', 'from', 'habitId', 'to']);
    expect(Object.keys(h.days[0]).sort()).toEqual(['date', 'done', 'note', 'scheduled', 'time', 'value']);
    expect(h.days[1]).toEqual({ date: '2026-12-01', scheduled: true, done: true, value: null, note: null, time: '12:00' });
    expect(h.days[0]).toEqual({ date: '2026-11-30', scheduled: true, done: false, value: null, note: null, time: null });
  });
});

describe('QA hora do check-in', () => {
  it('grade no fuso: São Paulo → Manaus (-1h) → UTC; retroativo fora da grade mas no total', async () => {
    t = await createTestApp();
    const a = (await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-01' })).id;
    t.clock.set('2026-12-01T10:30:00.000Z'); // 07:30 SP, terça
    await check(a, ['2026-12-01', '2026-11-15']); // 2ª retroativa
    let c = await times('?from=2026-11-01&to=2026-12-01');
    expect([c.timezone, c.total, c.withTime, c.grid[2]![7], sumGrid(c.grid)]).toEqual(['America/Sao_Paulo', 2, 1, 1, 1]);
    expect(await histTime(a, '2026-12-01')).toBe('07:30');
    expect(await histTime(a, '2026-11-15')).toBeNull();
    await setTz('America/Manaus');
    c = await times('?from=2026-11-01&to=2026-12-01');
    expect([c.timezone, c.grid[2]![6], sumGrid(c.grid)]).toEqual(['America/Manaus', 1, 1]);
    expect(await histTime(a, '2026-12-01')).toBe('06:30');
    await setTz('UTC');
    c = await times('?from=2026-11-01&to=2026-12-01');
    expect([c.grid[2]![10], sumGrid(c.grid)]).toEqual([1, 1]);
  });

  it('check-in logo depois da meia-noite local cai no dia/hora certos (01:00 UTC = 22:00 SP do dia anterior)', async () => {
    t = await createTestApp({ now: '2026-12-02T01:00:00.000Z' }); // terça 22:00 SP
    const a = (await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-01' })).id;
    await check(a, ['2026-12-01']);
    const c = await times('?from=2026-11-01&to=2026-12-01');
    expect([c.withTime, c.grid[2]![22]]).toEqual([1, 1]);
    expect(await histTime(a, '2026-12-01')).toBe('22:00');
  });

  it('repetir mantém a hora (mesmo mudando nota/valor); desfazer e refazer muda', async () => {
    t = await createTestApp();
    const a = (await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-01' })).id;
    await check(a, ['2026-12-01']);
    t.clock.advance(2 * 3600_000);
    const r = await t.req({ method: 'PUT', url: `/api/habits/${a}/checkins/2026-12-01`, payload: { value: 30, note: 'n' } });
    expect(r.statusCode).toBe(200);
    expect(await histTime(a, '2026-12-01')).toBe('12:00');
    await t.req({ method: 'DELETE', url: `/api/habits/${a}/checkins/2026-12-01` });
    expect(await histTime(a, '2026-12-01')).toBeNull();
    expect((await times()).total).toBe(0);
    await check(a, ['2026-12-01']);
    expect(await histTime(a, '2026-12-01')).toBe('14:00');
    expect((await times()).grid[2]![14]).toBe(1);
  });

  it('arquivados entram na grade; excluídos saem; habitId de arquivado responde', async () => {
    t = await createTestApp();
    const a = (await create({ name: 'A', frequencyType: 'daily', startDate: '2026-11-01' })).id;
    const b = (await create({ name: 'B', frequencyType: 'daily', startDate: '2026-11-01' })).id;
    await check(a, ['2026-12-01']);
    await check(b, ['2026-12-01']);
    await t.req({ method: 'PATCH', url: `/api/habits/${a}`, payload: { archived: true } });
    expect((await times()).withTime).toBe(2);
    expect((await times(`?habitId=${a}`)).withTime).toBe(1);
    await t.req({ method: 'DELETE', url: `/api/habits/${b}` });
    expect((await times()).total).toBe(1);
  });

  it('isolamento: habitId de outro usuário 404 também no histórico; grade dele não vaza', async () => {
    t = await createTestApp();
    const { token: other } = await t.createOtherUser({ email: 'outra@example.com', name: 'O' });
    const theirs = (await create({ name: 'Dela', frequencyType: 'daily', startDate: '2026-11-30' }, other)).id;
    await t.req({ method: 'PUT', url: `/api/habits/${theirs}/checkins/2026-12-01`, token: other });
    expect((await get(`/api/habits/checkin-times?habitId=${theirs}`)).statusCode).toBe(404);
    expect((await get(`/api/habits/${theirs}/history`)).statusCode).toBe(404);
    expect((await times()).total).toBe(0);
    expect((await weekly()).habits).toEqual([]);
    expect((await get('/api/habits/checkin-times', other)).json().withTime).toBe(1);
  });

  it('agenda: concluir ocorrência de hoje dá hora; concluir dia passado fica sem hora; desmarcar/remarcar muda a hora', async () => {
    t = await createTestApp();
    const h = await create({ name: 'Corrida', frequencyType: 'daily', startDate: '2026-11-25', schedule: { startTime: '07:00', endTime: '08:00' } });
    expect(h.linkedEventId).toBeTruthy();
    const ev = h.linkedEventId!;
    const done = (d: string) => t.req({ method: 'POST', url: `/api/routine/events/${ev}/occurrences/${d}/complete` });
    expect((await done('2026-12-01')).statusCode).toBe(200);
    expect((await done('2026-11-28')).statusCode).toBe(200);
    expect(await histTime(h.id, '2026-12-01')).toBe('12:00');
    expect(await histTime(h.id, '2026-11-28')).toBeNull();
    t.clock.advance(3600_000);
    await t.req({ method: 'DELETE', url: `/api/routine/events/${ev}/occurrences/2026-12-01/complete` });
    expect(await histTime(h.id, '2026-12-01')).toBeNull();
    await done('2026-12-01');
    expect(await histTime(h.id, '2026-12-01')).toBe('13:00');
    const c = await times('?from=2026-11-01&to=2026-12-01');
    expect([c.total, c.withTime, c.grid[2]![13]]).toEqual([2, 1, 1]);
  });

  it('assistente (checkin_habit, sem data = hoje) registra com a hora do momento', async () => {
    const queue: unknown[] = [];
    const fetchFn: FetchFn = async () => new Response(JSON.stringify(queue.shift()), { status: 200, headers: { 'content-type': 'application/json' } });
    t = await createTestApp({ fetch: fetchFn });
    expect((await t.req({ method: 'PUT', url: '/api/ai/settings', payload: { provider: 'gemini', apiKey: 'AIzaSy-test-key-1234' } })).statusCode).toBe(200);
    const id = (await create({ name: 'Ler', frequencyType: 'daily', startDate: '2026-11-01' })).id;
    t.clock.set('2026-12-01T21:15:00.000Z'); // 18:15 SP
    queue.push(
      { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'checkin_habit', args: { habitId: id } } }] } }] },
      { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'checkin_habit', args: { habitId: id, date: '2026-11-20' } } }] } }] },
      { candidates: [{ content: { role: 'model', parts: [{ text: 'Feito.' }] } }] },
    );
    const r = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'marquei leitura hoje e no dia 20' } });
    expect(r.statusCode, r.body).toBe(200);
    expect(await histTime(id, '2026-12-01')).toBe('18:15');
    expect(await histTime(id, '2026-11-20')).toBeNull();
  });
});

describe('QA desempenho (in-process)', () => {
  it('10 hábitos × ~3 anos de check-ins diários: weekly?weeks=53 e checkin-times de 366 dias', async () => {
    t = await createTestApp();
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) ids.push((await create({ name: `H${i}`, frequencyType: i % 3 === 0 ? 'times_per_week' : i % 3 === 1 ? 'weekdays' : 'daily', ...(i % 3 === 0 ? { timesPerWeek: 4 } : i % 3 === 1 ? { weekdays: [1, 2, 3, 4, 5] } : {}), startDate: '2023-12-01' })).id);
    const start = Date.UTC(2023, 11, 1);
    const end = Date.UTC(2026, 11, 1);
    let n = 0;
    await t.ctx.adb.asService(async (db) => {
      for (const id of ids) {
        for (let ms = start; ms <= end; ms += 86400000) {
          const d = new Date(ms).toISOString().slice(0, 10);
          await db.run('INSERT INTO planlifedrb.habit_checkins (habit_id, user_id, date, value, note, created_at) VALUES ($1, $2, $3, NULL, NULL, $4)', [id, t.userId, d, `${d}T${String(10 + (n % 12)).padStart(2, '0')}:00:00.000Z`]);
          n++;
        }
      }
    });
    expect(n).toBeGreaterThan(10_000);
    const timeIt = async (url: string) => {
      const samples: number[] = [];
      for (let i = 0; i < 5; i++) {
        const s = performance.now();
        const r = await get(url);
        samples.push(performance.now() - s);
        expect(r.statusCode, r.body).toBe(200);
      }
      return samples.sort((a, b) => a - b)[2]!;
    };
    const wk = await timeIt('/api/habits/weekly?weeks=53');
    const ct = await timeIt('/api/habits/checkin-times?from=2025-12-01&to=2026-12-01');
    const hist = await timeIt(`/api/habits/${ids[0]}/history?from=2025-12-01&to=2026-12-01`);
    console.log(`[QA perf] check-ins=${n} weekly53=${wk.toFixed(1)}ms checkinTimes366=${ct.toFixed(1)}ms history366=${hist.toFixed(1)}ms`);
    const c = await times('?from=2025-12-01&to=2026-12-01');
    expect(c.total).toBe(10 * 366);
    expect(c.withTime).toBe(10 * 366); // todos registrados entre 07h e 18h SP no próprio dia
    // Limite ajustável: 500 ms local; o CI usa PERF_BUDGET_MS maior porque o runner oscila (ver .github/workflows/ci.yml).
    const budget = Number(process.env.PERF_BUDGET_MS) || 500;
    expect(wk).toBeLessThan(budget);
    expect(ct).toBeLessThan(budget);
  }, 60_000);
});
