import { afterEach, describe, expect, it } from 'vitest';
import { totp } from '../src/lib/totp.js';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * QA (rodada J) — verificação independente do PL-036 e confirmação do PL-037 e do PL-038, além de I1/I2.
 * Os blocos PL-037 e PL-038 foram reescritos para o comportamento corrigido (decisão do dono, 2026-12-03).
 * Só senhas e usuário de teste, em banco em memória. Scrypt real: timeouts folgados.
 */

let t: TestApp;
afterEach(async () => t?.close());

const EMAIL = 'davi@example.com';
const LOGIN = 'senha-forte-123'; // senha de login do helper
const MASTER = 'minha palavra mestre super longa';
const WRONG_LOGIN = 'senha-errada-000';
const SLOW = 90_000;

const post = (url: string, payload: object, extra: { token?: string | null; headers?: Record<string, string> } = {}) =>
  t.req({ method: 'POST', url, payload, ...extra });
const setup = (masterPassword: string, token?: string) => post('/api/vault/setup', { masterPassword }, token ? { token } : {});
const login = (password: string) => post('/api/auth/login', { email: EMAIL, password }, { token: null });
const guess = (i: number) => `palpite-numero-${i}-abc`;
const code = (secret: string) => totp(secret, t.clock.now().getTime());
const status = (r: { statusCode: number }) => r.statusCode;

async function configured(master = MASTER) {
  const s = (await setup(master)).json();
  const c = await post('/api/vault/setup/confirm', { masterPassword: master, code: code(s.secret) });
  expect(c.statusCode, c.body).toBe(200);
  return { secret: s.secret as string, vaultToken: c.json().vaultToken as string, recoveryCodes: c.json().recoveryCodes as string[] };
}

/** Abre o Cofre de novo (passo de TOTP novo exige avançar a janela de 30 s). */
async function unlock(secret: string, master = MASTER) {
  t.clock.advance(31_000);
  return post('/api/vault/unlock', { masterPassword: master, totpCode: code(secret) });
}

