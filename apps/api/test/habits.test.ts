import { afterEach, describe, expect, it } from 'vitest';
import { computeStats, weekExpected } from '../src/modules/habits/habit-stats.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

describe('habit-stats (puro)', () => {
  it('streak diário: hoje pendente não quebra a sequência', () => {
    const h = { frequencyType: 'daily' as const, weekdays: null, timesPerWeek: null, startDate: '2026-11-01' };
    const done = new Set(['2026-11-28', '2026-11-29', '2026-11-30']);
    const s = computeStats(h, done, '2026-12-01');
    expect(s.currentStreak).toBe(3);
    expect(s.longestStreak).toBe(3);
    expect(s.streakUnit).toBe('days');
  });

  it('streak por dias da semana ignora dias não programados', () => {
    // seg/qua/sex
    const h = { frequencyType: 'weekdays' as const, weekdays: [1, 3, 5], timesPerWeek: null, startDate: '2026-11-01' };
    const done = new Set(['2026-11-23', '2026-11-25', '2026-11-27', '2026-11-30']);
    const s = computeStats(h, done, '2026-12-01');
    expect(s.currentStreak).toBe(4);
    expect(s.thisWeek).toEqual({ done: 1, target: 3, percent: 33 });
  });

  it('weekExpected: ritmo pelos dias programados, não pelos 7 dias corridos', () => {
    const segSex = { frequencyType: 'weekdays' as const, weekdays: [1, 2, 3, 4, 5], timesPerWeek: null, startDate: '2026-11-01' };
    expect(weekExpected(segSex, '2026-12-22')).toBe(2); // terça: seg + ter
    expect(weekExpected(segSex, '2026-12-27')).toBe(5); // domingo: semana inteira
    const diario = { frequencyType: 'daily' as const, weekdays: null, timesPerWeek: null, startDate: '2026-12-23' };
    expect(weekExpected(diario, '2026-12-22')).toBe(0); // começa amanhã
    expect(weekExpected(diario, '2026-12-24')).toBe(2); // qua + qui
    const x3 = { frequencyType: 'times_per_week' as const, weekdays: null, timesPerWeek: 3, startDate: '2026-11-01' };
    expect(weekExpected(x3, '2026-12-21')).toBe(0); // segunda: 3 × 1/7 arredonda para 0
    expect(weekExpected(x3, '2026-12-24')).toBe(2); // quinta: 3 × 4/7
    expect(weekExpected(x3, '2026-12-27')).toBe(3);
  });

  it('streak semanal para "x vezes por semana"', () => {
    const h = { frequencyType: 'times_per_week' as const, weekdays: null, timesPerWeek: 2, startDate: '2026-11-01' };
    const done = new Set(['2026-11-17', '2026-11-19', '2026-11-24', '2026-11-26']);
    const s = computeStats(h, done, '2026-12-01');
    expect(s.streakUnit).toBe('weeks');
    expect(s.currentStreak).toBe(2); // semana atual (0/2) ainda em andamento
  });

  it('quebra a sequência quando falta um dia programado', () => {
    const h = { frequencyType: 'daily' as const, weekdays: null, timesPerWeek: null, startDate: '2026-11-01' };
    const s = computeStats(h, new Set(['2026-11-27', '2026-11-28', '2026-11-30', '2026-12-01']), '2026-12-01');
    expect(s.currentStreak).toBe(2);
    expect(s.longestStreak).toBe(2);
  });
});

