import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { createSecretKey } from 'node:crypto';
import { SignJWT } from 'jose';
import { buildApp, type BuildOptions, type BuiltApp } from '../src/app.js';
import type { Clock, FetchFn } from '../src/context.js';
import { createTestDatabase, createTestUser, type TestUser } from '../src/db/test-harness.js';
import type { JwtClaims } from '../src/db/types.js';

/** Segredo HS256 único para testes — nunca usado fora de test/. */
export const TEST_JWT_SECRET = 'planlife-test-secret-only-for-tests-32bytes!!';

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

/** Assina um JWT HS256 para testes (nunca usar fora de test/). */
export async function signTestToken(claims: JwtClaims, expiresIn = '1h'): Promise<string> {
  const key = createSecretKey(Buffer.from(TEST_JWT_SECRET, 'utf-8'));
  return new SignJWT({ ...claims, role: 'authenticated', aud: 'authenticated' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

/**
 * Implementação fake do LoginPasswordVerifier para testes.
 * Aceita `validPasswords` (padrão: ['senha-forte-123']) e rejeita o resto.
 */
export class TestLoginPasswordVerifier {
  constructor(private readonly validPasswords: string[] = ['senha-forte-123']) {}
  async verify(_userId: string, _email: string, password: string): Promise<boolean> {
    await new Promise<void>((resolve) => setImmediate(resolve));
    return this.validPasswords.includes(password);
  }
}

export interface TestApp extends BuiltApp {
  clock: FakeClock;
  token: string;
  userId: string;
  /** request autenticado */
  req: (opts: InjectOptions & { token?: string | null }) => Promise<LightMyRequestResponse>;
  close: () => Promise<void>;
  /** Cria um usuário adicional no PGlite e no SQLite e retorna JWT e TestUser. */
  createOtherUser(opts: { email: string; name: string; userId?: string }): Promise<TestUser & { token: string }>;
  /** Assina um novo JWT HS256 para os claims fornecidos. */
  signSession(claims: JwtClaims, expiresIn?: string): Promise<string>;
}

/**
 * Sobe a aplicação com SQLite em memória, PGlite em memória, JWT HS256 (TEST_JWT_SECRET),
 * relógio falso (padrão: 2026-12-01 12:00 BRT, uma terça-feira) e já cria um usuário autenticado.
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
  const adb = await createTestDatabase();

  const built = await buildApp({
    config: {
      dbPath: ':memory:',
      startScheduler: false,
      logLevel: opts.logStream ? 'info' : 'silent',
      supabaseJwtSecret: TEST_JWT_SECRET,
      ...opts.config,
    },
    clock,
    fetch: opts.fetch,
    logger: !!opts.logStream,
    logStream: opts.logStream,
    loginPasswordVerifier: opts.loginPasswordVerifier ?? new TestLoginPasswordVerifier(),
    adb,
  });

  let token = '';
  let userId = '';

  const insertSqliteUser = (id: string, email: string, name: string) => {
    built.ctx.db.run(
      `INSERT INTO users (id, email, name, password_hash, timezone, created_at) VALUES (?,?,?,?,?,?)`,
      [id, email, name, 'unused-test-hash', 'America/Sao_Paulo', new Date().toISOString()],
    );
  };

  if (opts.register !== false) {
    const user = await createTestUser(adb, { email: 'davi@example.com', name: 'Davi' });
    userId = user.userId;
    insertSqliteUser(userId, 'davi@example.com', 'Davi');
    token = await signTestToken(user.claims);
  }

  const req: TestApp['req'] = (o) => {
    const { token: t, ...rest } = o;
    const auth = t === null ? undefined : (t ?? token);
    return built.app.inject({
      ...rest,
      headers: { ...(auth ? { authorization: `Bearer ${auth}` } : {}), ...(rest.headers ?? {}) },
    });
  };

  const createOtherUser = async (otherOpts: { email: string; name: string; userId?: string }) => {
    const user = await createTestUser(adb, otherOpts);
    insertSqliteUser(user.userId, otherOpts.email, otherOpts.name);
    const otherToken = await signTestToken(user.claims);
    return { ...user, token: otherToken };
  };

  const signSession = (claims: JwtClaims, expiresIn?: string) =>
    signTestToken(claims, expiresIn ?? '1h');

  return { ...built, clock, token, userId, req, close: () => built.app.close(), createOtherUser, signSession };
}