describe('PL-036 (QA independente) — /vault/setup', () => {
  it('sequencial: 5 palavras diferentes valem, 6ª e 7ª dão 429; nem a palavra "certa" nem o login passam; mesmo corpo do 429', async () => {
    t = await createTestApp();
    const first = [0, 1, 2, 3, 4].map(guess);
    for (const w of first) expect((await setup(w)).statusCode).toBe(200);
    const blocked = [await setup(guess(5)), await setup(guess(4)), await setup(LOGIN), await login(LOGIN)];
    expect(blocked.map(status)).toEqual([429, 429, 429, 429]);
    // a resposta não revela se o palpite era a senha de login
    expect(blocked[0]!.json()).toEqual(blocked[2]!.json());
    expect(blocked[0]!.json().error.message).toContain('senha de login');
    t.clock.advance(15 * 60_000 + 1000);
    expect((await setup(LOGIN)).statusCode).toBe(400); // libera, e a coincidência ainda é recusada
  }, SLOW);

  it('rajada paralela de 15 palavras diferentes (uma é a senha): no máximo 5 avaliadas, o resto 429, e só 1 config pendente', async () => {
    t = await createTestApp();
    const rs = await Promise.all(Array.from({ length: 15 }, (_, i) => setup(i === 7 ? LOGIN : guess(i))));
    const evaluated = rs.filter((r) => r.statusCode !== 429);
    expect(evaluated.length).toBeLessThanOrEqual(5);
    expect(rs.every((r) => [200, 400, 429].includes(r.statusCode))).toBe(true);
    expect((await login(LOGIN)).statusCode).toBe(429);
    expect(t.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM vault_config')!.n).toBeLessThanOrEqual(1);
  }, SLOW);

  it('login com a senha certa no meio zera o contador (comportamento herdado do login): quem não sabe a senha não consegue isso', async () => {
    t = await createTestApp();
    for (let i = 0; i < 4; i++) await setup(guess(i));
    // quem tem só o token não sabe a senha: errar não ajuda, só conta
    expect((await login(WRONG_LOGIN)).statusCode).toBe(401);
    expect((await setup(guess(9))).statusCode).toBe(429);
    t.clock.advance(15 * 60_000 + 1000);
    for (let i = 0; i < 4; i++) await setup(guess(20 + i));
    expect((await login(LOGIN)).statusCode).toBe(200); // o DONO entra: o contador volta a zero
    for (let i = 0; i < 5; i++) expect((await setup(guess(40 + i))).statusCode).toBe(200); // mais 5 vagas
    expect((await setup(guess(60))).statusCode).toBe(429);
  }, SLOW);

  it('refazer a configuração (mesma palavra pendente) e confirmar não zera nem devolve vagas', async () => {
    t = await createTestApp();
    await setup(guess(0));
    await setup(guess(1)); // pendente = guess(1), contador = 2
    let s = '';
    for (let i = 0; i < 6; i++) s = (await setup(guess(1))).json().secret; // repetir não conta
    const c = await post('/api/vault/setup/confirm', { masterPassword: guess(1), code: code(s) });
    expect(c.statusCode).toBe(200);
    // contador continua em 2: sobram 3 erros de login antes do 429
    for (let i = 0; i < 3; i++) expect((await login(WRONG_LOGIN)).statusCode).toBe(401);
    expect((await login(LOGIN)).statusCode).toBe(429);
  }, SLOW);

  it('alternar duas palavras (A,B,A,B,...) conta toda vez: 5 e para', async () => {
    t = await createTestApp();
    const seq = [guess(1), guess(2), guess(1), guess(2), guess(1), guess(2), guess(1)];
    const out: number[] = [];
    for (const w of seq) out.push((await setup(w)).statusCode);
    expect(out).toEqual([200, 200, 200, 200, 200, 429, 429]);
  }, SLOW);

  it('setups simultâneos: pendente P repetida N vezes + palpites diferentes em paralelo: só os diferentes contam', async () => {
    t = await createTestApp();
    await setup(MASTER); // contador = 1, pendente = MASTER
    const rs = await Promise.all([setup(MASTER), setup(MASTER), setup(guess(1)), setup(guess(2)), setup(MASTER)]);
    expect(rs.map(status)).toEqual([200, 200, 200, 200, 200]);
    // contador = 1 + 2 = 3: mais 2 erros de login, o 3º já é 429
    expect((await login(WRONG_LOGIN)).statusCode).toBe(401);
    expect((await login(WRONG_LOGIN)).statusCode).toBe(401);
    expect((await login(LOGIN)).statusCode).toBe(429);
  }, SLOW);

  it('oracle: a palavra pendente do dono não é distinguível por resposta (200 igual), e um palpite errado nunca sai de graça', async () => {
    t = await createTestApp();
    await setup(MASTER); // contador 1
    const hit = await setup(MASTER);
    const miss = await setup(guess(1));
    expect(Object.keys(hit.json()).sort()).toEqual(Object.keys(miss.json()).sort());
    expect(hit.statusCode).toBe(miss.statusCode);
  }, SLOW);

  it('pendente igual à senha depois de trocar a senha de login: setup recusa e conta toda vez (sem caminho sem limite)', async () => {
    t = await createTestApp();
    await setup(MASTER);
    expect((await post('/api/auth/password', { currentPassword: LOGIN, newPassword: MASTER })).statusCode).toBe(204);
    const out: number[] = [];
    for (let i = 0; i < 7; i++) out.push((await setup(MASTER)).statusCode);
    expect(out.slice(0, 5).every((s) => s === 400)).toBe(true);
    expect(out.slice(5)).toEqual([429, 429]);
  }, SLOW);

  it('outro usuário não é afetado pelo bloqueio', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    const other = (await post('/api/auth/register', { email: 'outra@example.com', name: 'O', password: 'outra-senha-777' }, { token: null })).json();
    for (let i = 0; i < 6; i++) await setup(guess(i));
    expect((await setup(guess(99))).statusCode).toBe(429);
    expect((await setup(MASTER, other.token)).statusCode).toBe(200);
    const o = await post('/api/auth/login', { email: 'outra@example.com', password: 'outra-senha-777' }, { token: null });
    expect(o.statusCode).toBe(200);
  }, SLOW);

  it('setup em voo não sobrescreve Cofre confirmado: confirmar durante o setup → 409 e o Cofre antigo continua abrindo', async () => {
    t = await createTestApp();
    const s = (await setup(MASTER)).json();
    // o setup leva ~3 scrypt, a confirmação 1: a confirmação termina primeiro
    const [late, ok] = await Promise.all([setup('outra palavra mestre longa'), post('/api/vault/setup/confirm', { masterPassword: MASTER, code: code(s.secret) })]);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(late.statusCode).toBe(409);
    await post('/api/vault/lock', {});
    expect((await unlock(s.secret)).statusCode).toBe(200);
  }, SLOW);
});

