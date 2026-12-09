import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import type { Database, JwtClaims, Params } from './types.js';
import { normalizeParams, PG_OID } from './types.js';
import { DEFAULT_SCHEMA, sqlForSchema } from './schema.js';

// Configura parsers de tipo globais do pg (executado uma vez no import do módulo).
// Nenhuma conexão é criada aqui — só a função de parsing é registrada.
pg.types.setTypeParser(PG_OID.time, (val: string) => val.slice(0, 5)); // HH:MM:SS → HH:MM
pg.types.setTypeParser(PG_OID.timestamptz, (val: string) => new Date(val).toISOString());
pg.types.setTypeParser(PG_OID.int8, (val: string) => Number(val));
pg.types.setTypeParser(PG_OID.numeric, (val: string) => parseFloat(val));
// date (1082): sem este parser o pg devolve um Date (meia-noite local), que vira '2026-12-10T00:00:00.000Z'
// no JSON e quebra toda comparação com 'YYYY-MM-DD' no front. Mantém o texto como veio do banco.
pg.types.setTypeParser(PG_OID.date, (val: string) => val);
// jsonb (3802): pg já parseia para objeto — sem override necessário.

type PoolClient = pg.PoolClient;

/**
 * Config do pool a partir da URL. O Supabase assina o certificado com CA própria: com `sslmode` na URL
 * o pg exige verificação completa e falha, e o valor da URL sobrescreve `ssl`. Por isso remove o parâmetro.
 */
export function pgConfigFromUrl(url: string): pg.PoolConfig {
  const u = new URL(url);
  const local = ['localhost', '127.0.0.1', '::1'].includes(u.hostname);
  for (const p of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'supa', 'pgbouncer']) u.searchParams.delete(p);
  return { connectionString: u.toString(), ssl: local ? false : { rejectUnauthorized: false } };
}

/**
 * Implementação de Database para produção usando pg.Pool.
 * Pool lazy (nenhuma conexão criada no import).
 */
export class PgDatabase implements Database {
  private readonly pool: pg.Pool;
  private readonly txStorage = new AsyncLocalStorage<PoolClient>();

  /** schema: schema do app neste ambiente (ADR 0007); as consultas escritas com `planlifedrb.` são reescritas para ele. */
  constructor(config: pg.PoolConfig, private readonly schema: string = DEFAULT_SCHEMA) {
    this.pool = new pg.Pool({
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
      ...config,
    });
  }

  private currentClient(): PoolClient | undefined {
    return this.txStorage.getStore();
  }

  /**
   * Executa fn usando a conexão da transação ambiente (se houver) ou uma nova conexão.
   * Conexões sem transação são liberadas imediatamente após o uso.
   */
  private async withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const existing = this.currentClient();
    if (existing) return fn(existing);
    const client = await this.pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  async get<T>(sql: string, params?: Params): Promise<T | undefined> {
    return this.withClient(async (client) => {
      const result = await client.query(sqlForSchema(sql, this.schema), normalizeParams(params));
      return result.rows[0] as T | undefined;
    });
  }

  async all<T>(sql: string, params?: Params): Promise<T[]> {
    return this.withClient(async (client) => {
      const result = await client.query(sqlForSchema(sql, this.schema), normalizeParams(params));
      return result.rows as T[];
    });
  }

  async run(sql: string, params?: Params): Promise<{ changes: number }> {
    return this.withClient(async (client) => {
      const result = await client.query(sqlForSchema(sql, this.schema), normalizeParams(params));
      return { changes: result.rowCount ?? 0 };
    });
  }

  async transaction<T>(fn: (db: Database) => Promise<T>): Promise<T> {
    if (this.currentClient()) return fn(this); // aninhado: reutiliza conexão
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await this.txStorage.run(client, () => fn(this));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async asUser<T>(claims: JwtClaims, fn: (db: Database) => Promise<T>): Promise<T> {
    const setupRole = async (client: PoolClient) => {
      await client.query('SET LOCAL ROLE authenticated');
      await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify(claims),
      ]);
    };

    const existing = this.currentClient();
    if (existing) {
      await setupRole(existing);
      return fn(this);
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await setupRole(client);
      const result = await this.txStorage.run(client, () => fn(this));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async asService<T>(fn: (db: Database) => Promise<T>): Promise<T> {
    if (this.currentClient()) return fn(this); // aninhado: reutiliza conexão
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await this.txStorage.run(client, () => fn(this));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  /**
   * Executa SQL em uma conexão separada (sem participar da transação ambiente).
   * Uso interno: operações que precisam bypassar o RLS dentro de uma transação de usuário
   * (ex.: idempotency_keys que são escritas como service_role).
   */
  async runServiceSql(sql: string, params?: Params): Promise<{ changes: number }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(sqlForSchema(sql, this.schema), normalizeParams(params));
      await client.query('COMMIT');
      return { changes: result.rowCount ?? 0 };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * Traduz erros do driver pg para códigos HTTP.
 * Usar no setErrorHandler do Fastify ao portar para Postgres.
 * Nunca vaza a mensagem original do PG.
 */
export function pgErrorToHttp(
  err: unknown,
): { statusCode: number; message: string } | null {
  if (typeof err !== 'object' || err === null) return null;
  const e = err as { code?: string };
  switch (e.code) {
    case '22P02': // invalid_text_representation (uuid inválido etc.)
      return { statusCode: 400, message: 'Invalid identifier format' };
    case '23505': // unique_violation
      return { statusCode: 409, message: 'Conflict: resource already exists' };
    case '23503': // foreign_key_violation
      return { statusCode: 400, message: 'Referenced resource not found' };
    case '23514': // check_violation
      return { statusCode: 400, message: 'Validation failed' };
    case '42501': // insufficient_privilege (RLS → 404 para esconder existência)
      return { statusCode: 404, message: 'Not found' };
    default:
      return null;
  }
}
