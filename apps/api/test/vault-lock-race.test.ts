import { afterEach, describe, expect, it } from 'vitest';
import { totp } from '../src/lib/totp.js';
import type { LoginPasswordVerifier } from '../src/modules/vault/login-password-verifier.js';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * BUG-QA-E1 — o limite de tentativas do Cofre vale também para pedidos paralelos.
 * Decisão do dono (2026-12-02) — o bloqueio fecha o Cofre que estiver aberto.
 */

let t: TestApp;
afterEach(async () => t?.close());

const MASTER = 'minha palavra mestre super longa';
const WRONG = 'errada errada errada';
const LOGIN = 'senha-forte-123'; // senha de login do helper
const CONFIRM = 'APAGAR COFRE';

async function setupVault(token?: string, expireLoginWindow = true) {
  const setup = await t.req({ method: 'POST', url: '/api/vault/setup', token, payload: { masterPassword: MASTER } });
  const { secret } = setup.json();
  // A palavra nova gasta 1 no limite do login (PL-036), que o reset também usa (PL-037): deixa a janela vencer para
  // estes testes medirem só o contador do Cofre. Os dois limites juntos estão em vault-master-confirm-limits.
  if (expireLoginWindow) t.clock.advance(16 * 60_000);
  const code = totp(secret, t.clock.now().getTime());
  const confirm = await t.req({ method: 'POST', url: '/api/vault/setup/confirm', token, payload: { masterPassword: MASTER, code } });
  expect(confirm.statusCode, confirm.body).toBe(200);
  return { secret: secret as string, vaultToken: confirm.json().vaultToken as string, recoveryCodes: confirm.json().recoveryCodes as string[] };
}

const nextCode = (secret: string) => {
  t.clock.advance(30_000);
  return totp(secret, t.clock.now().getTime());
};
const vh = (vaultToken: string) => ({ 'x-vault-token': vaultToken });
const post = (url: string, payload: object, headers = {}) => t.req({ method: 'POST', url: `/api/vault${url}`, payload, headers });
const unlock = (payload: object) => post('/unlock', payload);
const regen = (vaultToken: string, payload: object) => post('/recovery-codes', payload, vh(vaultToken));
const reset = (loginPassword: string) => post('/reset', { loginPassword, confirmation: CONFIRM });
const entries = (vaultToken: string, token?: string) => t.req({ method: 'GET', url: '/api/vault/entries', token, headers: vh(vaultToken) });
const cfg = () =>
  t.ctx.adb.asService((db) => db.get<{ failed_attempts: number; locked_until: string | null; last_totp_step: number }>('SELECT * FROM planlifedrb.vault_config WHERE user_id = $1', [t.userId]));

type Res = Awaited<ReturnType<typeof unlock>>;
const left = (rs: Res[]) =>
  rs
    .filter((r) => r.statusCode === 401)
    .map((r) => r.json().error.details.attemptsLeft as number)
    .sort((a, b) => b - a);

/** Os pedidos entram juntos e cada um espera o seu scrypt: todos leram a configuração antes do primeiro erro. */
const routes: [string, (s: Awaited<ReturnType<typeof setupVault>>) => Promise<Res>][] = [
  ['unlock', () => unlock({ masterPassword: WRONG, totpCode: '123456' })],
  ['recovery-codes', (s) => regen(s.vaultToken, { masterPassword: WRONG, totpCode: '123456' })],
  ['reset', () => reset('senha-errada-000')],
];

describe.each(routes)('palpites errados em paralelo — %s', (_name, attempt) => {
  it('5 em paralelo contam como 5 e bloqueiam', async () => {
    t = await createTestApp();
    const s = await setupVault();
    const rs = await Promise.all(Array.from({ length: 5 }, () => attempt(s)));
    expect(rs.map((r) => r.statusCode)).toEqual([401, 401, 401, 401, 401]);
    expect(left(rs)).toEqual([4, 3, 2, 1, 0]);
    expect((await cfg())!.locked_until).not.toBeNull();
    expect((await t.req({ method: 'GET', url: '/api/vault/status' })).json().lockedUntil).toBe((await cfg())!.locked_until);
    expect((await attempt(s)).json().error.code).toBe('VAULT_TEMP_LOCKED');
  });

  it('12 em paralelo: só 5 são avaliados, os demais são recusados e o bloqueio fica intacto', async () => {
    t = await createTestApp();
    const s = await setupVault();
    const rs = await Promise.all(Array.from({ length: 12 }, () => attempt(s)));
    expect(left(rs)).toEqual([4, 3, 2, 1, 0]);
    // O reset também ocupa as 5 vagas do login (PL-037): os excedentes recebem 429 já na entrada; nas outras rotas, 423.
    const refused = _name === 'reset' ? 429 : 423;
    const blocked = rs.filter((r) => r.statusCode === refused);
    expect(blocked).toHaveLength(7);
    for (const r of blocked) {
      if (refused === 423) expect(r.json().error).toMatchObject({ code: 'VAULT_TEMP_LOCKED', details: { lockedUntil: (await cfg())!.locked_until } });
      else expect(r.json().error.code).toBe('TOO_MANY_REQUESTS');
    }
    expect((await cfg())).toMatchObject({ failed_attempts: 0 });
    expect((await cfg())!.locked_until).not.toBeNull();
  });
});