describe('PL-037 (corrigido) — reset conta também no limite do login', () => {
  const resetWith = (loginPassword: string) => post('/api/vault/reset', { loginPassword, confirmation: 'APAGAR COFRE' });
  const vaultRows = () => t.ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM vault_config')!.n;

  it('com Cofre próprio, zerar o contador do Cofre por unlock não devolve palpites: 4 avaliados (o setup gastou 1), o resto 429', async () => {
    t = await createTestApp();
    const { secret } = await configured();
    const results: string[] = [];
    for (let cycle = 0; cycle < 4; cycle++) {
      for (let i = 0; i < 4; i++) {
        const r = await resetWith(`${WRONG_LOGIN}-${cycle}-${i}`);
        results.push(`${r.statusCode}:${r.json().error?.code}`);
      }
      expect((await unlock(secret)).statusCode).toBe(200); // zera só o contador do Cofre
    }
    expect(results).toEqual([...Array<string>(4).fill('401:INVALID_LOGIN_PASSWORD'), ...Array<string>(12).fill('429:TOO_MANY_REQUESTS')]);
    // a senha certa também recebe 429 (igual a um palpite errado) e nada é apagado
    const hit = await resetWith(LOGIN);
    expect(hit.statusCode).toBe(429);
    expect(hit.json()).toEqual((await resetWith(`${WRONG_LOGIN}-x`)).json());
    expect(vaultRows()).toBe(1);
    expect((await login(LOGIN)).statusCode).toBe(429);
  }, SLOW);

  it('mesmo caminho com novos códigos de recuperação zerando o contador do Cofre: 4 avaliados e mais nada', async () => {
    t = await createTestApp();
    const { recoveryCodes, vaultToken } = await configured();
    let codes = recoveryCodes;
    let evaluated = 0;
    for (let cycle = 0; cycle < 3; cycle++) {
      for (let i = 0; i < 4; i++) {
        const r = await resetWith(`${WRONG_LOGIN}-${cycle}-${i}`);
        if (r.statusCode === 401) evaluated++;
        else expect(r.statusCode).toBe(429);
      }
      const regen = await post('/api/vault/recovery-codes', { masterPassword: MASTER, recoveryCode: codes[0] }, { headers: { 'x-vault-token': vaultToken } });
      expect(regen.statusCode, regen.body).toBe(200);
      codes = regen.json().recoveryCodes;
    }
    expect(evaluated).toBe(4);
    expect((await login(LOGIN)).statusCode).toBe(429);
  }, SLOW);

  it('com Cofre, os palpites contam nos dois contadores: o 5º bloqueia o Cofre e o login', async () => {
    t = await createTestApp();
    await configured();
    t.clock.advance(15 * 60_000 + 1000); // vence a janela do login gasta pelo setup: os dois contadores começam juntos
    for (let i = 0; i < 4; i++) expect((await resetWith(`${WRONG_LOGIN}-${i}`)).statusCode).toBe(401);
    const fifth = await resetWith(`${WRONG_LOGIN}-4`);
    expect(fifth.statusCode).toBe(401);
    expect(fifth.json().error.details.lockedUntil).not.toBeNull();
    expect((await resetWith(LOGIN)).statusCode).toBe(423);
    expect((await login(LOGIN)).statusCode).toBe(429);
  }, SLOW);

  it('sem Cofre: rajada paralela de 12, uma é a senha certa → no máximo 5 avaliadas; a certa avaliada não zera o contador', async () => {
    t = await createTestApp();
    const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => resetWith(i === 6 ? LOGIN : `${WRONG_LOGIN}-${i}`)));
    expect(rs.filter((r) => r.statusCode !== 429).length).toBeLessThanOrEqual(5);
    expect(rs.every((r) => [200, 401, 429].includes(r.statusCode))).toBe(true);
    expect((await login(LOGIN)).statusCode).toBe(429);
  }, SLOW);
});

