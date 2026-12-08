/**
 * PL-017 — Helper de idempotência para rotas de criação.
 * Usa a tabela planlifedrb.idempotency_keys (criada pelo PL-016) para garantir
 * que requisições com o mesmo Idempotency-Key nunca duplicam dados.
 */
import { createHmac } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/types.js';
import { subKey } from './crypto.js';
import { AppError } from './errors.js';

const uuidSchema = z.string().uuid();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface IdempotencyRow {
  user_id: string;
  key: string;
  route: string;
  request_hash: string;
  status: 'in_progress' | 'completed';
  status_code: number | null;
  response: unknown;
  resource_id: string | null;
}

/** JSON canônico com chaves ordenadas (para hash determinístico independente da ordem). */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalJson).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const sorted = Object.keys(obj).sort();
  return '{' + sorted.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

/** HMAC-SHA256 sobre `data` usando a chave derivada de APP_SECRET. */
export function computeRequestHash(hmacKey: Buffer, route: string, body: unknown): string {
  return createHmac('sha256', hmacKey).update(route + canonicalJson(body)).digest('hex');
}

function extractResourceId(result: unknown): string | undefined {
  if (result && typeof result === 'object' && 'id' in result) {
    const id = (result as { id: unknown }).id;
    if (typeof id === 'string' && UUID_RE.test(id)) return id;
  }
  return undefined;
}

export type IdempotentHelper = <T>(
  request: FastifyRequest,
  reply: FastifyReply,
  options: { route: string; storeResponse?: boolean },
  fn: () => Promise<T>,
) => Promise<T>;

/**
 * Cria o helper `idempotent()` atado a uma instância de Database e ao segredo da aplicação.
 * Deve ser chamado uma vez na inicialização do app/serviço.
 */
export function createIdempotentHelper(db: Database, appSecret: string): IdempotentHelper {
  const hmacKey = subKey(appSecret, 'idempotency');

  return async function idempotent<T>(
    request: FastifyRequest,
    reply: FastifyReply,
    options: { route: string; storeResponse?: boolean },
    fn: () => Promise<T>,
  ): Promise<T> {
    // 1. Valida header Idempotency-Key (UUID obrigatório)
    const rawKey = request.headers['idempotency-key'];
    const keyStr = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (!keyStr || !uuidSchema.safeParse(keyStr).success) {
      throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Header Idempotency-Key é obrigatório e deve ser um UUID válido');
    }

    const userId = request.user.id;
    const { route, storeResponse = true } = options;
    const requestHash = computeRequestHash(hmacKey, route, request.body);

    // 2. Abre transação de serviço — idempotency_keys exige service_role (sem política para authenticated)
    return await db.asService(async (sdb) => {
      // 3. Tenta inserir a chave; ON CONFLICT não insere, não falha
      const rows = await sdb.all<IdempotencyRow>(
        `INSERT INTO planlifedrb.idempotency_keys (user_id, key, route, request_hash, status)
         VALUES ($1, $2, $3, $4, 'in_progress')
         ON CONFLICT (user_id, key) DO NOTHING
         RETURNING *`,
        [userId, keyStr, route, requestHash],
      );

      if (rows.length === 0) {
        // 4. Conflito: chave já existe para este usuário
        const existing = await sdb.get<IdempotencyRow>(
          `SELECT * FROM planlifedrb.idempotency_keys WHERE user_id = $1 AND key = $2`,
          [userId, keyStr],
        );
        if (!existing) {
          throw new AppError(500, 'INTERNAL', 'Estado inconsistente na chave de idempotência');
        }

        // Rota ou hash diferente → reutilização indevida
        if (existing.route !== route || existing.request_hash !== requestHash) {
          throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key reutilizada com rota ou conteúdo diferente');
        }

        // Já completado → replay
        if (existing.status === 'completed') {
          reply.header('Idempotency-Replayed', 'true');
          reply.code(existing.status_code ?? 200);
          if (existing.response !== null) {
            return existing.response as T;
          }
          // storeResponse:false (cofre) — devolve hint com resource_id
          return { id: existing.resource_id } as unknown as T;
        }

        // in_progress → requisição concorrente
        throw new AppError(409, 'IDEMPOTENCY_IN_PROGRESS', 'Requisição em processamento. Aguarde e tente novamente.');
      }

      // 5. Nova chave — executa fn() na mesma transação ambiente (via AsyncLocalStorage)
      const result = await fn();

      // 6. Reseta o role caso fn() tenha chamado db.asUser() (SET LOCAL ROLE authenticated)
      await sdb.run('RESET ROLE');

      // 7. Grava o resultado antes do commit
      const statusCode = reply.statusCode || 200;
      const resourceId = extractResourceId(result);

      await sdb.run(
        `UPDATE planlifedrb.idempotency_keys
         SET status = 'completed', status_code = $1, response = $2, resource_id = $3
         WHERE user_id = $4 AND key = $5`,
        [statusCode, storeResponse ? JSON.stringify(result) : null, resourceId ?? null, userId, keyStr],
      );

      return result;
    });
  };
}
