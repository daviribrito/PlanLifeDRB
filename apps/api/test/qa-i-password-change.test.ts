import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * QA (rodada I) — verificação independente do BUG-QA-H1, sem mocks de crypto: scrypt real e corridas reais.
 * PL-036, BUG-QA-I1 e BUG-QA-I2 estão no fim (já corrigidos); mais casos em `vault-setup-limit` e `register-race`.
 */
let t: TestApp;
afterEach(async () => {
  await t?.close();
});

const EMAIL = 'davi@example.com';
const PASSWORD = 'senha-forte-123';
const NEW = 'nova-senha-456';
const WRONG = 'senha-errada-000';
const login = (password: string, email = EMAIL) => t.req({ method: 'POST', url: '/api/auth/login', token: null, payload: { email, password } });
const change = (currentPassword: string, token?: string, newPassword = NEW) =>
  t.req({ method: 'POST', url: '/api/auth/password', payload: { currentPassword, newPassword }, ...(token ? { token } : {}) });
const reset = (loginPassword: string, token?: string) =>
  t.req({ method: 'POST', url: '/api/vault/reset', payload: { loginPassword, confirmation: 'APAGAR COFRE' }, ...(token ? { token } : {}) });
const meStatus = async (token: string) => (await t.req({ method: 'GET', url: '/api/auth/me', token })).statusCode;
const tally = (rs: { statusCode: number }[]) => {
  const o: Record<number, number> = {};
  for (const r of rs) o[r.statusCode] = (o[r.statusCode] ?? 0) + 1;
  return o;
};

describe('H1 (QA independente, scrypt real)', () => {
  it('rajada de 14 senhas erradas na troca: no máximo 5 avaliadas (400), resto 429; senha certa em seguida também 429', async () => {
    t = await createTestApp();
    const rs = await Promise.all(Array.from({ length: 14 }, () => change(WRONG)));
    const c = tally(rs);
    expect(c[400]).toBeLessThanOrEqual(5);
    expect((c[400] ?? 0) + (c[429] ?? 0)).toBe(14);
    expect((await change(PASSWORD)).statusCode).toBe(429);
    expect((await login(PASSWORD)).statusCode).toBe(429); // contador compartilhado
    expect(await meStatus(t.token)).toBe(200); // 400/429 nunca derrubam a sessão
  });

  it('senha certa misturada à rajada: nunca passa depois de atingido o limite', async () => {
    t = await createTestApp();
    const rs = await Promise.all([...Array.from({ length: 7 }, () => change(WRONG)), change(PASSWORD), ...Array.from({ length: 5 }, () => change(WRONG))]);
    const c = tally(rs);
    // 204 só é possível se a certa foi avaliada entre as 5 primeiras; nesse caso o contador foi zerado.
    expect((c[400] ?? 0) + (c[204] ?? 0)).toBeLessThanOrEqual(5 + (c[204] ? 5 : 0));
    expect(c[429]).toBeGreaterThan(0);
  });

  it('login com a senha antiga disparado junto da troca nunca deixa sessão válida (10 rodadas)', async () => {
    t = await createTestApp();
    let pw = PASSWORD;
    for (let i = 0; i < 10; i++) {
      const next = `senha-rodada-${i}-xyz`;
      const [lg, ch] = await Promise.all([login(pw), change(pw, t.token, next)]);
      expect(ch.statusCode).toBe(204);
      if (lg.statusCode === 200) expect(await meStatus(lg.json().token)).toBe(401);
      else expect([401, 429]).toContain(lg.statusCode);
      // a sessão que trocou continua, e a nova senha entra
      expect(await meStatus(t.token)).toBe(200);
      pw = next;
      expect((await login(pw)).statusCode).toBe(200);
    }
  }, 60_000);

  it('duas trocas simultâneas, mesma senha atual, sessões diferentes: só uma vale', async () => {
    t = await createTestApp();
    const second = (await login(PASSWORD)).json().token as string;
    const [a, b] = await Promise.all([change(PASSWORD, t.token, 'primeira-nova-111'), change(PASSWORD, second, 'segunda-nova-222')]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([204, 400]);
    const winner = a.statusCode === 204 ? 'primeira-nova-111' : 'segunda-nova-222';
    const loser = a.statusCode === 204 ? 'segunda-nova-222' : 'primeira-nova-111';
    expect((await login(loser)).statusCode).toBe(401);
    expect((await login(winner)).statusCode).toBe(200);
  });

  it('reset sem Cofre em corrida com a troca: a senha antiga não vale depois', async () => {
    t = await createTestApp();
    const second = (await login(PASSWORD)).json().token as string;
    const [ch, rs] = await Promise.all([change(PASSWORD, t.token), reset(PASSWORD, second)]);
    expect(ch.statusCode).toBe(204);
    // o reset é 200 (conferiu antes) ou 401/429; nunca pode aceitar depois da troca
    expect([200, 401, 429]).toContain(rs.statusCode);
    expect((await reset(PASSWORD)).statusCode).toBe(401);
  });

  it('reset COM Cofre configurado: senha antiga recusada depois da troca e usa o contador do Cofre', async () => {
    t = await createTestApp();
    const setup = await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: 'palavra-mestre-do-cofre-9' } });
    expect(setup.statusCode).toBe(200);
    expect((await change(PASSWORD)).statusCode).toBe(204);
    const r = await reset(PASSWORD);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('INVALID_LOGIN_PASSWORD');
    expect((await reset(NEW)).statusCode).toBe(200);
  });

  it('outro usuário não é afetado pelo bloqueio', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    const other = await t.app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'outra@example.com', name: 'Outra', password: 'outra-senha-777' } });
    expect(other.statusCode).toBe(201);
    const otherToken = other.json().token as string;
    for (let i = 0; i < 6; i++) await change(WRONG);
    expect((await change(PASSWORD)).statusCode).toBe(429);
    expect((await t.req({ method: 'POST', url: '/api/auth/password', token: otherToken, payload: { currentPassword: 'outra-senha-777', newPassword: 'outra-nova-888' } })).statusCode).toBe(204);
    expect((await login('outra-nova-888', 'outra@example.com')).statusCode).toBe(200);
  });

  it('troca normal: 204, revoga as outras sessões, mantém a atual', async () => {
    t = await createTestApp();
    const other = (await login(PASSWORD)).json().token as string;
    expect((await change(PASSWORD)).statusCode).toBe(204);
    expect(await meStatus(other)).toBe(401);
    expect(await meStatus(t.token)).toBe(200);
    expect((await login(PASSWORD)).statusCode).toBe(401);
    expect((await login(NEW)).statusCode).toBe(200);
  });

  it('o 429 traz mensagem clara e o status de resposta 429 sem derrubar sessão', async () => {
    t = await createTestApp();
    for (let i = 0; i < 5; i++) await change(WRONG);
    const r = await change(WRONG);
    expect(r.statusCode).toBe(429);
    expect(r.json().error.message).toMatch(/Muitas tentativas/);
  });
});