describe('PL-038 (corrigido) — palavra mestre com limite em /master e /setup/confirm', () => {
  const master = (currentMasterPassword: string, totpCode: string, vaultToken: string, newMasterPassword = 'nova palavra mestre longa') =>
    post('/api/vault/master', { currentMasterPassword, newMasterPassword, totpCode }, { headers: { 'x-vault-token': vaultToken } });
  const failures = () => t.ctx.db.get<{ failed_attempts: number }>('SELECT failed_attempts FROM vault_config')!.failed_attempts;
  const sameExceptCount = (a: { json: () => any }, b: { json: () => any }) => {
    const [x, y] = [a.json().error, b.json().error];
    expect({ code: x.code, message: x.message }).toEqual({ code: y.code, message: y.message });
    expect(Object.keys(x.details).sort()).toEqual(Object.keys(y.details).sort());
  };

  it('/vault/master: palavra errada e palavra certa com código errado dão o mesmo erro; 12 palpites → 5 avaliados, bloqueio fecha o Cofre', async () => {
    t = await createTestApp();
    const { secret, vaultToken } = await configured();
    const wrongWord = await master('errada errada 0 errada', '000000', vaultToken);
    const rightWord = await master(MASTER, '000000', vaultToken);
    expect([wrongWord.statusCode, rightWord.statusCode]).toEqual([401, 401]);
    sameExceptCount(wrongWord, rightWord);
    expect(wrongWord.json().error.code).toBe('VAULT_INVALID_CREDENTIALS');
    expect([wrongWord.json().error.details.attemptsLeft, rightWord.json().error.details.attemptsLeft]).toEqual([4, 3]);
    const rest: number[] = [];
    for (let i = 1; i < 11; i++) rest.push((await master(`errada errada ${i} errada`, '000000', vaultToken)).statusCode);
    expect(rest).toEqual([401, 401, 401, 423, 423, 423, 423, 423, 423, 423]);
    // com tudo certo, ainda 423; e o token do Cofre aberto morreu com o bloqueio
    t.clock.advance(31_000);
    expect((await master(MASTER, code(secret), vaultToken)).statusCode).toBe(423);
    t.clock.advance(16 * 60_000);
    const old = await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } });
    expect(old.json().error.code).toBe('VAULT_LOCKED');
    expect((await unlock(secret)).statusCode).toBe(200); // a palavra não mudou
  }, SLOW);

  it('/vault/setup/confirm: mesmo erro para palavra ou código errados; 12 palpites → 5 avaliados; a certa espera o bloqueio', async () => {
    t = await createTestApp();
    const { secret } = (await setup(MASTER)).json();
    const confirmWith = (masterPassword: string, c: string) => post('/api/vault/setup/confirm', { masterPassword, code: c });
    const wrongWord = await confirmWith('errada errada 0 errada', '000000');
    const rightWord = await confirmWith(MASTER, '000000');
    expect([wrongWord.statusCode, rightWord.statusCode]).toEqual([401, 401]);
    sameExceptCount(wrongWord, rightWord);
    const rest: number[] = [];
    for (let i = 1; i < 11; i++) rest.push((await confirmWith(`errada errada ${i} errada`, '000000')).statusCode);
    expect(rest).toEqual([401, 401, 401, 423, 423, 423, 423, 423, 423, 423]);
    expect((await confirmWith(MASTER, code(secret))).statusCode).toBe(423);
    t.clock.advance(16 * 60_000);
    const ok = await confirmWith(MASTER, code(secret));
    expect(ok.statusCode, ok.body).toBe(200);
    expect(failures()).toBe(0);
  }, SLOW);

  it('/vault/master recusa palavra nova igual à senha de login, só depois de palavra e código atuais certos, e conta no limite do login', async () => {
    t = await createTestApp();
    const { secret, vaultToken } = await configured(); // setup: 1 no limite do login
    // sem a palavra atual certa, não há comparação: o mesmo 401 de sempre
    const blind = await master('errada errada errada', '000000', vaultToken, LOGIN);
    expect(blind.statusCode).toBe(401);
    expect(blind.json().error.code).toBe('VAULT_INVALID_CREDENTIALS');
    t.clock.advance(31_000);
    const r = await master(MASTER, code(secret), vaultToken, LOGIN);
    expect(r.statusCode).toBe(400);
    expect(r.json().error.message).toBe('A palavra mestre não pode ser igual à senha de login');
    // login: 1 (setup) + 1 (comparação) + 3 erros = 5
    for (let i = 0; i < 3; i++) expect((await login(WRONG_LOGIN)).statusCode).toBe(401);
    expect((await login(LOGIN)).statusCode).toBe(429);
    await post('/api/vault/lock', {});
    expect((await unlock(secret)).statusCode).toBe(200); // a palavra antiga continua
  }, SLOW);
});

