import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

/** BUG-QA-G1 — o limite de tentativas do login vale também para pedidos paralelos ou em voo. */

// Segura as próximas verificações de senha (scrypt já concluído) até `release()`.
const hold = vi.hoisted(() => ({ gate: null as Promise<void> | null, reached: () => {} }));
vi.mock('../src/lib/crypto.js', async (original) => {
  const real = await original<typeof import('../src/lib/crypto.js')>();
  return {
    ...real,
    verifyPassword: async (password: string, stored: string) => {
      const { gate, reached } = hold;
      const ok = await real.verifyPassword(password, stored);
      if (gate) {
        reached();
        await gate;
      }
      return ok;
    },
  };
});

let t: TestApp;
afterEach(async () => {
  hold.gate = null;
  await t?.close();
});

const EMAIL = 'davi@example.com';
const PASSWORD = 'senha-forte-123'; // do helper
const WRONG = 'senha-errada-000';
const login = (password: string, email = EMAIL) => t.req({ method: 'POST', url: '/api/auth/login', token: null, payload: { email, password } });
const reset = (loginPassword: string) => t.req({ method: 'POST', url: '/api/vault/reset', payload: { loginPassword, confirmation: 'APAGAR COFRE' } });
const sessions = () => t.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sessions')!.n;
const codes = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();

/** Dispara `n` pedidos e só volta quando todos terminaram o scrypt e estão esperando a liberação. */
async function inFlight<T>(n: number, request: () => Promise<T>) {
  let release!: () => void;
  let allReached!: () => void;
  let count = 0;
  const waiting = new Promise<void>((r) => (allReached = r));
  hold.gate = new Promise<void>((r) => (release = r));
  hold.reached = () => ++count === n && allReached();
  const result = Promise.all(Array.from({ length: n }, request));
  await waiting;
  hold.gate = null; // os pedidos seguintes passam direto
  return { release, result };
}

async function fail(n: number, email?: string) {
  for (let i = 0; i < n; i++) expect((await login(WRONG, email)).statusCode).toBe(401);
}

describe.each([
  ['e-mail cadastrado', EMAIL],
  ['e-mail inexistente', 'ninguem@example.com'],
])('palpites errados em paralelo — %s', (_name, email) => {
  it('12 juntos: só 5 são avaliados, os demais recebem 429', async () => {
    t = await createTestApp();
    const rs = await Promise.all(Array.from({ length: 12 }, () => login(WRONG, email)));
    expect(codes(rs)).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429, 429, 429]);
    for (const r of rs.filter((x) => x.statusCode === 429)) expect(r.json().error.code).toBe('TOO_MANY_REQUESTS');
    expect((await login(WRONG, email)).statusCode).toBe(429);
  });

  it('com 4 falhas anteriores, um lote de 5 só tem mais 1 avaliação', async () => {
    t = await createTestApp();
    await fail(4, email);
    const rs = await Promise.all(Array.from({ length: 5 }, () => login(WRONG, email)));
    expect(codes(rs)).toEqual([401, 429, 429, 429, 429]);
  });
});

describe('pedido em voo quando o limite é atingido', () => {
  it.each([
    ['certa', PASSWORD],
    ['errada', WRONG],
  ])('senha %s → 429, sem sessão nova e sem zerar o bloqueio', async (_name, password) => {
    t = await createTestApp();
    const before = sessions();
    const held = await inFlight(1, () => login(password));
    await fail(5);
    held.release();
    const [r] = await held.result;
    expect(r!.statusCode).toBe(429);
    expect(r!.json().error.code).toBe('TOO_MANY_REQUESTS');
    expect(sessions()).toBe(before);
    expect((await login(PASSWORD)).statusCode).toBe(429); // bloqueio intacto
    t.clock.advance(16 * 60_000);
    expect((await login(PASSWORD)).statusCode).toBe(200);
  });

  it('reset sem Cofre com a senha certa → 429; as falhas do login contam para ele', async () => {
    t = await createTestApp();
    const held = await inFlight(1, () => reset(PASSWORD));
    await fail(5);
    held.release();
    expect((await held.result)[0]!.statusCode).toBe(429);
    expect((await login(PASSWORD)).statusCode).toBe(429);
  });

  it('login certo em voo enquanto o reset sem Cofre esgota o limite → 429', async () => {
    t = await createTestApp();
    const held = await inFlight(1, () => login(PASSWORD));
    for (let i = 0; i < 5; i++) expect((await reset(WRONG)).statusCode).toBe(401);
    held.release();
    expect((await held.result)[0]!.statusCode).toBe(429);
  });
});

describe('verificações simultâneas por e-mail', () => {
  it('a 6ª é recusada antes do scrypt; outro e-mail não é afetado e as vagas são devolvidas', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    await t.req({ method: 'POST', url: '/api/auth/register', token: null, payload: { email: 'outra@example.com', name: 'Outra', password: PASSWORD } });
    const held = await inFlight(5, () => login(PASSWORD));
    expect((await login(PASSWORD)).statusCode).toBe(429);
    expect((await login(PASSWORD, 'outra@example.com')).statusCode).toBe(200);
    held.release();
    expect(codes(await held.result)).toEqual([200, 200, 200, 200, 200]);
    expect((await login(PASSWORD)).statusCode).toBe(200); // a recusa por simultaneidade não conta como falha
  });
});

it('um acerto fora do limite continua zerando o contador', async () => {
  t = await createTestApp();
  await fail(4);
  expect((await login(PASSWORD)).statusCode).toBe(200);
  await fail(4);
  expect((await login(PASSWORD)).statusCode).toBe(200);
});
