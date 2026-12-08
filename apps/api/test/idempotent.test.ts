/**
 * PL-017 — Testes do helper idempotent().
 * Exercita: validação do header, replay, reutilização indevida, isolamento por usuário,
 * rollback em erro, storeResponse:false, HMAC vs SHA-256 puro, concorrência simulada.
 */
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createIdempotentHelper, computeRequestHash, canonicalJson } from '../src/lib/idempotent.js';
import { subKey } from '../src/lib/crypto.js';
import { createTestDatabase, createTestUser, type TestUser } from '../src/db/test-harness.js';
import type { PGliteDatabase } from '../src/db/pglite.js';

// ─── Helpers de teste ─────────────────────────────────────────────────────────

function makeReply(initialCode = 200) {
  let code = initialCode;
  const headers: Record<string, string> = {};
  return {
    get statusCode() { return code; },
    code(c: number) { code = c; return this; },
    header(k: string, v: string) { headers[k] = v; return this; },
    _headers: headers,
  } as unknown as FastifyReply & { _headers: Record<string, string> };
}

function makeReq(
  userId: string,
  idempotencyKey: string | undefined,
  body: unknown = {},
): FastifyRequest {
  return {
    user: { id: userId } as never,
    headers: idempotencyKey ? { 'idempotency-key': idempotencyKey } : {},
    body,
  } as unknown as FastifyRequest;
}

// ─── Setup ───────────────────────────────────────────────────────────────────

const APP_SECRET = 'test-app-secret-pl017';
const ROUTE = 'POST /test/resource';

let db: PGliteDatabase;
let user1: TestUser;
let user2: TestUser;
let idempotent: ReturnType<typeof createIdempotentHelper>;

beforeAll(async () => {
  db = await createTestDatabase();
  user1 = await createTestUser(db, { email: 'user1@test.com', name: 'User 1' });
  user2 = await createTestUser(db, { email: 'user2@test.com', name: 'User 2' });
  idempotent = createIdempotentHelper(db, APP_SECRET);
});

afterAll(async () => {
  await db.raw.close();
});

beforeEach(async () => {
  await db.run(`DELETE FROM planlifedrb.idempotency_keys`);
});

// ─── 1. Sem header → 400 ─────────────────────────────────────────────────────

describe('validação do header Idempotency-Key', () => {
  it('sem header → 400 IDEMPOTENCY_KEY_REQUIRED', async () => {
    const req = makeReq(user1.userId, undefined);
    await expect(
      idempotent(req, makeReply(), { route: ROUTE }, async () => ({ ok: true })),
    ).rejects.toMatchObject({ statusCode: 400, code: 'IDEMPOTENCY_KEY_REQUIRED' });
  });

  it('header não-UUID → 400 IDEMPOTENCY_KEY_REQUIRED', async () => {
    const req = makeReq(user1.userId, 'not-a-uuid');
    await expect(
      idempotent(req, makeReply(), { route: ROUTE }, async () => ({ ok: true })),
    ).rejects.toMatchObject({ statusCode: 400, code: 'IDEMPOTENCY_KEY_REQUIRED' });
  });

  it('header UUID válido → executa normalmente', async () => {
    const req = makeReq(user1.userId, randomUUID(), { name: 'x' });
    const result = await idempotent(req, makeReply(), { route: ROUTE }, async () => ({ id: randomUUID(), name: 'x' }));
    expect(result).toMatchObject({ name: 'x' });
  });
});

// ─── 2. Replay ───────────────────────────────────────────────────────────────