it('as três rotas em paralelo somam no mesmo contador', async () => {
  t = await createTestApp();
  const s = await setupVault();
  const rs = await Promise.all([...routes, ...routes].slice(0, 5).map(([, attempt]) => attempt(s)));
  expect(left(rs)).toEqual([4, 3, 2, 1, 0]);
  expect((await cfg())!.locked_until).not.toBeNull();
});

/** Segura o próximo `unwrap` (espera do scrypt) até `release()`, já com o resultado pronto. */
function holdNextUnwrap() {
  const svc = t.services.vault as unknown as { unwrap: (...a: unknown[]) => Promise<Buffer | null> };
  const original = svc.unwrap.bind(svc);
  let release!: () => void;
  let reached!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const waiting = new Promise<void>((r) => (reached = r));
  svc.unwrap = async (...a) => {
    svc.unwrap = original; // só o primeiro espera
    const dek = await original(...a);
    reached();
    await gate;
    return dek;
  };
  return { release, waiting };
}

async function lockByFailures(n = 5) {
  for (let i = 0; i < n; i++) expect((await unlock({ masterPassword: WRONG, totpCode: '123456' })).statusCode).toBe(401);
}

describe('pedido em voo quando o bloqueio é gravado', () => {
  it('unlock com a credencial certa → 423, sem abrir sessão, sem gastar o código e sem limpar o bloqueio', async () => {
    t = await createTestApp();
    const { recoveryCodes } = await setupVault();
    const hold = holdNextUnwrap();
    const inFlight = unlock({ masterPassword: MASTER, recoveryCode: recoveryCodes[0] });
    await hold.waiting;
    await lockByFailures();
    const until = (await cfg())!.locked_until;
    hold.release();
    const r = await inFlight;
    expect(r.statusCode).toBe(423);
    expect(r.json().error).toMatchObject({ code: 'VAULT_TEMP_LOCKED', details: { lockedUntil: until } });
    expect((await cfg())!.locked_until).toBe(until);
    expect((await t.req({ method: 'GET', url: '/api/vault/status' })).json().recoveryCodesLeft).toBe(8);
  });

  it('recovery-codes com a credencial certa → 423 e os códigos antigos continuam valendo', async () => {
    t = await createTestApp();
    const { vaultToken, secret, recoveryCodes } = await setupVault();
    const hold = holdNextUnwrap();
    const inFlight = regen(vaultToken, { masterPassword: MASTER, totpCode: nextCode(secret) });
    await hold.waiting;
    await lockByFailures();
    const until = (await cfg())!.locked_until;
    hold.release();
    expect((await inFlight).json().error.code).toBe('VAULT_TEMP_LOCKED');
    expect((await cfg())!.locked_until).toBe(until);
    t.clock.advance(16 * 60_000);
    expect((await unlock({ masterPassword: MASTER, recoveryCode: recoveryCodes[0] })).statusCode).toBe(200);
  });

  it('master (trocar palavra mestre) em voo → 423, sem trocar a palavra nem reabrir o Cofre bloqueado', async () => {
    t = await createTestApp();
    const { vaultToken, secret } = await setupVault();
    const hold = holdNextUnwrap();
    const inFlight = post('/master', { currentMasterPassword: MASTER, newMasterPassword: 'outra palavra mestre longa', totpCode: nextCode(secret) }, vh(vaultToken));
    await hold.waiting;
    await lockByFailures();
    const until = (await cfg())!.locked_until;
    hold.release();
    // Como em recovery-codes, o bloqueio é conferido antes do token (PL-038): 423 com o horário.
    const r = await inFlight;
    expect(r.json().error).toMatchObject({ code: 'VAULT_TEMP_LOCKED', details: { lockedUntil: until } });
    expect((await cfg())!.locked_until).toBe(until);
    t.clock.advance(16 * 60_000);
    expect((await entries(vaultToken)).json().error.code).toBe('VAULT_LOCKED'); // o token antigo não voltou
    expect((await unlock({ masterPassword: MASTER, totpCode: nextCode(secret) })).statusCode).toBe(200);
  });

  it.each([
    ['certa', true],
    ['errada', false],
  ])('reset com a senha de login %s → 423, nada apagado e bloqueio intacto', async (_name, ok) => {
    let release!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const waiting = new Promise<void>((r) => (reached = r));
    let inSetup = true;
    const verifier: LoginPasswordVerifier = {
      verify: async (_userId, _email, password) => {
        if (inSetup) return false; // assertNotLoginPassword: MASTER ≠ login password → allowed
        reached();
        await gate;
        return ok;
      },
    };
    t = await createTestApp({ loginPasswordVerifier: verifier });
    await setupVault();
    inSetup = false;
    const inFlight = reset(LOGIN);
    await waiting;
    await lockByFailures();
    const until = (await cfg())!.locked_until;
    release();
    const r = await inFlight;
    expect(r.statusCode).toBe(423);
    expect(r.json().error.code).toBe('VAULT_TEMP_LOCKED');
    expect((await cfg())).toMatchObject({ locked_until: until, failed_attempts: 0 });
  });

  it('bloqueio vencido não atrapalha: o erro seguinte volta a contar do 1', async () => {
    t = await createTestApp();
    await setupVault();
    await lockByFailures();
    t.clock.advance(16 * 60_000);
    const r = await unlock({ masterPassword: WRONG, totpCode: '123456' });
    expect(r.json().error.details).toEqual({ attemptsLeft: 4, lockedUntil: null });
    expect((await cfg())).toMatchObject({ failed_attempts: 1, locked_until: null });
  });

  it('unlock em voo durante um reset → 423, sem sessão para o Cofre apagado', async () => {
    t = await createTestApp();
    const { secret } = await setupVault();
    const hold = holdNextUnwrap();
    const inFlight = unlock({ masterPassword: MASTER, totpCode: nextCode(secret) });
    await hold.waiting;
    expect((await reset(LOGIN)).statusCode).toBe(200);
    hold.release();
    expect((await inFlight).json().error.code).toBe('VAULT_LOCKED');
  });
});

