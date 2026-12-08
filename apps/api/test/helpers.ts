import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { buildApp, type BuildOptions, type BuiltApp } from '../src/app.js';
import type { Clock, FetchFn } from '../src/context.js';

/** Relógio controlável para testes. */
export class FakeClock implements Clock {
  constructor(private current: Date) {}
  now(): Date {
    return new Date(this.current);
  }
  set(iso: string | Date): void {
    this.current = new Date(iso);
  }
  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export interface TestApp extends BuiltApp {
  clock: FakeClock;
  token: string;
  userId: string;
  /** request autenticado */
  req: (opts: InjectOptions & { token?: string | null }) => Promise<LightMyRequestResponse>;
  close: () => Promise<void>;
}

/**
 * Sobe a aplicação com SQLite em memória, relógio falso (padrão: 2026-12-01 12:00 BRT,
 * uma terça-feira) e já registra um usuário autenticado.
 */
export async function createTestApp(
  opts: {
    now?: string;
    fetch?: FetchFn;
    config?: BuildOptions['config'];
    register?: boolean;
    /** Liga o logger (nível info) gravando nesse destino — para testes de "nenhum segredo no log". */
    logStream?: BuildOptions['logStream'];
    loginPasswordVerifier?: BuildOptions['loginPasswordVerifier'];
  } = {},
): Promise<TestApp> {
  const clock = new FakeClock(new Date(opts.now ?? '2026-12-01T15:00:00.000Z'));
  const built = await buildApp({
    config: { dbPath: ':memory:', startScheduler: false, logLevel: opts.logStream ? 'info' : 'silent', ...opts.config },
    clock,
    fetch: opts.fetch,
    logger: !!opts.logStream,
    logStream: opts.logStream,
    loginPasswordVerifier: opts.loginPasswordVerifier,
  });
  let token = '';
  let userId = '';
  if (opts.register !== false) {
    const res = await built.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'davi@example.com', name: 'Davi', password: 'senha-forte-123' },
    });
    const body = res.json();
    token = body.token;
    userId = body.user.id;
  }
  const req: TestApp['req'] = (o) => {
    const { token: t, ...rest } = o;
    const auth = t === null ? undefined : (t ?? token);
    return built.app.inject({
      ...rest,
      headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(rest.headers ?? {}) },
    });
  };
  return { ...built, clock, token, userId, req, close: () => built.app.close() };
}
