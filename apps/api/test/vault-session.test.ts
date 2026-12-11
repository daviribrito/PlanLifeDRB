import { describe, expect, it } from 'vitest';
import { createTestDatabase, createTestUser } from '../src/db/test-harness.js';
import { VaultSessionStore } from '../src/modules/vault/vault-session.js';
import { FakeClock } from './helpers.js';

const TTL = 60_000;
const SECRET = 'segredo-de-teste-do-app';
const dek = () => Buffer.alloc(32, 7);

async function setup() {
  const db = await createTestDatabase();
  const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
  const u1 = (await createTestUser(db, { email: 'u1@example.com', name: 'U1' })).userId;
  const u2 = (await createTestUser(db, { email: 'u2@example.com', name: 'U2' })).userId;
  return { db, clock, u1, u2, store: new VaultSessionStore(db, clock, TTL, SECRET) };
}

describe('VaultSessionStore (Postgres, ADR 0002)', () => {
  it('outra instância da API (outro processo serverless) enxerga a sessão aberta', async () => {
    const { db, clock, u1, store } = await setup();
    const { token } = await store.create(u1, dek());
    const outraInstancia = new VaultSessionStore(db, clock, TTL, SECRET);
    expect(await outraInstancia.touch(u1, token)).toEqual(dek());
  });

  it('expiração deslizante; token de outro usuário, expirado ou ausente não serve', async () => {
    const { clock, u1, u2, store } = await setup();
    const { token, expiresAt } = await store.create(u1, dek());
    expect(expiresAt).toBe('2026-12-01T12:01:00.000Z');
    expect(await store.touch(u2, token)).toBeNull();
    clock.advance(30_000);
    expect((await store.session(u1, token))?.expiresAt).toBe('2026-12-01T12:01:30.000Z');
    clock.advance(TTL);
    expect(await store.session(u1, token)).toBeNull();
    expect(await store.touch(u1, undefined)).toBeNull();
  });

  it('uma sessão por usuário: abrir de novo invalida o token anterior; revokeUser tranca', async () => {
    const { u1, store } = await setup();
    const a = await store.create(u1, dek());
    const b = await store.create(u1, dek());
    expect(await store.touch(u1, a.token)).toBeNull();
    expect(await store.touch(u1, b.token)).not.toBeNull();
    await store.revokeUser(u1);
    expect(await store.touch(u1, b.token)).toBeNull();
  });

  it('o banco não guarda a DEK nem o token em claro, e sem o APP_SECRET certo a linha não abre', async () => {
    const { db, clock, u1, store } = await setup();
    const { token } = await store.create(u1, Buffer.alloc(32, 0xab));
    const row = await db.asService((d) =>
      d.get<{ token_hash: string; dek: string }>(
        `SELECT token_hash, convert_from(dek_enc, 'UTF8') AS dek FROM planlifedrb.vault_sessions WHERE user_id = $1`,
        [u1],
      ),
    );
    expect(row?.token_hash).not.toContain(token);
    expect(row?.dek).not.toContain(Buffer.alloc(32, 0xab).toString('base64'));
    expect(await new VaultSessionStore(db, clock, TTL, 'outro-segredo').touch(u1, token)).toBeNull();
  });

  it('criar uma sessão apaga as expiradas de outros usuários', async () => {
    const { db, clock, u1, u2, store } = await setup();
    await store.create(u1, dek());
    clock.advance(TTL + 1);
    await store.create(u2, dek());
    const rows = await db.asService((d) => d.all<{ user_id: string }>('SELECT user_id FROM planlifedrb.vault_sessions'));
    expect(rows.map((r) => r.user_id)).toEqual([u2]);
  });
});