describe('replay', () => {
  it('mesmo key+rota+body → replay (mesma resposta, sem nova linha)', async () => {
    const key = randomUUID();
    const body = { name: 'meu recurso' };
    const resourceId = randomUUID();

    const reply1 = makeReply();
    const result1 = await idempotent(
      makeReq(user1.userId, key, body),
      reply1,
      { route: ROUTE },
      async () => { reply1.code(201); return { id: resourceId, name: 'meu recurso' }; },
    );

    // Segunda chamada com mesma chave
    const fnSpy = vi.fn(async () => ({ id: randomUUID(), name: 'outro' }));
    const reply2 = makeReply();
    const result2 = await idempotent(
      makeReq(user1.userId, key, body),
      reply2,
      { route: ROUTE },
      fnSpy,
    );

    expect(result2).toEqual(result1);
    expect(fnSpy).not.toHaveBeenCalled();
    expect((reply2 as unknown as { _headers: Record<string, string> })._headers['Idempotency-Replayed']).toBe('true');
    expect(reply2.statusCode).toBe(201);

    // Verificar linha única no banco
    const count = await db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
      [user1.userId, key],
    );
    expect(count?.n).toBe(1);
  });

  it('replay preserva status_code armazenado', async () => {
    const key = randomUUID();
    const body = { x: 1 };
    const reply1 = makeReply(204);
    await idempotent(makeReq(user1.userId, key, body), reply1, { route: ROUTE }, async () => ({ done: true }));

    const reply2 = makeReply();
    await idempotent(makeReq(user1.userId, key, body), reply2, { route: ROUTE }, async () => ({ done: false }));
    expect(reply2.statusCode).toBe(204);
  });
});

// ─── 3. Reutilização indevida → 422 ──────────────────────────────────────────

describe('reutilização indevida', () => {
  it('mesmo key, body diferente → 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = randomUUID();
    await idempotent(
      makeReq(user1.userId, key, { name: 'original' }),
      makeReply(),
      { route: ROUTE },
      async () => ({ id: randomUUID() }),
    );

    await expect(
      idempotent(
        makeReq(user1.userId, key, { name: 'diferente' }),
        makeReply(),
        { route: ROUTE },
        async () => ({ id: randomUUID() }),
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('mesmo key, rota diferente → 422 IDEMPOTENCY_KEY_REUSED', async () => {
    const key = randomUUID();
    const body = { name: 'x' };
    await idempotent(makeReq(user1.userId, key, body), makeReply(), { route: ROUTE }, async () => ({ id: randomUUID() }));

    await expect(
      idempotent(makeReq(user1.userId, key, body), makeReply(), { route: 'POST /outra/rota' }, async () => ({ id: randomUUID() })),
    ).rejects.toMatchObject({ statusCode: 422, code: 'IDEMPOTENCY_KEY_REUSED' });
  });
});

// ─── 4. Isolamento por usuário ────────────────────────────────────────────────

it('mesmo key, outro usuário → executa normalmente (escopo por user_id)', async () => {
  const key = randomUUID();
  const body = { name: 'compartilhado' };

  const id1 = randomUUID();
  const id2 = randomUUID();

  await idempotent(makeReq(user1.userId, key, body), makeReply(), { route: ROUTE }, async () => ({ id: id1 }));
  const result2 = await idempotent(makeReq(user2.userId, key, body), makeReply(), { route: ROUTE }, async () => ({ id: id2 }));

  expect(result2).toMatchObject({ id: id2 }); // fn() executou para user2

  const count = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM planlifedrb.idempotency_keys WHERE key = $1`,
    [key],
  );
  expect(count?.n).toBe(2); // uma linha por usuário
});

// ─── 5. Rollback em erro ──────────────────────────────────────────────────────

it('erro em fn → rollback completo, sem linha; retry reexecuta', async () => {
  const key = randomUUID();
  const body = { name: 'falha' };
  const req = makeReq(user1.userId, key, body);

  // Primeira chamada falha
  await expect(
    idempotent(req, makeReply(), { route: ROUTE }, async () => {
      throw new Error('falha intencional');
    }),
  ).rejects.toThrow('falha intencional');

  // Nenhuma linha deve ter sobrado
  const row = await db.get(
    `SELECT 1 FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
    [user1.userId, key],
  );
  expect(row).toBeUndefined();

  // Retry com mesmo key+body deve executar normalmente
  const resourceId = randomUUID();
  const result = await idempotent(req, makeReply(), { route: ROUTE }, async () => ({ id: resourceId }));
  expect(result).toMatchObject({ id: resourceId });
});

// ─── 6. storeResponse: false ──────────────────────────────────────────────────

it('storeResponse:false → response IS NULL no banco', async () => {
  const key = randomUUID();
  const resourceId = randomUUID();

  await idempotent(
    makeReq(user1.userId, key, { senha: 'secreta' }),
    makeReply(),
    { route: 'POST /vault/entries', storeResponse: false },
    async () => ({ id: resourceId }),
  );

  const row = await db.get<{ response: unknown; resource_id: string }>(
    `SELECT response, resource_id FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
    [user1.userId, key],
  );

  expect(row?.response).toBeNull();
  expect(row?.resource_id).toBe(resourceId);
});

// ─── 7. request_hash é HMAC, não SHA-256 puro ─────────────────────────────────

describe('request_hash', () => {
  it('muda com APP_SECRET diferente', async () => {
    const helper2 = createIdempotentHelper(db, 'outro-secret');
    const body = { name: 'hash-test' };
    const key1 = randomUUID();
    const key2 = randomUUID();

    await idempotent(makeReq(user1.userId, key1, body), makeReply(), { route: ROUTE }, async () => ({ id: randomUUID() }));
    await helper2(makeReq(user1.userId, key2, body), makeReply(), { route: ROUTE }, async () => ({ id: randomUUID() }));

    const row1 = await db.get<{ request_hash: string }>(
      `SELECT request_hash FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
      [user1.userId, key1],
    );
    const row2 = await db.get<{ request_hash: string }>(
      `SELECT request_hash FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
      [user1.userId, key2],
    );

    expect(row1?.request_hash).toBeDefined();
    expect(row2?.request_hash).toBeDefined();
    expect(row1?.request_hash).not.toBe(row2?.request_hash);
  });

  it('não é SHA-256 puro do corpo', async () => {
    const body = { name: 'hash-puro' };
    const key = randomUUID();

    await idempotent(makeReq(user1.userId, key, body), makeReply(), { route: ROUTE }, async () => ({ id: randomUUID() }));

    const row = await db.get<{ request_hash: string }>(
      `SELECT request_hash FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
      [user1.userId, key],
    );

    const plainSha256 = createHash('sha256').update(ROUTE + canonicalJson(body)).digest('hex');
    expect(row?.request_hash).not.toBe(plainSha256);
  });

  it('canonicalJson ordena chaves e é determinístico', () => {
    expect(canonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
    expect(canonicalJson({ b: 2, a: 1 })).toBe(canonicalJson({ a: 1, b: 2 }));
    expect(canonicalJson([1, 2, 3])).toBe('[1,2,3]');
    expect(canonicalJson(null)).toBe('null');
  });

  it('computeRequestHash é consistente com mesmos inputs', () => {
    const hmacKey = subKey(APP_SECRET, 'idempotency');
    const body = { x: 1 };
    const h1 = computeRequestHash(hmacKey, ROUTE, body);
    const h2 = computeRequestHash(hmacKey, ROUTE, body);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64); // hex SHA-256
  });
});

