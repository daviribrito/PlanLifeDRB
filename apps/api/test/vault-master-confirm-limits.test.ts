import { afterEach, expect, it } from 'vitest';
import { totp } from '../src/lib/totp.js';
import { createTestApp, type TestApp } from './helpers.js';

/** PL-037 e PL-038 (decisão do dono, 2026-12-03) — pedidos em paralelo e os dois contadores juntos. Scrypt real. */

let t: TestApp;
afterEach(async () => t?.close());

const LOGIN = 'senha-forte-123'; // do helper
const MASTER = 'minha palavra mestre super longa';
const WRONG = 'errada errada errada';
const post = (url: string, payload: object, headers: Record<string, string> = {}) => t.req({ method: 'POST', url: `/api/vault${url}`, payload, headers });
const code = (secret: string) => totp(secret, t.clock.now().getTime());
const login = (password: string) => t.req({ method: 'POST', url: '/api/auth/login', token: null, payload: { email: 'davi@example.com', password } });
const cfg = () => t.ctx.db.get<{ failed_attempts: number; locked_until: string | null; wrapped_dek: string }>('SELECT * FROM vault_config')!;
const sorted = (rs: { statusCode: number }[]) => rs.map((r) => r.statusCode).sort();

async function configured() {
  const { secret } = (await post('/setup', { masterPassword: MASTER })).json();
  const c = await post('/setup/confirm', { masterPassword: MASTER, code: code(secret) });
  expect(c.statusCode, c.body).toBe(200);
  return { secret: secret as string, vaultToken: c.json().vaultToken as string };
}

it('/master: 12 palpites em paralelo → 5 avaliados, 7 recusados com 423, Cofre bloqueado e fechado', async () => {
  t = await createTestApp();
  const { vaultToken } = await configured();
  const rs = await Promise.all(
    Array.from({ length: 12 }, () => post('/master', { currentMasterPassword: WRONG, newMasterPassword: 'nova palavra mestre longa', totpCode: '123456' }, { 'x-vault-token': vaultToken })),
  );
  expect(sorted(rs)).toEqual([...Array<number>(5).fill(401), ...Array<number>(7).fill(423)]);
  expect(cfg().locked_until).not.toBeNull();
  t.clock.advance(16 * 60_000);
  expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } })).json().error.code).toBe('VAULT_LOCKED');
}, 60_000);

it('/setup/confirm: 12 palpites em paralelo → 5 avaliados, 7 recusados com 423, nada confirmado', async () => {
  t = await createTestApp();
  await post('/setup', { masterPassword: MASTER });
  const rs = await Promise.all(Array.from({ length: 12 }, () => post('/setup/confirm', { masterPassword: WRONG, code: '123456' })));
  expect(sorted(rs)).toEqual([...Array<number>(5).fill(401), ...Array<number>(7).fill(423)]);
  expect(t.ctx.db.get<{ totp_confirmed: number }>('SELECT totp_confirmed FROM vault_config')!.totp_confirmed).toBe(0);
}, 60_000);

it('/master: duas trocas simultâneas com o mesmo código → só uma vale; a outra conta como erro', async () => {
  t = await createTestApp();
  const { secret, vaultToken } = await configured();
  t.clock.advance(31_000);
  const c = code(secret);
  const [a, b] = await Promise.all(
    ['primeira nova palavra longa', 'segunda nova palavra longa'].map((w) => post('/master', { currentMasterPassword: MASTER, newMasterPassword: w, totpCode: c }, { 'x-vault-token': vaultToken })),
  );
  expect(sorted([a!, b!])).toEqual([200, 401]);
  const winner = a!.statusCode === 200 ? 'primeira nova palavra longa' : 'segunda nova palavra longa';
  await post('/lock', {});
  t.clock.advance(31_000);
  expect((await post('/unlock', { masterPassword: winner, totpCode: code(secret) })).statusCode).toBe(200);
}, 60_000);

it('/master legítima: troca, conta 1 no login e a palavra nova abre; abrir o Cofre não zera o limite do login', async () => {
  t = await createTestApp();
  const { secret, vaultToken } = await configured(); // 1 no login
  t.clock.advance(31_000);
  const r = await post('/master', { currentMasterPassword: MASTER, newMasterPassword: 'nova palavra mestre longa', totpCode: code(secret) }, { 'x-vault-token': vaultToken });
  expect(r.statusCode, r.body).toBe(200);
  await post('/lock', {});
  t.clock.advance(31_000);
  expect((await post('/unlock', { masterPassword: 'nova palavra mestre longa', totpCode: code(secret) })).statusCode).toBe(200);
  // login: 1 (setup) + 1 (troca) + 3 = 5, mesmo depois do unlock
  for (let i = 0; i < 3; i++) expect((await login('senha-errada-000')).statusCode).toBe(401);
  expect((await login(LOGIN)).statusCode).toBe(429);
}, 60_000);

it('/master com o login bloqueado: credenciais erradas → 401 (sem comparar); certas → 429, e nada muda', async () => {
  t = await createTestApp();
  const { secret, vaultToken } = await configured();
  for (let i = 0; i < 4; i++) await login('senha-errada-000'); // 1 (setup) + 4 = 5
  const wrong = await post('/master', { currentMasterPassword: WRONG, newMasterPassword: LOGIN, totpCode: '123456' }, { 'x-vault-token': vaultToken });
  expect(wrong.statusCode).toBe(429); // o limite do login é conferido antes de tudo: nem o 401 sai
  t.clock.advance(31_000);
  const right = await post('/master', { currentMasterPassword: MASTER, newMasterPassword: LOGIN, totpCode: code(secret) }, { 'x-vault-token': vaultToken });
  expect(right.json()).toEqual(wrong.json());
  expect(cfg().failed_attempts).toBe(0);
}, 60_000);

it('reset com Cofre: 12 em paralelo, uma é a senha certa → no máximo 5 avaliadas; Cofre e login bloqueados se nada foi apagado', async () => {
  t = await createTestApp();
  await configured();
  t.clock.advance(16 * 60_000);
  const rs = await Promise.all(
    Array.from({ length: 12 }, (_, i) => post('/reset', { loginPassword: i === 3 ? LOGIN : `senha-errada-${i}`, confirmation: 'APAGAR COFRE' })),
  );
  expect(rs.filter((r) => r.statusCode === 200 || r.statusCode === 401).length).toBeLessThanOrEqual(5);
  expect(rs.every((r) => [200, 401, 423, 429].includes(r.statusCode))).toBe(true);
  if (!rs.some((r) => r.statusCode === 200)) {
    expect(cfg().locked_until).not.toBeNull();
    expect((await login(LOGIN)).statusCode).toBe(429);
  }
}, 60_000);
