import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

const weeklyGym = {
  title: 'Academia',
  kind: 'workout',
  date: '2026-11-30',
  startTime: '07:00',
  endTime: '08:00',
  recurrence: { freq: 'weekly', byWeekday: [1, 3, 5] },
};

async function create(payload: object) {
  const res = await t.req({ method: 'POST', url: '/api/routine/events', payload });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe('rotina: eventos', () => {
  it('cria, busca, atualiza e exclui um evento simples', async () => {
    t = await createTestApp();
    const ev = await create({ title: 'Dentista', date: '2026-12-03', startTime: '14:00', endTime: '15:00', important: true });
    expect(ev).toMatchObject({ title: 'Dentista', kind: 'event', allDay: false, important: true, recurrence: null });

    const upd = await t.req({ method: 'PATCH', url: `/api/routine/events/${ev.id}`, payload: { title: 'Dentista (retorno)' } });
    expect(upd.json().title).toBe('Dentista (retorno)');
    expect(upd.json().important).toBe(true);

    expect((await t.req({ method: 'DELETE', url: `/api/routine/events/${ev.id}` })).statusCode).toBe(204);
    expect((await t.req({ method: 'GET', url: `/api/routine/events/${ev.id}` })).statusCode).toBe(404);
  });

  it('valida horários e recorrência', async () => {
    t = await createTestApp();
    const bad = [
      { title: 'x', date: '2026-12-01', startTime: '10:00', endTime: '09:00' },
      { title: 'x', date: '2026-12-01', endTime: '09:00' },
      { title: 'x', date: '2026-02-30' },
      { title: 'x', date: '2026-12-01', recurrence: { freq: 'daily', until: '2026-11-01' } },
      { title: 'x', date: '2026-12-01', recurrence: { freq: 'daily', until: '2026-12-10', count: 3 } },
    ];
    for (const payload of bad) {
      const res = await t.req({ method: 'POST', url: '/api/routine/events', payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it('isola dados entre usuários', async () => {
    t = await createTestApp();
    const ev = await create({ title: 'Privado', date: '2026-12-01' });
    const { token: otherToken } = await t.createOtherUser({ email: 'b@example.com', name: 'B' });
    const res = await t.req({ method: 'GET', url: `/api/routine/events/${ev.id}`, token: otherToken });
    expect(res.statusCode).toBe(404);
  });
});

describe('rotina: visões semanal/diária', () => {
  it('mostra a semana (seg→dom) com eventos recorrentes e de dia inteiro', async () => {
    t = await createTestApp();
    await create(weeklyGym);
    await create({ title: 'Aniversário', date: '2026-12-02' });

    const week = (await t.req({ method: 'GET', url: '/api/routine/week?date=2026-12-02' })).json();
    expect(week.weekStart).toBe('2026-11-30');
    expect(week.weekEnd).toBe('2026-12-06');
    expect(week.today).toBe('2026-12-01');
    expect(week.days).toHaveLength(7);
    const wed = week.days[2];
    expect(wed.occurrences.map((o: { title: string }) => o.title)).toEqual(['Aniversário', 'Academia']); // dia inteiro primeiro
    expect(week.days.flatMap((d: { occurrences: unknown[] }) => d.occurrences)).toHaveLength(4);
  });

  it('dia atual usa o fuso do usuário e traz resumo', async () => {
    t = await createTestApp({ now: '2026-12-02T01:00:00Z' }); // ainda 01/12 22:00 em São Paulo
    await create({ title: 'Estudar', kind: 'study', date: '2026-12-01', startTime: '19:00', endTime: '21:00' });
    const day = (await t.req({ method: 'GET', url: '/api/routine/day' })).json();
    expect(day.date).toBe('2026-12-01');
    expect(day.summary).toEqual({ total: 1, completed: 0, pendingTasks: 1, plannedMinutes: 120 });
  });

  it('range limita a 366 dias', async () => {
    t = await createTestApp();
    const res = await t.req({ method: 'GET', url: '/api/routine/range?from=2026-01-01&to=2027-06-01' });
    expect(res.statusCode).toBe(400);
  });

  it('detecta conflitos de horário', async () => {
    t = await createTestApp();
    await create(weeklyGym);
    const c = (await t.req({ method: 'GET', url: '/api/routine/conflicts?date=2026-12-02&startTime=07:30&endTime=09:00' })).json();
    expect(c).toHaveLength(1);
    const none = (await t.req({ method: 'GET', url: '/api/routine/conflicts?date=2026-12-02&startTime=08:00&endTime=09:00' })).json();
    expect(none).toHaveLength(0);
  });
});

describe('rotina: edição de séries (this / following / all)', () => {
  it('exclui só uma ocorrência', async () => {
    t = await createTestApp();
    const ev = await create(weeklyGym);
    const del = await t.req({ method: 'DELETE', url: `/api/routine/events/${ev.id}?scope=this&occurrence=2026-12-02` });
    expect(del.statusCode).toBe(204);
    const range = (await t.req({ method: 'GET', url: '/api/routine/range?from=2026-11-30&to=2026-12-06' })).json();
    expect(range.map((o: { date: string }) => o.date)).toEqual(['2026-11-30', '2026-12-04']);
  });

  it('edita só uma ocorrência (vira evento avulso)', async () => {
    t = await createTestApp();
    const ev = await create(weeklyGym);
    const res = await t.req({
      method: 'PATCH',
      url: `/api/routine/events/${ev.id}?scope=this&occurrence=2026-12-02`,
      payload: { startTime: '18:00', endTime: '19:00' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ date: '2026-12-02', startTime: '18:00', recurrence: null });
    const range = (await t.req({ method: 'GET', url: '/api/routine/range?from=2026-12-02&to=2026-12-02' })).json();
    expect(range).toHaveLength(1);
    expect(range[0].startTime).toBe('18:00');
  });

  it('edita desta em diante dividindo a série', async () => {
    t = await createTestApp();
    const ev = await create(weeklyGym);
    const res = await t.req({
      method: 'PATCH',
      url: `/api/routine/events/${ev.id}?scope=following&occurrence=2026-12-07`,
      payload: { title: 'Academia (novo treino)' },
    });
    expect(res.statusCode, res.body).toBe(200);
    const range = (await t.req({ method: 'GET', url: '/api/routine/range?from=2026-11-30&to=2026-12-13' })).json();
    const titles = range.map((o: { date: string; title: string }) => `${o.date} ${o.title}`);
    expect(titles).toEqual([
      '2026-11-30 Academia',
      '2026-12-02 Academia',
      '2026-12-04 Academia',
      '2026-12-07 Academia (novo treino)',
      '2026-12-09 Academia (novo treino)',
      '2026-12-11 Academia (novo treino)',
    ]);
    const original = (await t.req({ method: 'GET', url: `/api/routine/events/${ev.id}` })).json();
    expect(original.recurrence.until).toBe('2026-12-06');
  });

  it('rejeita ocorrência inexistente', async () => {
    t = await createTestApp();
    const ev = await create(weeklyGym);
    const res = await t.req({ method: 'DELETE', url: `/api/routine/events/${ev.id}?scope=this&occurrence=2026-12-01` });
    expect(res.statusCode).toBe(400);
  });
});

describe('rotina: conclusão de ocorrências', () => {
  it('marca e desmarca ocorrência concluída', async () => {
    t = await createTestApp();
    const ev = await create(weeklyGym);
    const done = await t.req({ method: 'POST', url: `/api/routine/events/${ev.id}/occurrences/2026-12-02/complete` });
    expect(done.json().completed).toBe(true);
    let day = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-02' })).json();
    expect(day.occurrences[0].completed).toBe(true);

    await t.req({ method: 'DELETE', url: `/api/routine/events/${ev.id}/occurrences/2026-12-02/complete` });
    day = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-02' })).json();
    expect(day.occurrences[0].completed).toBe(false);

    const bad = await t.req({ method: 'POST', url: `/api/routine/events/${ev.id}/occurrences/2026-12-03/complete` });
    expect(bad.statusCode).toBe(400);
  });
});

describe('rotina: planos de estudo', () => {
  const plan = {
    title: 'Estudar Programação',
    startDate: '2026-12-01',
    duration: { value: 3, unit: 'months' },
    weekdays: [1, 2, 3, 4, 5],
    startTime: '19:00',
    endTime: '21:00',
    topics: [{ title: 'Lógica' }, { title: 'JavaScript', hours: 3 }, { title: 'Node.js', hours: 2 }],
    reviewEvery: 5,
  };

  it('pré-visualiza sem gravar e aponta conflitos', async () => {
    t = await createTestApp();
    await create({ title: 'Inglês', date: '2026-12-02', startTime: '20:00', endTime: '21:00' });
    const res = await t.req({ method: 'POST', url: '/api/routine/plans/study/preview', payload: plan });
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body.endDate).toBe('2027-02-28');
    expect(body.conflicts).toEqual([{ date: '2026-12-02', with: ['Inglês'] }]);
    expect((await t.req({ method: 'GET', url: '/api/routine/plans' })).json()).toHaveLength(0);
  });

  it('cria o plano com sessões na agenda, acompanha progresso e exclui em cascata', async () => {
    t = await createTestApp();
    const res = await t.req({ method: 'POST', url: '/api/routine/plans/study', payload: plan });
    expect(res.statusCode, res.body).toBe(201);
    const { plan: created } = res.json();
    expect(created.source).toBe('manual');
    expect(created.stats.totalSessions).toBeGreaterThan(60);
    expect(created.stats.nextSession.date).toBe('2026-12-01');

    const day = (await t.req({ method: 'GET', url: '/api/routine/day?date=2026-12-01' })).json();
    expect(day.occurrences[0]).toMatchObject({ kind: 'study', startTime: '19:00', planId: created.id });
    await t.req({ method: 'POST', url: `/api/routine/events/${day.occurrences[0].eventId}/occurrences/2026-12-01/complete` });

    const detail = (await t.req({ method: 'GET', url: `/api/routine/plans/${created.id}` })).json();
    expect(detail.stats.completedSessions).toBe(1);
    expect(detail.sessions.length).toBe(created.stats.totalSessions);

    expect((await t.req({ method: 'DELETE', url: `/api/routine/plans/${created.id}` })).statusCode).toBe(204);
    expect((await t.req({ method: 'GET', url: '/api/routine/events' })).json()).toHaveLength(0);
  });

  it('edita nome e descrição do plano; sessões com o nome antigo acompanham', async () => {
    t = await createTestApp();
    const { plan: created } = (
      await t.req({ method: 'POST', url: '/api/routine/plans/study', payload: { ...plan, topics: [], duration: { value: 2, unit: 'weeks' } } })
    ).json();
    const res = await t.req({ method: 'PATCH', url: `/api/routine/plans/${created.id}`, payload: { title: 'Programação Web', description: 'Front e back' } });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ title: 'Programação Web', description: 'Front e back' });
    const events = (await t.req({ method: 'GET', url: '/api/routine/events' })).json();
    expect(events[0].title).toBe('Programação Web');
    expect(res.json().stats.totalSessions).toBe(created.stats.totalSessions);

    // descrição vazia ou null limpa; só a descrição não mexe no nome
    const cleared = await t.req({ method: 'PATCH', url: `/api/routine/plans/${created.id}`, payload: { description: '' } });
    expect(cleared.json()).toMatchObject({ title: 'Programação Web', description: null });
  });

  it('PATCH do plano: validação, plano de outro usuário e inexistente', async () => {
    t = await createTestApp();
    const { plan: created } = (await t.req({ method: 'POST', url: '/api/routine/plans/study', payload: plan })).json();
    const url = `/api/routine/plans/${created.id}`;
    for (const payload of [{}, { title: '   ' }, { title: 'x'.repeat(201) }, { title: 'ok', foo: 1 }, { description: 3 }]) {
      expect((await t.req({ method: 'PATCH', url, payload })).statusCode, JSON.stringify(payload)).toBe(400);
    }
    const other = await t.createOtherUser({ email: 'outro@exemplo.com', name: 'Outro' });
    expect((await t.req({ method: 'PATCH', url, payload: { title: 'invadido' }, token: other.token })).statusCode).toBe(404);
    expect((await t.req({ method: 'PATCH', url: '/api/routine/plans/00000000-0000-4000-8000-000000000000', payload: { title: 'x' } })).statusCode).toBe(404);
    expect((await t.req({ method: 'GET', url })).json().title).toBe(plan.title);
  });

  it('Início mostra o plano que ainda vai começar, com status, além do que está em andamento', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/routine/plans/study', payload: { ...plan, title: 'Futuro', startDate: '2026-12-10' } });
    await t.req({ method: 'POST', url: '/api/routine/plans/study', payload: { ...plan, title: 'Agora' } });
    const plans = (await t.req({ method: 'GET', url: '/api/dashboard' })).json().plans;
    expect(plans.map((p: { title: string; status: string }) => [p.title, p.status])).toEqual([
      ['Agora', 'active'],
      ['Futuro', 'upcoming'],
    ]);
    expect(plans[1]).toMatchObject({ startDate: '2026-12-10', completedSessions: 0 });
    expect(plans[1].totalSessions).toBeGreaterThan(0);
  });

  it('plano sem tópicos vira um evento recorrente', async () => {
    t = await createTestApp();
    const res = await t.req({
      method: 'POST',
      url: '/api/routine/plans/study',
      payload: { ...plan, topics: [], duration: { value: 2, unit: 'weeks' }, skipDates: ['2026-12-03'] },
    });
    expect(res.statusCode, res.body).toBe(201);
    const events = (await t.req({ method: 'GET', url: '/api/routine/events' })).json();
    expect(events).toHaveLength(1);
    expect(events[0].recurrence).toMatchObject({ freq: 'weekly', until: '2026-12-14' });
    expect(res.json().plan.stats.totalSessions).toBe(9);
  });
});