// ─── 8. Concorrência simulada ─────────────────────────────────────────────────

it('concorrência simulada: segunda chamada com mesma chave faz replay', async () => {
  // PGlite é single-threaded; simulamos concorrência com chamadas sequenciais
  // numa aplicação real, o segundo INSERT bloqueia no índice único até o primeiro terminar
  const key = randomUUID();
  const body = { name: 'concorrente' };
  const resourceId = randomUUID();

  const fnFirst = vi.fn(async () => ({ id: resourceId, name: 'concorrente' }));
  const fnSecond = vi.fn(async () => ({ id: randomUUID(), name: 'duplicado' }));

  // Primeira requisição completa
  const r1 = await idempotent(makeReq(user1.userId, key, body), makeReply(), { route: ROUTE }, fnFirst);

  // Segunda "requisição concorrente" (já completada) → replay
  const reply2 = makeReply();
  const r2 = await idempotent(makeReq(user1.userId, key, body), reply2, { route: ROUTE }, fnSecond);

  expect(r2).toEqual(r1);
  expect(fnSecond).not.toHaveBeenCalled();
  expect((reply2 as unknown as { _headers: Record<string, string> })._headers['Idempotency-Replayed']).toBe('true');

  // Apenas um recurso criado
  const count = await db.get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
    [user1.userId, key],
  );
  expect(count?.n).toBe(1);
});
