import type { AppConfig } from './config.js';
import type { Database } from './db/types.js';

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

export type FetchFn = typeof fetch;

/** Dependências compartilhadas, injetadas em todos os serviços (facilita testes). */
export interface AppContext {
  /** Banco assíncrono (Postgres/PGlite). */
  adb: Database;
  config: AppConfig;
  clock: Clock;
  fetch: FetchFn;
}

export const nowIso = (ctx: Pick<AppContext, 'clock'>) => ctx.clock.now().toISOString();