describe('H3 (QA) /api/auth/status', () => {
  it('só booleanos nos três modos', async () => {
    for (const [registration, register, expected] of [
      ['first-user', false, { registrationOpen: true, hasUsers: false }],
      ['first-user', true, { registrationOpen: false, hasUsers: true }],
      ['open', true, { registrationOpen: true, hasUsers: true }],
      ['closed', false, { registrationOpen: false, hasUsers: false }],
    ] as const) {
      t = await createTestApp({ config: { registration }, register: registration === 'closed' ? false : register });
      const r = await t.app.inject({ method: 'GET', url: '/api/auth/status' });
      expect(r.statusCode).toBe(200);
      expect(r.json()).toEqual(expected);
      await t.close();
    }
  });
});

describe('Suspeitas do dev', () => {
  it('PL-036: 12 palpites no setup só têm 5 avaliações; depois, nem a senha certa é revelada, e o login também bloqueia', async () => {
    t = await createTestApp();
    const wrongs = [];
    for (let i = 0; i < 12; i++) wrongs.push(await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: `palpite-numero-${i}-abc` } }));
    expect(wrongs.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200, 429, 429, 429, 429, 429, 429, 429]);
    const hit = await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: PASSWORD } });
    expect(hit.statusCode).toBe(429);
    expect(hit.json()).toEqual(wrongs[11]!.json()); // resposta igual à de um palpite errado
    expect((await login(PASSWORD)).statusCode).toBe(429);
    expect(await meStatus(t.token)).toBe(200);
  });

  it('BUG-QA-I1: dois cadastros simultâneos em first-user criam só 1 usuário', async () => {
    t = await createTestApp({ config: { registration: 'first-user' }, register: false });
    const reg = (email: string) => t.app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, name: 'X', password: 'senha-forte-123' } });
    const rs = await Promise.all([reg('a@example.com'), reg('b@example.com')]);
    const n = t.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n;
    expect(rs.map((r) => r.statusCode).sort()).toEqual([201, 403]);
    expect(n).toBe(1);
  });

  it('BUG-QA-I2: mesmo e-mail simultâneo dá 409, não 500', async () => {
    t = await createTestApp({ config: { registration: 'open' }, register: false });
    const reg = () => t.app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'dup@example.com', name: 'X', password: 'senha-forte-123' } });
    const rs = await Promise.all([reg(), reg()]);
    expect(rs.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  });
});

