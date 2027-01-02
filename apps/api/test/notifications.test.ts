import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

// Relógio padrão: 2026-12-01 12:00 em São Paulo (15:00Z), terça-feira
const refresh = async () => (await t.req({ method: 'POST', url: '/api/notifications/refresh' })).json();
const list = async () => (await t.req({ method: 'GET', url: '/api/notifications' })).json() as Promise<{ id: string; type: string; title: string; severity: string; read: boolean; link: string | null }[]>;

describe('notificações', () => {
  it('avisa evento próximo dentro da antecedência e não duplica', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Reunião', date: '2026-12-01', startTime: '12:10', endTime: '13:00', reminderMinutes: 15 } });
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Mais tarde', date: '2026-12-01', startTime: '15:00' } });

    expect((await refresh()).created).toBe(1);
    expect((await refresh()).created).toBe(0); // idempotente
    const items = await list();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'event_upcoming', title: 'Em 10 min: Reunião', severity: 'info' });
  });

  it('eventos importantes de hoje e amanhã e tarefas atrasadas', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Prova', date: '2026-12-02', startTime: '08:00', important: true } });
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Pagar boleto', kind: 'task', date: '2026-12-01', startTime: '10:00', endTime: '10:30' } });
    await refresh();
    const titles = (await list()).map((n) => n.title).sort();
    expect(titles).toEqual(['Amanhã às 08:00: Prova', 'Tarefa pendente: Pagar boleto']);
  });

  it('não avisa ocorrências já concluídas', async () => {
    t = await createTestApp();
    const ev = (await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Boleto', kind: 'task', date: '2026-12-01', startTime: '09:00' } })).json();
    await t.req({ method: 'POST', url: `/api/routine/events/${ev.id}/occurrences/2026-12-01/complete` });
    expect((await refresh()).created).toBe(0);
  });

  it('hábito pendente só depois do horário de lembrete', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'reading', reminderTime: '21:00' } });
    expect((await refresh()).created).toBe(0);
    t.clock.set('2026-12-02T00:30:00Z'); // 21:30 em SP
    expect((await refresh()).created).toBe(1);
    expect((await list())[0]?.type).toBe('habit_pending');
  });

  it('alerta crítico de senhas vencidas no cofre', async () => {
    t = await createTestApp();
    // insere direto uma entrada antiga (metadados bastam para o alerta)
    await t.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.vault_entries (id, user_id, data_enc, created_at, password_changed_at, updated_at) VALUES ($1, $2, 'x', $3, $4, $5)`,
        ['00000000-0000-0000-0000-000000000001', t.userId, '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z'],
      ),
    );
    await refresh();
    const [n] = await list();
    expect(n).toMatchObject({ type: 'vault_expired', severity: 'critical', title: '1 senha(s) vencida(s) no cofre' });
    const count = (await t.req({ method: 'GET', url: '/api/notifications/count' })).json();
    expect(count).toEqual({ unread: 1, critical: 1 });
  });

  it('orçamento estourado e meta com prazo próximo', async () => {
    t = await createTestApp();
    await t.req({ method: 'PUT', url: '/api/finance/budgets', payload: { month: '2026-12', category: 'Lazer', limitCents: 10_000 } });
    await t.req({ method: 'POST', url: '/api/finance/transactions', payload: { type: 'expense', amountCents: 20_000, category: 'Lazer', date: '2026-12-01' } });
    await t.req({ method: 'POST', url: '/api/finance/goals', payload: { name: 'Viagem', kind: 'travel', targetCents: 500_000, deadline: '2026-12-20' } });
    await refresh();
    const types = (await list()).map((n) => n.type).sort();
    expect(types).toEqual(['budget_over', 'goal_deadline']);
  });

  it('avisos de meta (prazo perto e atrasada) abrem Finanças nas metas', async () => {
    t = await createTestApp();
    // prazo em 19 dias → goal_deadline; prazo em 6 meses sem nenhum aporte → goal_behind
    await t.req({ method: 'POST', url: '/api/finance/goals', payload: { name: 'Viagem', kind: 'travel', targetCents: 500_000, deadline: '2026-12-20' } });
    await t.req({ method: 'POST', url: '/api/finance/goals', payload: { name: 'Notebook', kind: 'other', targetCents: 800_000, deadline: '2027-06-01' } });
    await refresh();
    const goals = (await list()).filter((n) => n.type.startsWith('goal_'));
    expect(goals.map((n) => n.type).sort()).toEqual(['goal_behind', 'goal_deadline']);
    for (const n of goals) expect(n.link).toBe('/financas#metas');
  });

  it('marcar como lida, todas lidas, desmarcar e excluir', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'A', date: '2026-12-01', important: true } });
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'B', date: '2026-12-02', important: true } });
    await refresh();
    const [a, b] = await list();
    expect((await t.req({ method: 'POST', url: `/api/notifications/${a!.id}/read` })).json().read).toBe(true);
    expect((await t.req({ method: 'GET', url: '/api/notifications?unread=true' })).json()).toHaveLength(1);
    expect((await t.req({ method: 'POST', url: '/api/notifications/read-all' })).json().updated).toBe(1);
    expect((await t.req({ method: 'DELETE', url: `/api/notifications/${b!.id}/read` })).json().read).toBe(false);
    expect((await t.req({ method: 'DELETE', url: `/api/notifications/${b!.id}` })).statusCode).toBe(204);
    expect((await t.req({ method: 'DELETE', url: `/api/notifications/${b!.id}` })).statusCode).toBe(404);
  });
});

describe('dashboard: meta da semana', () => {
  it('porcentagem por hábito (2/5 = 40%) e por evento recorrente, mais o total', async () => {
    t = await createTestApp();
    const h = (
      await t.req({ method: 'POST', url: '/api/habits', payload: { name: 'Academia', frequencyType: 'weekdays', weekdays: [1, 2, 3, 4, 5], startDate: '2026-11-30' } })
    ).json();
    await t.req({ method: 'PUT', url: `/api/habits/${h.id}/checkins/2026-11-30` });
    await t.req({ method: 'PUT', url: `/api/habits/${h.id}/checkins/2026-12-01` });

    const ev = (
      await t.req({
        method: 'POST',
        url: '/api/routine/events',
        payload: { title: 'Inglês', kind: 'study', date: '2026-11-30', startTime: '07:00', endTime: '08:00', recurrence: { freq: 'weekly', byWeekday: [1, 3, 5] } },
      })
    ).json();
    await t.req({ method: 'POST', url: `/api/routine/events/${ev.id}/occurrences/2026-11-30/complete` });
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Avulso', date: '2026-12-02' } }); // não recorrente: fora

    const wp = (await t.req({ method: 'GET', url: '/api/dashboard/week-progress' })).json();
    expect(wp.weekStart).toBe('2026-11-30');
    expect(wp.habits[0]).toMatchObject({ name: 'Academia', done: 2, target: 5, percent: 40 });
    expect(wp.recurring).toEqual([expect.objectContaining({ title: 'Inglês', done: 1, total: 3, percent: 33 })]);
    expect(wp.overall).toEqual({ done: 3, target: 8, percent: 38 });
  });
});

describe('dashboard (Início)', () => {
  it('agrega rotina, hábitos, finanças, cofre, planos e notificações', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/routine/events', payload: { title: 'Almoço', date: '2026-12-01', startTime: '12:30', endTime: '13:30' } });
    await t.req({ method: 'POST', url: '/api/habits', payload: { templateKey: 'meditation' } });
    await t.req({ method: 'POST', url: '/api/finance/accounts', payload: { name: 'Conta', type: 'checking', initialBalanceCents: 123_400 } });
    await t.req({
      method: 'POST',
      url: '/api/routine/plans/study',
      payload: { title: 'Inglês', duration: { value: 1, unit: 'months' }, startTime: '07:00', endTime: '07:30', topics: [{ title: 'Gramática' }] },
    });

    const res = await t.req({ method: 'GET', url: '/api/dashboard' });
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json();
    expect(d.greeting).toBe('Boa tarde');
    expect(d.now).toMatchObject({ date: '2026-12-01', time: '12:00' });
    expect(d.routine.next.title).toBe('Almoço');
    expect(d.habits).toMatchObject({ done: 0, total: 1 });
    expect(d.finance.totalBalanceCents).toBe(123_400);
    expect(d.vault).toMatchObject({ configured: false, expiredCount: 0 });
    expect(d.plans).toHaveLength(1);
    expect(d.notifications).toMatchObject({ unread: 0 });
  });
});
