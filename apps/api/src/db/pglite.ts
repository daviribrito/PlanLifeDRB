import { AsyncLocalStorage } from 'node:async_hooks';
import { PGlite } from '@electric-sql/pglite';
import type { Database, JwtClaims, Params } from './types.js';
import { normalizeParams, PG_OID } from './types.js';
import { DEFAULT_SCHEMA, sqlForSchema } from './schema.js';

/** Campo retornado pelo PGlite em cada coluna do resultado. */
interface PGliteField {
  name: string;
  dataTypeID: number;
}

/** Resultado bruto de uma query PGlite. */
interface PGliteResult<T = Record<string, unknown>> {
  rows: T[];
  fields: PGliteField[];
  affectedRows?: number;
}

/**
 * Interface mínima do objeto de transação PGlite (tx passado na callback de transaction()).
 * Inclui exec() para suportar múltiplos statements nos helpers de setup.
 */
interface PGliteTx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PGliteResult<T>>;
  exec(sql: string): Promise<PGliteResult[]>;
}

/**
 * Aplica os mesmos parsers de tipo da PgDatabase ao resultado de uma query PGlite,
 * usando os OIDs dos campos para identificar as conversões necessárias.
 */
function applyParsers<T>(rows: Record<string, unknown>[], fields: PGliteField[]): T[] {
  if (rows.length === 0) return [] as T[];
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const field of fields) {
      const val = row[field.name];
      if (val === null || val === undefined) {
        out[field.name] = val;
        continue;
      }
      switch (field.dataTypeID) {
        case PG_OID.time:
          out[field.name] = typeof val === 'string' ? val.slice(0, 5) : val;
          break;
        case PG_OID.timestamptz:
          out[field.name] =
            val instanceof Date
              ? val.toISOString()
              : typeof val === 'string'
                ? new Date(val).toISOString()
                : val;
          break;
        case PG_OID.int8:
          // PGlite pode retornar bigint ou string para int8
          out[field.name] = Number(val);
          break;
        case PG_OID.numeric:
          out[field.name] = typeof val === 'string' ? parseFloat(val) : val;
          break;
        case PG_OID.date:
          // PGlite pode retornar Date ou string para date
          out[field.name] =
            val instanceof Date
              ? val.toISOString().slice(0, 10)
              : typeof val === 'string'
                ? val.slice(0, 10)
                : val;
          break;
        case PG_OID.jsonb:
        default:
          // jsonb → PGlite já retorna objeto desserializado
          out[field.name] = val;
      }
    }
    return out as T;
  });
}

/**
 * Implementação de Database para testes usando PGlite (Postgres em WASM, in-memory).
 * Comportamento de tipo idêntico à PgDatabase via applyParsers().
 */
export class PGliteDatabase implements Database {
  readonly raw: PGlite;
  private readonly txStorage = new AsyncLocalStorage<PGliteTx>();

  /** schema: schema do app neste ambiente (ADR 0007); as consultas escritas com `planlifedrb.` são reescritas para ele. */
  constructor(readonly schema: string = DEFAULT_SCHEMA) {
    this.raw = new PGlite();
  }

  private currentTx(): PGliteTx | undefined {
    return this.txStorage.getStore();
  }

  private async execQuery<T>(rawSql: string, params: unknown[]): Promise<PGliteResult<T>> {
    const sql = sqlForSchema(rawSql, this.schema);
    const tx = this.currentTx();
    if (tx) return tx.query<T>(sql, params);
    return this.raw.query<T>(sql, params) as Promise<PGliteResult<T>>;
  }

  /**
   * Executa múltiplos statements SQL (separados por ;) sem parâmetros.
   * Sem reescrita de schema: usado para aplicar migrations, que já vêm geradas para o schema certo.
   */
  async exec(sql: string): Promise<void> {
    const tx = this.currentTx();
    if (tx) {
      await tx.exec(sql);
    } else {
      await this.raw.exec(sql);
    }
  }

  async get<T>(sql: string, params?: Params): Promise<T | undefined> {
    const result = await this.execQuery<Record<string, unknown>>(sql, normalizeParams(params));
    const rows = applyParsers<T>(result.rows, result.fields);
    return rows[0];
  }

  async all<T>(sql: string, params?: Params): Promise<T[]> {
    const result = await this.execQuery<Record<string, unknown>>(sql, normalizeParams(params));
    return applyParsers<T>(result.rows, result.fields);
  }

  async run(sql: string, params?: Params): Promise<{ changes: number }> {
    const result = await this.execQuery(sql, normalizeParams(params));
    return { changes: result.affectedRows ?? 0 };
  }

  async transaction<T>(fn: (db: Database) => Promise<T>): Promise<T> {
    if (this.currentTx()) return fn(this); // aninhado: reutiliza transação
    return this.raw.transaction<T>(async (tx) => {
      return this.txStorage.run(tx as unknown as PGliteTx, () => fn(this));
    });
  }

  async asUser<T>(claims: JwtClaims, fn: (db: Database) => Promise<T>): Promise<T> {
    const setupRole = async (tx: PGliteTx) => {
      await tx.query(`SET LOCAL ROLE authenticated`);
      await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify(claims),
      ]);
    };

    const existing = this.currentTx();
    if (existing) {
      await setupRole(existing);
      return fn(this);
    }

    return this.raw.transaction<T>(async (tx) => {
      await setupRole(tx as unknown as PGliteTx);
      return this.txStorage.run(tx as unknown as PGliteTx, () => fn(this));
    });
  }

  async asService<T>(fn: (db: Database) => Promise<T>): Promise<T> {
    if (this.currentTx()) return fn(this); // aninhado: reutiliza transação
    return this.raw.transaction<T>(async (tx) => {
      return this.txStorage.run(tx as unknown as PGliteTx, () => fn(this));
    });
  }

  async close(): Promise<void> {
    await this.raw.close();
  }
}