it('reset sem Cofre: palpites paralelos além do limite do login recebem 429', async () => {
  t = await createTestApp();
  const rs = await Promise.all(Array.from({ length: 8 }, () => reset('senha-errada-000')));
  expect(rs.map((r) => r.statusCode).sort()).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
});

describe('o bloqueio fecha o Cofre aberto (decisão do dono, 2026-12-02)', () => {
  it.each(routes)('origem %s: token antigo → 423 VAULT_LOCKED; Cofre de outro usuário segue', async (_name, attempt) => {
    t = await createTestApp();
    const mine = await setupVault();
    const { token: other } = await t.createOtherUser({ email: 'outra@example.com', name: 'Outra' });
    const theirs = await setupVault(other, false); // sem avançar o relógio: a sessão do Cofre de `mine` continua viva

    for (let i = 0; i < 4; i++) expect((await attempt(mine)).statusCode).toBe(401);
    expect((await entries(mine.vaultToken)).statusCode).toBe(200); // ainda não bloqueou
    expect((await attempt(mine)).json().error.details.attemptsLeft).toBe(0);

    const old = await entries(mine.vaultToken);
    expect(old.statusCode).toBe(423);
    expect(old.json().error.code).toBe('VAULT_LOCKED');
    expect((await t.req({ method: 'GET', url: '/api/vault/status', headers: vh(mine.vaultToken) })).json()).toMatchObject({ configured: true, unlocked: false });
    expect((await t.req({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(200);
    expect((await entries(theirs.vaultToken, other)).statusCode).toBe(200);

    // passado o bloqueio, o token antigo continua morto; destrancar de novo funciona
    t.clock.advance(16 * 60_000);
    expect((await entries(mine.vaultToken)).statusCode).toBe(423);
    expect((await unlock({ masterPassword: MASTER, totpCode: nextCode(mine.secret) })).statusCode).toBe(200);
  });
});

describe('401 de credencial do Cofre tem código próprio (o front não pode confundir com sessão de login expirada)', () => {
  it('setup/confirm e master → VAULT_INVALID_CREDENTIALS; sem login → UNAUTHORIZED', async () => {
    t = await createTestApp();
    await post('/setup', { masterPassword: MASTER });
    expect((await post('/setup/confirm', { masterPassword: WRONG, code: '000000' })).json().error.code).toBe('VAULT_INVALID_CREDENTIALS');
    const { vaultToken } = await setupVault();
    const bad = await post('/master', { currentMasterPassword: WRONG, newMasterPassword: 'outra palavra mestre longa', totpCode: '000000' }, vh(vaultToken));
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('VAULT_INVALID_CREDENTIALS');
    expect((await t.req({ method: 'GET', url: '/api/vault/status', token: null })).json().error.code).toBe('UNAUTHORIZED');
  });
});