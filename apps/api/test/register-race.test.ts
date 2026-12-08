import { afterEach, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

/** BUG-QA-I1 e BUG-QA-I2 — cadastros simultâneos, com scrypt real. */

let t: TestApp;
afterEach(async () => t?.close());

const register = (email: string) =>
  t.app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, name: 'X', password: 'senha-forte-123' } });
const start = async (registration: 'first-user' | 'open' | 'closed') => {
  t = await createTestApp({ config: { registration }, register: false });
};
const count = (table: 'users' | 'sessions') => t.ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
const codes = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();

it('first-user: de 4 cadastros simultâneos só 1 vale; os outros recebem o erro de sempre e nenhuma sessão', async () => {
  await start('first-user');
  const rs = await Promise.all(['a', 'b', 'c', 'd'].map((x) => register(`${x}@example.com`)));
  expect(codes(rs)).toEqual([201, 403, 403, 403]);
  const late = await register('e@example.com'); // recusado na conferência inicial, sem corrida
  for (const r of rs.filter((x) => x.statusCode === 403)) expect(r.json()).toEqual(late.json());
  expect([count('users'), count('sessions')]).toEqual([1, 1]);
});

it('open: e-mails diferentes ao mesmo tempo criam todos', async () => {
  await start('open');
  expect(codes(await Promise.all(['a', 'b', 'c'].map((x) => register(`${x}@example.com`))))).toEqual([201, 201, 201]);
  expect(count('users')).toBe(3);
});

it('closed: cadastros simultâneos são todos recusados', async () => {
  await start('closed');
  expect(codes(await Promise.all(['a', 'b'].map((x) => register(`${x}@example.com`))))).toEqual([403, 403]);
  expect(count('users')).toBe(0);
});

it('open: mesmo e-mail ao mesmo tempo (caixa diferente) → o mesmo 409 do e-mail já cadastrado', async () => {
  await start('open');
  const rs = await Promise.all([register('dup@example.com'), register('DUP@example.com')]);
  expect(codes(rs)).toEqual([201, 409]);
  expect(rs.find((r) => r.statusCode === 409)!.json()).toEqual((await register('dup@example.com')).json());
  expect([count('users'), count('sessions')]).toEqual([1, 1]);
});

it.each([
  ['outra restrição UNIQUE', 'CREATE UNIQUE INDEX qa_name ON users(name)'],
  ['erro de gatilho', "CREATE TRIGGER qa_boom BEFORE INSERT ON users WHEN NEW.email LIKE 'b@%' BEGIN SELECT RAISE(ABORT, 'users.email'); END"],
])('outro erro de banco não vira 409 (%s)', async (_name, sql) => {
  await start('open');
  t.ctx.db.raw.exec(sql);
  expect((await register('a@example.com')).statusCode).toBe(201);
  expect((await register('b@example.com')).statusCode).toBe(500);
  expect(count('users')).toBe(1);
});
