import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { nome } from './cases.js';
import { asRole, claimsFor, createDb, errorOf, insertAuthUser, planlifeMeta } from './helpers.js';

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
}, 60_000);

async function activeUser(n: string) {
  const u = await insertAuthUser(db, { meta: planlifeMeta(n) });
  return { id: u.id, claims: await claimsFor(db, u.id) };
}

describe('Endurecimento: idempotency_keys (PL-016)', () => {
  it(nome('DB-29'), async () => {
    const a = await activeUser('IdemRead');
    const err = await errorOf(
      asRole(db, a.claims, (tx) => tx.query(`select * from planlifedrb.idempotency_keys`)),
    );
    expect(err).toMatch(/permission denied/i);
  });

  it(nome('DB-30'), async () => {
    const a = await activeUser('IdemWrite');
    const err = await errorOf(
      asRole(db, a.claims, (tx) =>
        tx.query(
          `insert into planlifedrb.idempotency_keys (user_id, key, route, request_hash, status) values (auth.uid(), gen_random_uuid(), '/habits', 'h', 'in_progress')`,
        ),
      ),
    );
    expect(err).toMatch(/permission denied/i);
  });
});

describe('Integridade: idempotency_keys (PL-016)', () => {
  it(nome('DB-31'), async () => {
    const a = await activeUser('Cascade');
    // Insere diretamente como service (sem asRole → owner do banco)
    await db.query(
      `insert into planlifedrb.idempotency_keys (user_id, key, route, request_hash, status) values ($1, gen_random_uuid(), '/habits', 'abc', 'in_progress')`,
      [a.id],
    );
    expect(
      (await db.query(`select 1 from planlifedrb.idempotency_keys where user_id = $1`, [a.id])).rows,
    ).toHaveLength(1);
    await db.query(`delete from auth.users where id = $1`, [a.id]);
    expect(
      (await db.query(`select 1 from planlifedrb.idempotency_keys where user_id = $1`, [a.id])).rows,
    ).toHaveLength(0);
  });

  it(nome('DB-32'), async () => {
    const a = await activeUser('Status');
    // Status inválido rejeitado
    const err = await errorOf(
      db.query(
        `insert into planlifedrb.idempotency_keys (user_id, key, route, request_hash, status) values ($1, gen_random_uuid(), '/habits', 'abc', 'pending')`,
        [a.id],
      ),
    );
    expect(err).toMatch(/check/i);
    // Status válido aceito
    expect(
      await errorOf(
        db.query(
          `insert into planlifedrb.idempotency_keys (user_id, key, route, request_hash, status) values ($1, gen_random_uuid(), '/habits', 'abc2', 'in_progress')`,
          [a.id],
        ),
      ),
    ).toBeNull();
    expect(
      await errorOf(
        db.query(
          `insert into planlifedrb.idempotency_keys (user_id, key, route, request_hash, status) values ($1, gen_random_uuid(), '/habits', 'abc3', 'completed')`,
          [a.id],
        ),
      ),
    ).toBeNull();
  });
});

describe('Estrutura: conferência após PL-016', () => {
  it(nome('DB-33'), async () => {
    const r = await db.query<{ c: number; all_rls: boolean }>(
      `select count(*)::int as c, bool_and(rowsecurity) as all_rls from pg_tables where schemaname = 'planlifedrb'`,
    );
    expect(r.rows[0]!.c).toBe(23);
    expect(r.rows[0]!.all_rls).toBe(true);
  });
});
