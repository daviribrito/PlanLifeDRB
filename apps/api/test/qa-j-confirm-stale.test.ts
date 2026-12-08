import { afterEach, expect, it, vi } from 'vitest';
import { totp } from '../src/lib/totp.js';
import { createTestApp, type TestApp } from './helpers.js';

/**
 * PL-038 (QA): `setup/confirm` com a configuração trocada durante a espera do scrypt. Scrypt segurado de propósito.
 * Corrigido (decisão do dono, 2026-12-03): a confirmação só vale para a configuração que conferiu.
 */

const spy = vi.hoisted(() => ({ gate: null as Promise<void> | null, reached: null as (() => void) | null }));
vi.mock('../src/lib/crypto.js', async (original) => {
  const real = await original<typeof import('../src/lib/crypto.js')>();
  return {
    ...real,
    deriveKey: async (...args: Parameters<typeof real.deriveKey>) => {
      const key = await real.deriveKey(...args);
      const gate = spy.gate;
      if (gate) {
        spy.gate = null; // só o primeiro scrypt depois de armado
        spy.reached?.();
        await gate;
      }
      return key;
    },
  };
});

let t: TestApp;
afterEach(async () => t?.close());

const MASTER_A = 'palavra mestre numero um longa';
const MASTER_B = 'palavra mestre numero dois longa';
const post = (url: string, payload: object) => t.req({ method: 'POST', url, payload });
const row = () =>
  t.ctx.adb.asService((db) => db.get<{ wrapped_dek: string; totp_confirmed: boolean; failed_attempts: number }>('SELECT wrapped_dek, totp_confirmed, failed_attempts FROM planlifedrb.vault_config'));

it('setup simultâneo troca a chave durante a confirmação → 409 VAULT_SETUP_CHANGED, nada confirmado, sem sessão nem códigos; a config nova confirma depois', { timeout: 90_000 }, async () => {
  t = await createTestApp();
  const a = (await post('/api/vault/setup', { masterPassword: MASTER_A })).json();
  const codeA = totp(a.secret, t.clock.now().getTime());

  let release!: () => void;
  spy.gate = new Promise<void>((r) => (release = r));
  const reached = new Promise<void>((r) => (spy.reached = r));
  const confirming = post('/api/vault/setup/confirm', { masterPassword: MASTER_A, code: codeA });
  await reached; // a confirmação já leu a config A e derivou a chave; está parada

  const b = await post('/api/vault/setup', { masterPassword: MASTER_B }); // troca salt, chave e segredo TOTP
  expect(b.statusCode).toBe(200);
  const before = await row();
  expect(before!.totp_confirmed).toBe(false);

  release();
  const c = await confirming;
  expect(c.statusCode).toBe(409);
  expect(c.json().error.code).toBe('VAULT_SETUP_CHANGED');
  expect(c.json().vaultToken).toBeUndefined();
  expect(c.json().recoveryCodes).toBeUndefined();
  expect(await row()).toEqual({ ...before }); // nem confirmado, nem contado como erro
  expect((await t.ctx.adb.asService((db) => db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM planlifedrb.vault_recovery_codes')))!.n).toBe(0);

  // O fluxo recomeça com a configuração que ficou (B): confirma, grava e reabre com a palavra B.
  const ok = await post('/api/vault/setup/confirm', { masterPassword: MASTER_B, code: totp(b.json().secret, t.clock.now().getTime()) });
  expect(ok.statusCode, ok.body).toBe(200);
  const vaultToken = ok.json().vaultToken as string;
  expect((await t.req({ method: 'POST', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken }, payload: { title: 'x', password: 'abc123XYZ!' } })).statusCode).toBe(201);
  await post('/api/vault/lock', {});
  t.clock.advance(31_000);
  const unlockB = await post('/api/vault/unlock', { masterPassword: MASTER_B, totpCode: totp(b.json().secret, t.clock.now().getTime()) });
  expect(unlockB.statusCode).toBe(200);
  const list = await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': unlockB.json().vaultToken } });
  expect(list.json()).toHaveLength(1); // a entrada gravada abre: nenhuma perda de dados
});

it('Cofre apagado (reset) durante a confirmação → 409 VAULT_SETUP_CHANGED, sem recriar nada', { timeout: 90_000 }, async () => {
  t = await createTestApp();
  const a = (await post('/api/vault/setup', { masterPassword: MASTER_A })).json();
  let release!: () => void;
  spy.gate = new Promise<void>((r) => (release = r));
  const reached = new Promise<void>((r) => (spy.reached = r));
  const confirming = post('/api/vault/setup/confirm', { masterPassword: MASTER_A, code: totp(a.secret, t.clock.now().getTime()) });
  await reached;
  expect((await post('/api/vault/reset', { loginPassword: 'senha-forte-123', confirmation: 'APAGAR COFRE' })).statusCode).toBe(200);
  release();
  const c = await confirming;
  expect([c.statusCode, c.json().error.code]).toEqual([409, 'VAULT_SETUP_CHANGED']);
  expect(await t.ctx.adb.asService((db) => db.get('SELECT 1 FROM planlifedrb.vault_config'))).toBeUndefined();
});
