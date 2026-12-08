import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

/** BUG-QA-H1 — limite de tentativas da troca de senha e pedidos em voo durante a troca. */

// Segura as próximas verificações de senha (ou gerações de hash), já concluídas, até `release()`.
const hold = vi.hoisted(() => ({ verify: null as (() => Promise<void>) | null, hash: null as (() => Promise<void>) | null }));
vi.mock('../src/lib/crypto.js', async (original) => {
  const real = await original<typeof import('../src/lib/crypto.js')>();
  return {
    ...real,
    verifyPassword: async (password: string, stored: string) => {
      const wait = hold.verify;
      const ok = await real.verifyPassword(password, stored);
      await wait?.();
      return ok;
    },
    hashPassword: async (password: string) => {
      const wait = hold.hash;
      const hash = await real.hashPassword(password);
      await wait?.();
      return hash;
    },
  };
});

let t: TestApp;
afterEach(async () => {
  hold.verify = hold.hash = null;
  await t?.close();
});

const EMAIL = 'davi@example.com';
const PASSWORD = 'senha-forte-123'; // do helper
const NEW = 'nova-senha-456';
const WRONG = 'senha-errada-000';
const login = (password: string) => t.req({ method: 'POST', url: '/api/auth/login', token: null, payload: { email: EMAIL, password } });
const change = (currentPassword: string, newPassword = NEW, token?: string) =>
  t.req({ method: 'POST', url: '/api/auth/password', payload: { currentPassword, newPassword }, ...(token ? { token } : {}) });
const reset = (loginPassword: string, token?: string) =>
  t.req({ method: 'POST', url: '/api/vault/reset', payload: { loginPassword, confirmation: 'APAGAR COFRE' }, ...(token ? { token } : {}) });
const me = async (token?: string) => (await t.req({ method: 'GET', url: '/api/auth/me', ...(token ? { token } : {}) })).statusCode;
const sessions = () => t.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sessions')!.n;
const codes = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();
async function newSession() {
  const r = await login(PASSWORD);
  expect(r.statusCode).toBe(200);
  return r.json().token as string;
}

/** Dispara `n` pedidos e só volta quando todos terminaram o scrypt do `point` e estão esperando a liberação. */
async function inFlight<T>(n: number, request: (i: number) => Promise<T>, point: 'verify' | 'hash' = 'verify') {
  let release!: () => void;
  let allReached!: () => void;
  let count = 0;
  const waiting = new Promise<void>((r) => (allReached = r));
  const gate = new Promise<void>((r) => (release = r));
  hold[point] = () => {
    if (++count === n) allReached();
    return gate;
  };
  const result = Promise.all(Array.from({ length: n }, (_, i) => request(i)));
  await waiting;
  hold[point] = null; // os pedidos seguintes passam direto
  return { release, result };
}

describe('limite de tentativas da senha atual', () => {
  it('5 erradas → 400 (contrato mantido); a 6ª → 429 mesmo com a senha certa; libera depois de 15 min', async () => {
    t = await createTestApp();
    for (let i = 0; i < 5; i++) {
      const r = await change(WRONG);
      expect(r.statusCode).toBe(400);
      expect(r.json().error).toMatchObject({ code: 'BAD_REQUEST', message: 'Senha atual incorreta' });
    }
    for (const password of [WRONG, PASSWORD]) {
      const r = await change(password);
      expect(r.statusCode).toBe(429);
      expect(r.json().error.code).toBe('TOO_MANY_REQUESTS');
    }
    expect(await me()).toBe(200); // a sessão continua válida
    t.clock.advance(16 * 60_000);
    expect((await change(PASSWORD)).statusCode).toBe(204);
  });

  it('o contador é o mesmo do login e do reset sem Cofre: alternar rotas não dá tentativas extras', async () => {
    t = await createTestApp();
    expect((await login(WRONG)).statusCode).toBe(401);
    expect((await login(WRONG)).statusCode).toBe(401);
    expect((await reset(WRONG)).statusCode).toBe(401);
    expect((await change(WRONG)).statusCode).toBe(400);
    expect((await change(WRONG)).statusCode).toBe(400);
    for (const r of [await change(WRONG), await login(PASSWORD), await reset(PASSWORD)]) expect(r.statusCode).toBe(429);
  });

  it('12 palpites em paralelo: só 5 são avaliados, os demais recebem 429', async () => {
    t = await createTestApp();
    const rs = await Promise.all(Array.from({ length: 12 }, () => change(WRONG)));
    expect(codes(rs)).toEqual([400, 400, 400, 400, 400, 429, 429, 429, 429, 429, 429, 429]);
  });

  it('com 4 falhas, um lote de 5 só tem mais 1 avaliação', async () => {
    t = await createTestApp();
    for (let i = 0; i < 4; i++) await change(WRONG);
    expect(codes(await Promise.all(Array.from({ length: 5 }, () => change(WRONG))))).toEqual([400, 429, 429, 429, 429]);
  });

  it('senha certa em voo quando o limite é atingido → 429, nada muda e o bloqueio fica', async () => {
    t = await createTestApp();
    const held = await inFlight(1, () => change(PASSWORD));
    for (let i = 0; i < 5; i++) await change(WRONG);
    held.release();
    expect((await held.result)[0]!.statusCode).toBe(429);
    expect((await login(PASSWORD)).statusCode).toBe(429);
    t.clock.advance(16 * 60_000);
    expect((await login(PASSWORD)).statusCode).toBe(200);
  });

  it('teto de 5 verificações simultâneas, somado ao login; a recusa não conta como falha', async () => {
    t = await createTestApp();
    const held = await inFlight(5, (i) => (i < 3 ? change(WRONG) : login(PASSWORD)));
    expect((await change(PASSWORD)).statusCode).toBe(429);
    expect((await login(PASSWORD)).statusCode).toBe(429);
    held.release();
    await held.result;
    expect((await change(PASSWORD)).statusCode).toBe(204); // vagas devolvidas
  });

  it('corpo inválido não conta; trocar a senha zera o contador; outra conta não é afetada', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    const other = await t.req({ method: 'POST', url: '/api/auth/register', token: null, payload: { email: 'outra@example.com', name: 'Outra', password: PASSWORD } });
    for (let i = 0; i < 6; i++) expect((await change(WRONG, 'curta')).statusCode).toBe(400);
    for (let i = 0; i < 4; i++) await change(WRONG);
    expect((await change(PASSWORD)).statusCode).toBe(204);
    for (let i = 0; i < 5; i++) expect((await change(WRONG)).statusCode).toBe(400);
    expect((await change(NEW)).statusCode).toBe(429);
    expect((await change(PASSWORD, NEW, other.json().token)).statusCode).toBe(204);
  });
});

