/**
 * Testes da camada de banco de dados assíncrona (PL-006).
 * Exercita: type parsers, transação ambiente, isolamento de concorrência, RLS.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { PGliteDatabase } from '../src/db/pglite.js';
import { parseJson, PG_OID } from '../src/db/types.js';
import { createTestDatabase, createTestUser, truncateBusinessTables } from '../src/db/test-harness.js';
import type { PGliteDatabase as PGliteDatabaseType } from '../src/db/pglite.js';

// ─── parseJson ───────────────────────────────────────────────────────────────

describe('parseJson', () => {
  it('retorna objeto já desserializado (jsonb do pg)', () => {
    const val = { a: 1 };
    expect(parseJson(val, null)).toBe(val);
  });

  it('parseia string JSON', () => {
    expect(parseJson('{"x":2}', null)).toEqual({ x: 2 });
  });

  it('retorna fallback para string vazia', () => {
    expect(parseJson('', [])).toEqual([]);
  });

  it('retorna fallback para string inválida', () => {
    expect(parseJson('{nope}', null)).toBeNull();
  });

  it('retorna fallback para null', () => {
    expect(parseJson(null, 'fb')).toBe('fb');
  });

  it('retorna fallback para undefined', () => {
    expect(parseJson(undefined, 42)).toBe(42);
  });
});

// ─── Type parsers (via PGlite) ────────────────────────────────────────────────

describe('type parsers', () => {
  let db: PGliteDatabaseType;

  beforeAll(async () => {
    db = new PGliteDatabase();
  });

  it('date → string YYYY-MM-DD', async () => {
    const row = await db.get<{ v: string }>(`SELECT '2026-01-15'::date AS v`);
    expect(row?.v).toBe('2026-01-15');
    expect(typeof row?.v).toBe('string');
  });

  it('time → string HH:MM (trunca segundos)', async () => {
    const row = await db.get<{ v: string }>(`SELECT '09:05:00'::time AS v`);
    expect(row?.v).toBe('09:05');
  });

  it('timestamptz → string ISO 8601 UTC', async () => {
    const row = await db.get<{ v: string }>(
      `SELECT '2026-06-01T12:00:00+00:00'::timestamptz AS v`,
    );
    expect(row?.v).toBe('2026-06-01T12:00:00.000Z');
  });

  it('int8/bigint → number', async () => {
    const row = await db.get<{ v: number }>(`SELECT 9007199254740991::int8 AS v`);
    expect(row?.v).toBe(9007199254740991);
    expect(typeof row?.v).toBe('number');
  });

  it('numeric → number (parseFloat)', async () => {
    const row = await db.get<{ v: number }>(`SELECT 3.14::numeric AS v`);
    expect(row?.v).toBeCloseTo(3.14);
    expect(typeof row?.v).toBe('number');
  });

  it('jsonb → objeto desserializado', async () => {
    const row = await db.get<{ v: { ok: boolean } }>(`SELECT '{"ok":true}'::jsonb AS v`);
    expect(row?.v).toEqual({ ok: true });
    expect(typeof row?.v).toBe('object');
  });

  it('PG_OID contém os OIDs corretos', () => {
    expect(PG_OID.date).toBe(1082);
    expect(PG_OID.time).toBe(1083);
    expect(PG_OID.timestamptz).toBe(1184);
    expect(PG_OID.int8).toBe(20);
    expect(PG_OID.numeric).toBe(1700);
    expect(PG_OID.jsonb).toBe(3802);
  });
});

// ─── Transação ambiente ────────────────────────────────────────────────────────

describe('transação ambiente (AsyncLocalStorage)', () => {
  let db: PGliteDatabaseType;

  beforeAll(async () => {
    db = new PGliteDatabase();
    await db.exec(`
      CREATE TABLE IF NOT EXISTS _tx_test (
        id   serial PRIMARY KEY,
        val  text NOT NULL
      )
    `);
  });

  it('rollback do externo desfaz tudo (serviço chamado dentro de asService)', async () => {
    await expect(
      db.asService(async (sdb) => {
        await sdb.run(`INSERT INTO _tx_test (val) VALUES ($1)`, ['a']);
        // chamada aninhada reutiliza a mesma transação
        await sdb.transaction(async (tdb) => {
          await tdb.run(`INSERT INTO _tx_test (val) VALUES ($1)`, ['b']);
        });
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    const rows = await db.all<{ val: string }>(`SELECT val FROM _tx_test`);
    expect(rows).toHaveLength(0);
  });

  it('duas transações independentes têm contextos separados (rollback não interfere)', async () => {
    // tx1 falha → rollback de 'txA'
    // tx2 é independente e deve persistir 'txB'
    await expect(
      db.transaction(async (tdb) => {
        await tdb.run(`INSERT INTO _tx_test (val) VALUES ($1)`, ['txA']);
        throw new Error('force rollback A');
      }),
    ).rejects.toThrow('force rollback A');

    await db.transaction(async (tdb) => {
      await tdb.run(`INSERT INTO _tx_test (val) VALUES ($1)`, ['txB']);
    });

    const rows = await db.all<{ val: string }>(`SELECT val FROM _tx_test ORDER BY val`);
    // 'txA' foi revertido, 'txB' persiste
    expect(rows.map((r) => r.val)).toEqual(['txB']);
  });

  it('nested transaction() reutiliza conexão (não inicia nova transação)', async () => {
    let outerRolledBack = false;
    await expect(
      db.transaction(async (outer) => {
        await outer.run(`INSERT INTO _tx_test (val) VALUES ($1)`, ['outer']);
        // chamada aninhada reutiliza a mesma transação
        await outer.transaction(async (inner) => {
          await inner.run(`INSERT INTO _tx_test (val) VALUES ($1)`, ['inner']);
        });
        throw new Error('rollback outer');
      }),
    ).rejects.toThrow();
    outerRolledBack = true;

    // 'inner' e 'outer' devem ter sido revertidos juntos
    const rows = await db.all<{ val: string }>(
      `SELECT val FROM _tx_test WHERE val IN ('outer','inner')`,
    );
    expect(outerRolledBack).toBe(true);
    expect(rows).toHaveLength(0);
  });
});

// ─── RLS via asUser ────────────────────────────────────────────────────────────

describe('RLS (asUser)', () => {
  let db: PGliteDatabaseType;
  let user1: Awaited<ReturnType<typeof createTestUser>>;
  let user2: Awaited<ReturnType<typeof createTestUser>>;

  beforeAll(async () => {
    db = await createTestDatabase();
    user1 = await createTestUser(db, { email: 'u1@test.com', name: 'User 1' });
    user2 = await createTestUser(db, { email: 'u2@test.com', name: 'User 2' });

    // Insere um hábito para user1 como service (bypassa RLS)
    await db.asService(async (sdb) => {
      await sdb.run(
        `INSERT INTO planlifedrb.habits
           (user_id, name, frequency_type, start_date)
         VALUES ($1, $2, $3, $4)`,
        [user1.userId, 'Hábito U1', 'daily', '2026-01-01'],
      );
    });
  });

  it('asUser isolado: query sem filtro só vê linhas do próprio usuário', async () => {
    const habits = await db.asUser(user1.claims, (udb) =>
      udb.all<{ name: string }>(`SELECT name FROM planlifedrb.habits`),
    );
    expect(habits).toHaveLength(1);
    expect(habits[0]?.name).toBe('Hábito U1');

    // user2 não enxerga nada (sem hábitos próprios)
    const habits2 = await db.asUser(user2.claims, (udb) =>
      udb.all<{ name: string }>(`SELECT name FROM planlifedrb.habits`),
    );
    expect(habits2).toHaveLength(0);
  });

  it('asUser não consegue escrever em vault_config (42501 / permissão negada)', async () => {
    await expect(
      db.asUser(user1.claims, (udb) =>
        udb.run(
          `INSERT INTO planlifedrb.vault_config
             (user_id, salt, kdf, wrapped_dek, totp_secret_enc)
           VALUES ($1, $2, $3::jsonb, $4, $5)`,
          [
            user1.userId,
            'salt',
            '{"type":"argon2id"}',
            'wrapped',
            'totpsec',
          ],
        ),
      ),
    ).rejects.toThrow();
  });

  it('asService consegue escrever em vault_config com filtro por user_id', async () => {
    await expect(
      db.asService(async (sdb) => {
        await sdb.run(
          `INSERT INTO planlifedrb.vault_config
             (user_id, salt, kdf, wrapped_dek, totp_secret_enc)
           VALUES ($1, $2, $3::jsonb, $4, $5)`,
          [
            user1.userId,
            'salt-svc',
            '{"type":"argon2id"}',
            'wrapped-svc',
            'totp-svc',
          ],
        );
      }),
    ).resolves.not.toThrow();

    // Confirma que foi inserido (como service)
    const row = await db.asService((sdb) =>
      sdb.get<{ user_id: string }>(
        `SELECT user_id FROM planlifedrb.vault_config WHERE user_id = $1`,
        [user1.userId],
      ),
    );
    expect(row?.user_id).toBe(user1.userId);
  });
});

// ─── truncateBusinessTables helper ───────────────────────────────────────────

describe('truncateBusinessTables', () => {
  let db: PGliteDatabaseType;
  let user: Awaited<ReturnType<typeof createTestUser>>;

  beforeAll(async () => {
    db = await createTestDatabase();
    user = await createTestUser(db, { email: 'trunc@test.com', name: 'Trunc' });
  });

  it('limpa tabelas de negócio sem remover perfis', async () => {
    // insere um plano
    await db.asService((sdb) =>
      sdb.run(
        `INSERT INTO planlifedrb.plans (user_id, title, start_date, end_date)
         VALUES ($1, $2, $3, $4)`,
        [user.userId, 'Plano Teste', '2026-01-01', '2026-12-31'],
      ),
    );

    await truncateBusinessTables(db);

    const plans = await db.all(`SELECT * FROM planlifedrb.plans`);
    expect(plans).toHaveLength(0);

    // perfil ainda existe
    const perfil = await db.get(`SELECT user_id FROM planlifedrb.perfis WHERE user_id = $1`, [
      user.userId,
    ]);
    expect(perfil).toBeDefined();
  });
});
