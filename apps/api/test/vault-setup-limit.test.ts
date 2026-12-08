import { afterEach, expect, it, vi } from 'vitest';
import { totp } from '../src/lib/totp.js';
import type { LoginPasswordVerifier } from '../src/modules/vault/login-password-verifier.js';
import { createTestApp, type TestApp } from './helpers.js';

/** PL-036 — `POST /vault/setup` conta no limite do login. */

// Conta os scrypt simultâneos da rota; segura o loginVerifier até a promessa resolver (para o teste de race condition).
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
  };
});

/** LoginPasswordVerifier que usa o spy.hold para reter a verificação (para testes de race condition). */
const spyLoginVerifier: LoginPasswordVerifier = {
  async verify(_userId: string, _email: string, password: string): Promise<boolean> {
    const wait = spy.hold;
    const ok = password === PASSWORD;
    if (wait) await wait();
    return ok;
  },
};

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
const guess = (i: number) => `palpite-numero-${i}-abc`;
const codes = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();
const wrapped = () => t.ctx.adb.asService((db) => db.get<{ wrapped_dek: string }>('SELECT wrapped_dek FROM planlifedrb.vault_config')).then((r) => r!.wrapped_dek);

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

it('uso legítimo: configurar e refazer 8 vezes com a mesma palavra, confirmar e abrir', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  let secret = '';
  for (let i = 0; i < 8; i++) {
    const r = await setup(MASTER);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().secret).not.toBe(secret); // cada vez um QR novo
    secret = r.json().secret;
  }
  expect((await confirm(secret)).statusCode).toBe(200);
});

it('uso legítimo: senha de login recusada, depois outra palavra, depois trocar de ideia', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  const refused = await setup(PASSWORD);
  expect(refused.statusCode).toBe(400);
  expect(refused.json().error.message).toBe('A palavra mestre não pode ser igual à senha de login');
  expect((await setup(MASTER)).statusCode).toBe(200);
  const other = await setup('outra palavra mestre longa');
  expect(other.statusCode).toBe(200);
  expect((await confirm(other.json().secret, 'outra palavra mestre longa')).statusCode).toBe(200);
});

it('coincidir conta e não zera: 4 palavras + 1 coincidência esgotam o limite', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  for (let i = 0; i < 4; i++) await setup(guess(i));
  expect((await setup(PASSWORD)).statusCode).toBe(400);
  expect((await setup(PASSWORD)).statusCode).toBe(429);
});

it('repetir a pendente entre os palpites não devolve tentativas; voltar a uma palavra substituída conta', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  for (const word of [guess(0), guess(0), guess(1), guess(1), guess(0), guess(2), guess(2), guess(3)]) expect((await setup(word)).statusCode).toBe(200);
  expect((await setup(PASSWORD)).statusCode).toBe(429);
});

it.each([
  ['sem pendente', false],
  ['com pendente', true],
])('12 palpites em paralelo, um deles a senha: no máximo 5 avaliados (%s)', async (_name, pending) => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  if (pending) await setup(MASTER); // gasta 1
  const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => setup(i === 11 ? PASSWORD : guess(i))));
  expect(rs.filter((r) => r.statusCode !== 429)).toHaveLength(pending ? 4 : 5);
});

it('repetir a pendente em rajada: teto de 5 scrypt simultâneos, sem contar como falha', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  await setup(MASTER);
  spy.peak = 0;
  const rs = await Promise.all(Array.from({ length: 12 }, () => setup(MASTER)));
  expect(codes(rs)).toEqual([...Array<number>(5).fill(200), ...Array<number>(7).fill(429)]);
  expect(spy.peak).toBeLessThanOrEqual(5);
  expect((await setup(MASTER)).statusCode).toBe(200); // vagas devolvidas
});

it('setup em voo não sobrescreve um Cofre confirmado na espera → 409', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  const { secret } = (await setup(MASTER)).json();
  const held = await inFlight([() => setup('outra palavra mestre longa')]);
  expect((await confirm(secret)).statusCode).toBe(200);
  const before = await wrapped();
  held.release();
  const [r] = await held.result;
  expect(r!.statusCode).toBe(409);
  expect(await wrapped()).toBe(before);
});

it('corpo inválido não conta; Cofre configurado responde 409 sem contar; outra conta não é afetada', async () => {
  t = await createTestApp({ loginPasswordVerifier: spyLoginVerifier });
  const { token: otherToken } = await t.createOtherUser({ email: 'outra@example.com', name: 'Outra' });
  for (let i = 0; i < 6; i++) expect((await setup('curta')).statusCode).toBe(400);
  const { secret } = (await setup(MASTER)).json();
  await confirm(secret);
  for (let i = 0; i < 6; i++) expect((await setup(PASSWORD)).statusCode).toBe(409);
  expect((await setup(MASTER, otherToken)).statusCode).toBe(200);
});
