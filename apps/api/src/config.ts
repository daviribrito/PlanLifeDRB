import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomToken } from './lib/crypto.js';

/** Raiz do repositório (apps/api/src → ../../..) */
export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Carrega o .env da raiz, se existir (variáveis já definidas no ambiente têm prioridade). */
export function loadEnvFile(): void {
  const file = resolve(PROJECT_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

export type RegistrationMode = 'first-user' | 'open' | 'closed';

export interface AppConfig {
  port: number;
  host: string;
  dbPath: string;
  appSecret: string;
  corsOrigin: string | boolean;
  registration: RegistrationMode;
  sessionTtlDays: number;
  vaultSessionMinutes: number;
  vaultMaxAttempts: number;
  vaultLockMinutes: number;
  notificationIntervalSeconds: number;
  /** false nos testes: o agendador de notificações não roda sozinho */
  startScheduler: boolean;
  logLevel: string;
  /** Estado das feature flags (`chave=on|off,...`), não sensível — ADR 0005 §5. */
  featureFlags: string | undefined;
}

/** Lê o segredo da aplicação do ambiente ou cria um persistente ao lado do banco. */
function resolveAppSecret(dbPath: string): string {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const file = resolve(dirname(dbPath), 'app-secret.key');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(dirname(file), { recursive: true });
  const secret = randomToken(48);
  writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const env = process.env;
  const dbPath = overrides.dbPath ?? env.DB_PATH ?? resolve(PROJECT_ROOT, 'data', 'planlife.db');
  return {
    port: Number(env.PORT ?? 3333),
    host: env.HOST ?? '127.0.0.1',
    dbPath,
    appSecret: overrides.appSecret ?? (dbPath === ':memory:' ? randomToken(48) : resolveAppSecret(dbPath)),
    corsOrigin: env.CORS_ORIGIN ?? 'http://localhost:5173',
    registration: (env.REGISTRATION as RegistrationMode) ?? 'first-user',
    sessionTtlDays: Number(env.SESSION_TTL_DAYS ?? 30),
    vaultSessionMinutes: Number(env.VAULT_SESSION_MINUTES ?? 10),
    vaultMaxAttempts: Number(env.VAULT_MAX_ATTEMPTS ?? 5),
    vaultLockMinutes: Number(env.VAULT_LOCK_MINUTES ?? 15),
    notificationIntervalSeconds: Number(env.NOTIFICATION_INTERVAL_SECONDS ?? 60),
    startScheduler: env.START_SCHEDULER !== 'false',
    logLevel: env.LOG_LEVEL ?? 'info',
    featureFlags: env.FEATURE_FLAGS,
    ...overrides,
  };
}