describe('pedidos em voo durante a troca', () => {
  it('login com a senha antiga no meio da verificação não abre sessão depois da troca', async () => {
    t = await createTestApp();
    const held = await inFlight(1, () => login(PASSWORD));
    expect((await change(PASSWORD)).statusCode).toBe(204);
    const before = sessions();
    held.release();
    const [r] = await held.result;
    expect(r!.statusCode).toBe(401);
    expect(r!.json().error).toMatchObject({ code: 'UNAUTHORIZED', message: 'E-mail ou senha inválidos' });
    expect(sessions()).toBe(before);
    expect((await login(NEW)).statusCode).toBe(200);
  });

  it('login com a senha antiga concluído enquanto o hash novo é gerado é revogado pela troca', async () => {
    t = await createTestApp();
    const held = await inFlight(1, () => change(PASSWORD), 'hash');
    const token = await newSession();
    held.release();
    expect((await held.result)[0]!.statusCode).toBe(204);
    expect(await me(token)).toBe(401);
    expect(await me()).toBe(200);
  });

  it.each(['verify', 'hash'] as const)('duas trocas com a mesma senha atual (espera em %s): só uma vale', async (point) => {
    t = await createTestApp();
    const b = await newSession();
    const tries = [
      { token: t.token, password: 'nova-senha-do-a' },
      { token: b, password: 'nova-senha-do-b' },
    ];
    const held = await inFlight(2, (i) => change(PASSWORD, tries[i]!.password, tries[i]!.token), point);
    held.release();
    const rs = await held.result;
    expect(codes(rs)).toEqual([204, 400]);
    expect(rs.find((r) => r.statusCode === 400)!.json().error.message).toBe('Senha atual incorreta');
    const won = rs.findIndex((r) => r.statusCode === 204);
    // A sessão de quem trocou continua; a outra cai; vale a senha de quem recebeu 204.
    expect(await me(tries[won]!.token)).toBe(200);
    expect(await me(tries[1 - won]!.token)).toBe(401);
    expect((await login(tries[won]!.password)).statusCode).toBe(200);
    expect((await login(tries[1 - won]!.password)).statusCode).toBe(401);
  });

  it.each([
    ['com Cofre', true],
    ['sem Cofre', false],
  ])('reset do Cofre confirmado com a senha antiga em voo (%s) → 401 e nada é apagado', async (_name, withVault) => {
    t = await createTestApp();
    if (withVault) await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: 'palavra-mestre-de-teste' } });
    const rows = () => t.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM vault_config')!.n;
    const other = await newSession();
    const held = await inFlight(1, () => reset(PASSWORD, other));
    expect((await change(PASSWORD)).statusCode).toBe(204);
    held.release();
    const [r] = await held.result;
    expect(r!.statusCode).toBe(401);
    expect(r!.json().error.code).toBe('INVALID_LOGIN_PASSWORD');
    expect(rows()).toBe(withVault ? 1 : 0);
  });
});