describe('hábitos (API)', () => {
  it('lista o catálogo e cria a partir de um modelo', async () => {
    t = await createTestApp();
    const tpl = (await t.req({ method: 'GET', url: '/api/habits/templates' })).json();
    expect(tpl.map((x: { key: string }) => x.key)).toEqual(expect.arrayContaining(['english', 'gym', 'software-dev']));

    const res = await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'gym' } });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      name: 'Academia',
      frequencyType: 'weekdays',
      weekdays: [1, 3, 5],
      startDate: '2026-12-01',
      today: { date: '2026-12-01', scheduled: false, done: false },
    });
  });

  it('cria hábito personalizado e valida frequência', async () => {
    t = await createTestApp();
    const ok = await t.req({ method: 'POST', url: '/api/habits', payload: { name: 'Violão', frequencyType: 'times_per_week', timesPerWeek: 3 } });
    expect(ok.statusCode).toBe(201);
    const bad = await t.req({ method: 'POST', url: '/api/habits', payload: { name: 'X', frequencyType: 'weekdays' } });
    expect(bad.statusCode).toBe(400);
    const unknown = await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'nao-existe' } });
    expect(unknown.statusCode).toBe(400);
  });

  it('check-in, streak, histórico e desfazer', async () => {
    t = await createTestApp();
    const h = (await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'reading', startDate: '2026-11-25' } })).json();
    for (const d of ['2026-11-29', '2026-11-30', '2026-12-01']) {
      const r = await t.req({ method: 'PUT', url: `/api/habits/${h.id}/checkins/${d}`, payload: { value: 25 } });
      expect(r.statusCode, r.body).toBe(200);
    }
    const got = (await t.req({ method: 'GET', url: `/api/habits/${h.id}` })).json();
    expect(got.stats.currentStreak).toBe(3);
    expect(got.today.done).toBe(true);

    const future = await t.req({ method: 'PUT', url: `/api/habits/${h.id}/checkins/2026-12-02` });
    expect(future.statusCode).toBe(400);
    const beforeStart = await t.req({ method: 'PUT', url: `/api/habits/${h.id}/checkins/2026-11-20` });
    expect(beforeStart.statusCode).toBe(400);

    const hist = (await t.req({ method: 'GET', url: `/api/habits/${h.id}/history?from=2026-11-28&to=2026-12-01` })).json();
    expect(hist.days.map((d: { done: boolean }) => d.done)).toEqual([false, true, true, true]);
    expect(hist.days[3].value).toBe(25);

    const un = (await t.req({ method: 'DELETE', url: `/api/habits/${h.id}/checkins/2026-12-01` })).json();
    expect(un.today.done).toBe(false);
    expect(un.stats.currentStreak).toBe(2);
  });

  it('agenda o hábito na rotina e sincroniza conclusão nos dois sentidos', async () => {
    t = await createTestApp();
    const h = (
      await t.req({
        method: 'POST',
        url: '/api/habits',
        payload: { templateKey: 'english', schedule: { startTime: '07:30', endTime: '08:00' } },
      })
    ).json();
    expect(h.linkedEventId).toBeTruthy();

    const week = (await t.req({ method: 'GET', url: '/api/routine/week?date=2026-12-01' })).json();
    const occ = week.days.flatMap((d: { occurrences: { habitId: string }[] }) => d.occurrences).filter((o: { habitId: string }) => o.habitId === h.id);
    expect(occ).toHaveLength(4); // ter→sex (começa hoje, terça)

    // concluir na agenda => check-in no hábito
    await t.req({ method: 'POST', url: `/api/routine/events/${h.linkedEventId}/occurrences/2026-12-01/complete` });
    expect((await t.req({ method: 'GET', url: `/api/habits/${h.id}` })).json().today.done).toBe(true);

    // desfazer no hábito => desmarca na agenda
    await t.req({ method: 'DELETE', url: `/api/habits/${h.id}/checkins/2026-12-01` });
    const day = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-01' })).json();
    expect(day.occurrences[0].completed).toBe(false);

    // excluir hábito remove o bloco da agenda
    await t.req({ method: 'DELETE', url: `/api/habits/${h.id}` });
    expect((await t.req({ method: 'GET', url: '/api/routine/events' })).json()).toHaveLength(0);
  });

  it('check-in pelo hábito conclui a ocorrência na agenda só nos dias em que ela existe', async () => {
    t = await createTestApp();
    const h = (
      await t.req({
        method: 'POST',
        url: '/api/habits',
        payload: { templateKey: 'english', startDate: '2026-11-23', schedule: { startTime: '07:30', endTime: '08:00' } },
      })
    ).json();
    // ocorrência de 27/11 removida da série; 29/11 é domingo (fora dos dias do hábito)
    await t.req({ method: 'DELETE', url: `/api/routine/events/${h.linkedEventId}?scope=this&occurrence=2026-11-27` });
    for (const d of ['2026-11-26', '2026-11-27', '2026-11-29', '2026-12-01']) {
      expect((await t.req({ method: 'PUT', url: `/api/habits/${h.id}/checkins/${d}` })).statusCode).toBe(200);
    }
    const completions = (await t.ctx.adb.asService((db) => db.all<{ date: string }>('SELECT date FROM planlifedrb.event_completions WHERE event_id = $1 ORDER BY date', [h.linkedEventId]))).map((r) => r.date);
    expect(completions).toEqual(['2026-11-26', '2026-12-01']);

    await t.req({ method: 'DELETE', url: `/api/habits/${h.id}/checkins/2026-11-26` });
    expect(await t.ctx.adb.asService((db) => db.all('SELECT date FROM planlifedrb.event_completions WHERE event_id = $1', [h.linkedEventId]))).toHaveLength(1);
  });

  it('arquiva e lista hábitos de hoje', async () => {
    t = await createTestApp();
    const a = (await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'meditation' } })).json();
    await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'gym' } }); // não é terça
    const today = (await t.req({ method: 'GET', url: '/api/habits/today' })).json();
    expect(today.total).toBe(1);

    await t.req({ method: 'PATCH', url: `/api/habits/${a.id}`, payload: { archived: true } });
    expect((await t.req({ method: 'GET', url: '/api/habits' })).json()).toHaveLength(1);
    expect((await t.req({ method: 'GET', url: '/api/habits?archived=true' })).json()).toHaveLength(2);
  });
});
