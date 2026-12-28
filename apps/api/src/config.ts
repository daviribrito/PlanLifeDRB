import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSchema } from './db/schema.js';
import { randomToken } from './lib/crypto.js';

/** Raiz do repositório (apps/api/src → ../../..) */
export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Carrega o .env da raiz, se existir (variáveis já definidas no ambiente têm prioridade). */
export function loadEnvFile(): void {
  const file = resolve(PROJECT_ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}

export interface AppConfig {
  port: number;
  host: string;
  dbPath: string;
  /** URL de conexão com o Postgres (Supabase). Obrigatório em produção. */
  databaseUrl: string;
  /** Schema do app no Postgres e slug no ecossistema: planlifedrb (produção) ou planlifedrb_dev (homologação). ADR 0007. */
  dbSchema: string;
  appSecret: string;
  /** CORS: false desabilita (padrão em produção), string define a origin permitida. */
  corsOrigin: string | false;
  supabaseUrl: string;
  supabaseAnonKey: string;
  /** Chave HMAC-SHA256 (HS256 legado). Se vazia, o hook usa JWKS. */
  supabaseJwtSecret: string;
  vaultSessionMinutes: number;
  vaultMaxAttempts: number;
  vaultLockMinutes: number;
  notificationIntervalSeconds: number;
  /** false nos testes: o agendador de notificações não roda sozinho */
  startScheduler: boolean;
  logLevel: string;
  /** Estado das feature flags (`chave=on|off,...`), não sensível — ADR 0005 §5. */
  featureFlags: string | undefined;
  /** Limites por minuto (ADR 0009); 0 desliga. IP: rotas públicas. Usuário: rotas logadas. IA: chat e teste do provedor. */
  rateLimitIpPerMin: number;
  rateLimitUserPerMin: number;
  rateLimitAiPerMin: number;
  /**
   * Endereço público do app (ex.: https://plan-life-drb.vercel.app), usado no OAuth e no MCP (ADR 0010).
   * Vazio ⇒ deduzido de cada requisição (Host e X-Forwarded-Proto que a Vercel preenche).
   */
  publicUrl: string;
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
  // POSTGRES_URL vem da integração Vercel↔Supabase e aponta para o pooler (IPv4); o host direto do Supabase é só IPv6.
  const databaseUrl = overrides.databaseUrl ?? env.POSTGRES_URL ?? env.DATABASE_URL ?? '';
  // Em produção serverless o banco SQLite não persiste: usa :memory: para evitar
  // erros de escrita no sistema de arquivos somente-leitura da Vercel.
  const dbPath = overrides.dbPath ?? env.DB_PATH ?? (databaseUrl ? ':memory:' : resolve(PROJECT_ROOT, 'data', 'planlife.db'));

  const supabaseUrl = overrides.supabaseUrl ?? env.SUPABASE_URL ?? '';
  const supabaseJwtSecret = overrides.supabaseJwtSecret ?? env.SUPABASE_JWT_SECRET ?? '';

  if (env.NODE_ENV === 'production') {
    if (!supabaseUrl) throw new Error('SUPABASE_URL é obrigatória em produção');
    if (!databaseUrl) throw new Error('DATABASE_URL é obrigatória em produção');
    if (!env.APP_SECRET && !overrides.appSecret) throw new Error('APP_SECRET é obrigatória em produção');
  }

  // Em produção o segredo vem de env; em dev/testes, do arquivo ao lado do banco.
  const appSecret = overrides.appSecret ?? (databaseUrl || dbPath === ':memory:' ? (env.APP_SECRET ?? randomToken(48)) : resolveAppSecret(dbPath));

  return {
    port: Number(env.PORT ?? 3333),
    host: env.HOST ?? '127.0.0.1',
    dbPath,
    databaseUrl,
    dbSchema: resolveSchema(overrides.dbSchema ?? env.DB_SCHEMA),
    appSecret,
    corsOrigin: (overrides.corsOrigin !== undefined ? overrides.corsOrigin : env.CORS_ORIGIN) ?? false,
    supabaseUrl,
    supabaseAnonKey: overrides.supabaseAnonKey ?? env.SUPABASE_ANON_KEY ?? '',
    supabaseJwtSecret,
    vaultSessionMinutes: Number(env.VAULT_SESSION_MINUTES ?? 10),
    vaultMaxAttempts: Number(env.VAULT_MAX_ATTEMPTS ?? 5),
    vaultLockMinutes: Number(env.VAULT_LOCK_MINUTES ?? 15),
    notificationIntervalSeconds: Number(env.NOTIFICATION_INTERVAL_SECONDS ?? 60),
    startScheduler: env.START_SCHEDULER !== 'false',
    logLevel: env.LOG_LEVEL ?? 'info',
    featureFlags: env.FEATURE_FLAGS,
    rateLimitIpPerMin: Number(env.RATE_LIMIT_IP_PER_MIN ?? 120),
    rateLimitUserPerMin: Number(env.RATE_LIMIT_USER_PER_MIN ?? 300),
    rateLimitAiPerMin: Number(env.RATE_LIMIT_AI_PER_MIN ?? 10),
    publicUrl: (env.PUBLIC_URL ?? '').replace(/\/+$/, ''),
    ...overrides,
  };
}
