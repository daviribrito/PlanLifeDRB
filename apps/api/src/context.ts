import type { AppConfig } from './config.js';
import type { Database as LegacyDatabase } from './db/database.js';
import type { Database } from './db/types.js';

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export type FetchFn = typeof fetch;

/** Dependências compartilhadas, injetadas em todos os serviços (facilita testes). */
export interface AppContext {
  /** Banco SQLite síncrono — usado pelos módulos ainda não migrados para Postgres. */
  db: LegacyDatabase;
  /** Banco assíncrono (Postgres/PGlite) — usado pelo auth e por módulos Supabase. */
  adb: Database;
  config: AppConfig;
  clock: Clock;
  fetch: FetchFn;
}

export const nowIso = (ctx: Pick<AppContext, 'clock'>) => ctx.clock.now().toISOString();
