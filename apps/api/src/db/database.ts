import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { migrations } from './migrations.js';

type Params = Record<string, unknown> | unknown[];

function normalize(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && !(value instanceof Uint8Array)) return JSON.stringify(value);
  return value as SQLInputValue;
}

function bind(params?: Params): SQLInputValue[] | [Record<string, SQLInputValue>] {
  if (!params) return [];
  if (Array.isArray(params)) return params.map(normalize);
  const out: Record<string, SQLInputValue> = {};
  for (const [k, v] of Object.entries(params)) out[k] = normalize(v);
  return [out];
}

/** Wrapper fino sobre node:sqlite (síncrono, sem dependência nativa). */
export class Database {
  readonly raw: DatabaseSync;
  private txDepth = 0;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA foreign_keys = ON;');
    if (path !== ':memory:') this.raw.exec('PRAGMA journal_mode = WAL;');
    this.migrate();
  }

  private migrate(): void {
    const row = this.raw.prepare('PRAGMA user_version').get() as { user_version: number };
    for (let v = row.user_version; v < migrations.length; v++) {
      this.transaction(() => {
        this.raw.exec(migrations[v]!);
        this.raw.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  get<T>(sql: string, params?: Params): T | undefined {
    return this.raw.prepare(sql).get(...(bind(params) as SQLInputValue[])) as T | undefined;
  }

  all<T>(sql: string, params?: Params): T[] {
    return this.raw.prepare(sql).all(...(bind(params) as SQLInputValue[])) as T[];
  }

  run(sql: string, params?: Params): { changes: number } {
    const r = this.raw.prepare(sql).run(...(bind(params) as SQLInputValue[]));
    return { changes: Number(r.changes) };
  }

  /** Transação aninhável (usa SAVEPOINT internamente). */
  transaction<T>(fn: () => T): T {
    const sp = `sp_${this.txDepth}`;
    this.raw.exec(this.txDepth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
    this.txDepth++;
    try {
      const result = fn();
      this.txDepth--;
      this.raw.exec(this.txDepth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
      return result;
    } catch (err) {
      this.txDepth--;
      this.raw.exec(this.txDepth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw err;
    }
  }

  close(): void {
    this.raw.close();
  }
}

export const parseJson = <T>(value: unknown, fallback: T): T => {
  if (typeof value !== 'string' || value === '') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};
