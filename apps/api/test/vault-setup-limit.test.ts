import { afterEach, expect, it, vi } from 'vitest';
import { totp } from '../src/lib/totp.js';
import { createTestApp, type TestApp } from './helpers.js';

/** PL-036 — `POST /vault/setup` conta no limite do login. */

// Segura a verificação de senha, já concluída, até a promessa resolver; e conta os scrypt simultâneos da rota.
const spy = vi.hoisted(() => ({ hold: null as (() => Promise<void>) | null, running: 0, peak: 0 }));
vi.mock('../src/lib/crypto.js', async (original) => {
  const real = await original<typeof import('../src/lib/crypto.js')>();
  const track = async <T>(work: () => Promise<T>) => {
    spy.peak = Math.max(spy.peak, ++spy.running);
    try {
      return await work();
    } finally {
      spy.running--;
    }
  };
  return {
    ...real,
    deriveKey: (...args: Parameters<typeof real.deriveKey>) => track(() => real.deriveKey(...args)),
    verifyPassword: async (password: string, stored: string) => {
      const wait = spy.hold;
      const ok = await track(() => real.verifyPassword(password, stored));
      await wait?.();
      return ok;
    },
  };
});

let t: TestApp;
afterEach(async () => {
  Object.assign(spy, { hold: null, running: 0, peak: 0 });
  await t?.close();
});

const EMAIL = 'davi@example.com';
const PASSWORD = 'senha-forte-123'; // do helper
const MASTER = 'minha palavra mestre super longa';
const setup = (masterPassword: string, token?: string) => t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword }, ...(token ? { token } : {}) });
const confirm = (secret: string, masterPassword = MASTER) =>
  t.req({ method: 'POST', url: '/api/vault/setup/confirm', payload: { masterPassword, code: totp(secret, t.clock.now().getTime()) } });
const login = (password: string) => t.req({ method: 'POST', url: '/api/auth/login', token: null, payload: { email: EMAIL, password } });
const guess = (i: number) => `palpite-numero-${i}-abc`;
const codes = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();
const wrapped = () => t.ctx.db.get<{ wrapped_dek: string }>('SELECT wrapped_dek FROM vault_config')!.wrapped_dek;

/** Dispara os pedidos e volta quando todos concluíram a verificação da senha e esperam a liberação. */
async function inFlight<T>(requests: (() => Promise<T>)[]) {
  let release!: () => void;
  let allReached!: () => void;
  let count = 0;
  const waiting = new Promise<void>((r) => (allReached = r));
  const gate = new Promise<void>((r) => (release = r));
  spy.hold = () => {
    if (++count === requests.length) allReached();
    return gate;
  };
  const result = Promise.all(requests.map((r) => r()));
  await waiting;
  spy.hold = null;
  return { release, result };
}

it('uso legítimo: configurar e refazer 8 vezes com a mesma palavra, confirmar e abrir, sem bloquear o login', async () => {
  t = await createTestApp();
  let secret = '';
  for (let i = 0; i < 8; i++) {
    const r = await setup(MASTER);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().secret).not.toBe(secret); // cada vez um QR novo
    secret = r.json().secret;
  }
  expect((await confirm(secret)).statusCode).toBe(200);
  expect((await login(PASSWORD)).statusCode).toBe(200);
});

it('uso legítimo: senha de login recusada, depois outra palavra, depois trocar de ideia', async () => {
  t = await createTestApp();
  const refused = await setup(PASSWORD);
  expect(refused.statusCode).toBe(400);
  expect(refused.json().error.message).toBe('A palavra mestre não pode ser igual à senha de login');
  expect((await setup(MASTER)).statusCode).toBe(200);
  const other = await setup('outra palavra mestre longa');
  expect(other.statusCode).toBe(200);
  expect((await confirm(other.json().secret, 'outra palavra mestre longa')).statusCode).toBe(200);
});

it('contador único com o login: 4 erros no login deixam 1 palavra; libera depois de 15 min', async () => {
  t = await createTestApp();
  for (let i = 0; i < 4; i++) await login('senha-errada-000');
  expect((await setup(guess(0))).statusCode).toBe(200);
  for (const word of [guess(1), guess(0), PASSWORD]) expect((await setup(word)).statusCode).toBe(429);
  expect((await login(PASSWORD)).statusCode).toBe(429);
  t.clock.advance(16 * 60_000);
  expect((await setup(PASSWORD)).statusCode).toBe(400);
});

