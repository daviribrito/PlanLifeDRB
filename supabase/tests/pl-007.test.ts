import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { nome } from './cases.js';
import { asRole, claimsFor, createDb, createDbUpTo, errorOf, insertAuthUser, planlifeMeta } from './helpers.js';

let db: PGlite;
let db007: PGlite;

beforeAll(async () => {
  [db, db007] = await Promise.all([createDb(), createDbUpTo('20261201000003')]);
}, 120_000);

async function activeUser(n: string) {
  const u = await insertAuthUser(db, { meta: planlifeMeta(n) });
  return { id: u.id, claims: await claimsFor(db, u.id) };
}

describe('Endurecimento: vault_sessions (PL-007)', () => {
  it(nome('DB-25'), async () => {
    const a = await activeUser('VaultRead');
    const err = await errorOf(
      asRole(db, a.claims, (tx) => tx.query(`select * from planlifedrb.vault_sessions`)),
    );
    expect(err).toMatch(/permission denied/i);
  });

  it(nome('DB-26'), async () => {
    const a = await activeUser('VaultWrite');
    const err = await errorOf(
      asRole(db, a.claims, (tx) =>
        tx.query(
          `insert into planlifedrb.vault_sessions (user_id, token_hash, dek_enc, expires_at) values (auth.uid(), 'h', '\\x00', now() + interval '1 hour')`,
        ),
      ),
    );
    expect(err).toMatch(/permission denied/i);
  });
});

describe('Endurecimento: perfis.notificacoes_geradas_em (PL-007)', () => {
  it(nome('DB-27'), async () => {
    const a = await activeUser('Throttle');
    const err = await errorOf(
      asRole(db, a.claims, (tx) =>
        tx.query(`update planlifedrb.perfis set notificacoes_geradas_em = now()`),
      ),
    );
    expect(err).toMatch(/permission denied/i);
    // coluna permanece NULL (não foi alterada)
    const val = await db.query<{ notificacoes_geradas_em: unknown }>(
      `select notificacoes_geradas_em from planlifedrb.perfis where user_id = $1`,
      [a.id],
    );
    expect(val.rows[0]!.notificacoes_geradas_em).toBeNull();
  });
});

describe('Estrutura: conferência após PL-007', () => {
  it(nome('DB-28'), async () => {
    const r = await db007.query<{ c: number; all_rls: boolean }>(
      `select count(*)::int as c, bool_and(rowsecurity) as all_rls from pg_tables where schemaname = 'planlifedrb'`,
    );
    expect(r.rows[0]!.c).toBe(20);
    expect(r.rows[0]!.all_rls).toBe(true);
  });
});