describe('I1 / I2 (QA independente)', () => {
  const register = (email: string) => t.app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, name: 'X', password: 'senha-forte-123' } });
  const rows = (table: 'users' | 'sessions') => t.ctx.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
  const start = async (registration: 'first-user' | 'open' | 'closed') => {
    t = await createTestApp({ config: { registration }, register: false });
  };

  it('first-user: 8 cadastros simultâneos, e-mails iguais e diferentes misturados → 1 criado, nenhum 500, 1 usuário e 1 sessão', async () => {
    await start('first-user');
    const emails = ['a@x.com', 'a@x.com', 'A@X.COM', 'b@x.com', 'c@x.com', 'b@x.com', 'd@x.com', 'e@x.com'];
    const rs = await Promise.all(emails.map(register));
    expect(rs.map(status).filter((s) => s === 201)).toHaveLength(1);
    expect(rs.some((r) => r.statusCode >= 500)).toBe(false);
    expect(rs.filter((r) => r.statusCode !== 201).every((r) => [403, 409].includes(r.statusCode))).toBe(true);
    expect([rows('users'), rows('sessions')]).toEqual([1, 1]);
    for (const r of rs.filter((x) => x.statusCode !== 201)) expect(r.json().token).toBeUndefined();
  }, SLOW);

  it('open: mesmo e-mail 6x em paralelo → 1 criado, 5 x 409, 0 x 500; 1 usuário e 1 sessão; o vencedor consegue usar o token', async () => {
    await start('open');
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => register(i % 2 ? 'dup@x.com' : 'DUP@x.com')));
    expect(rs.map(status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect([rows('users'), rows('sessions')]).toEqual([1, 1]);
    const winner = rs.find((r) => r.statusCode === 201)!.json();
    const me = await t.app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${winner.token}` } });
    expect(me.statusCode).toBe(200);
  }, SLOW);

  it('open: 5 e-mails diferentes + repetidos juntos; closed: 403 em todos; sem sessões órfãs', async () => {
    await start('open');
    const rs = await Promise.all(['a', 'b', 'c', 'd', 'e', 'a', 'b'].map((x) => register(`${x}@x.com`)));
    expect(rs.map(status).sort()).toEqual([201, 201, 201, 201, 201, 409, 409]);
    expect([rows('users'), rows('sessions')]).toEqual([5, 5]);
    await t.close();
    await start('closed');
    expect((await Promise.all(['a', 'b', 'c'].map((x) => register(`${x}@x.com`)))).map(status)).toEqual([403, 403, 403]);
    expect([rows('users'), rows('sessions')]).toEqual([0, 0]);
  }, SLOW);

  it('idempotência/normal: cadastro normal 201, repetição sequencial 409, login funciona', async () => {
    await start('open');
    expect((await register('ok@x.com')).statusCode).toBe(201);
    expect((await register('ok@x.com')).statusCode).toBe(409);
    const l = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'ok@x.com', password: 'senha-forte-123' } });
    expect(l.statusCode).toBe(200);
  }, SLOW);

  it('erro de banco que não é a restrição de e-mail segue 500 (não é engolido) e não deixa linha nem sessão', async () => {
    await start('open');
    t.ctx.db.raw.exec('CREATE UNIQUE INDEX qa_j_name ON users(name)');
    expect((await register('a@x.com')).statusCode).toBe(201);
    const r = await register('b@x.com'); // mesmo name 'X': UNIQUE em users.name
    expect(r.statusCode).toBe(500);
    expect([rows('users'), rows('sessions')]).toEqual([1, 1]);
  }, SLOW);
});