it('coincidir conta e não zera: 4 palavras + 1 coincidência esgotam o limite', async () => {
  t = await createTestApp();
  for (let i = 0; i < 4; i++) await setup(guess(i));
  expect((await setup(PASSWORD)).statusCode).toBe(400);
  expect((await setup(PASSWORD)).statusCode).toBe(429);
  expect((await login(PASSWORD)).statusCode).toBe(429);
});

it('repetir a pendente entre os palpites não devolve tentativas; voltar a uma palavra substituída conta', async () => {
  t = await createTestApp();
  for (const word of [guess(0), guess(0), guess(1), guess(1), guess(0), guess(2), guess(2), guess(3)]) expect((await setup(word)).statusCode).toBe(200);
  expect((await setup(PASSWORD)).statusCode).toBe(429);
});

it('se a senha de login passou a ser a palavra pendente, repeti-la é recusado e conta', async () => {
  t = await createTestApp();
  await setup(MASTER);
  await t.req({ method: 'POST', url: '/api/auth/password', payload: { currentPassword: PASSWORD, newPassword: MASTER } });
  for (let i = 0; i < 5; i++) expect((await setup(MASTER)).statusCode).toBe(400);
  expect((await setup(MASTER)).statusCode).toBe(429);
});

it.each([
  ['sem pendente', false],
  ['com pendente', true],
])('12 palpites em paralelo, um deles a senha: no máximo 5 avaliados (%s)', async (_name, pending) => {
  t = await createTestApp();
  if (pending) await setup(MASTER); // gasta 1
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => setup(i === 11 ? PASSWORD : guess(i))));
  expect(rs.filter((r) => r.statusCode !== 429)).toHaveLength(pending ? 4 : 5);
  expect((await login(PASSWORD)).statusCode).toBe(429);
});

it('senha certa em voo quando o limite é atingido → 429, igual a um palpite errado em voo', async () => {
  t = await createTestApp();
  const held = await inFlight([() => setup(PASSWORD), () => setup(guess(9))]);
  for (let i = 0; i < 5; i++) await login('senha-errada-000');
  held.release();
  const [hit, miss] = await held.result;
  expect([hit!.statusCode, miss!.statusCode]).toEqual([429, 429]);
  expect(hit!.json()).toEqual(miss!.json());
  expect(t.ctx.db.get('SELECT 1 FROM vault_config')).toBeUndefined();
});

it('repetir a pendente em rajada: teto de 5 scrypt simultâneos, sem contar como falha', async () => {
  t = await createTestApp();
  await setup(MASTER);
  spy.peak = 0;
  const rs = await Promise.all(Array.from({ length: 12 }, () => setup(MASTER)));
  expect(codes(rs)).toEqual([...Array<number>(5).fill(200), ...Array<number>(7).fill(429)]);
  expect(spy.peak).toBeLessThanOrEqual(5);
  expect((await setup(MASTER)).statusCode).toBe(200); // vagas devolvidas
  for (let i = 0; i < 4; i++) expect((await login('senha-errada-000')).statusCode).toBe(401); // só 1 contado até aqui
  expect((await login(PASSWORD)).statusCode).toBe(429);
});

it('setup em voo não sobrescreve um Cofre confirmado na espera → 409', async () => {
  t = await createTestApp();
  const { secret } = (await setup(MASTER)).json();
  const held = await inFlight([() => setup('outra palavra mestre longa')]);
  expect((await confirm(secret)).statusCode).toBe(200);
  const before = wrapped();
  held.release();
  const [r] = await held.result;
  expect(r!.statusCode).toBe(409);
  expect(wrapped()).toBe(before);
});

it('corpo inválido não conta; Cofre configurado responde 409 sem contar; outra conta não é afetada', async () => {
  t = await createTestApp({ config: { registration: 'open' } });
  const other = await t.req({ method: 'POST', url: '/api/auth/register', token: null, payload: { email: 'outra@example.com', name: 'Outra', password: 'outra-senha-777' } });
  for (let i = 0; i < 6; i++) expect((await setup('curta')).statusCode).toBe(400);
  const { secret } = (await setup(MASTER)).json();
  await confirm(secret);
  for (let i = 0; i < 6; i++) expect((await setup(PASSWORD)).statusCode).toBe(409);
  expect((await login(PASSWORD)).statusCode).toBe(200);
  for (let i = 0; i < 5; i++) await login('senha-errada-000');
  expect((await setup(MASTER, other.json().token)).statusCode).toBe(200);
});
