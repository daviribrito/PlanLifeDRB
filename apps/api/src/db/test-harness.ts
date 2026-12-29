/**
 * Harness de teste para a camada de banco de dados assíncrona (PL-006).
 * Cria uma instância PGlite com as migrations reais aplicadas em ordem.
 * Nunca importar em código de produção.
 */
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SignJWT, type KeyLike, generateKeyPair, exportJWK } from 'jose';
import { PGliteDatabase } from './pglite.js';
import { DEFAULT_SCHEMA, migrationForSchema } from './schema.js';
import type { Database, JwtClaims } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// apps/api/src/db/ → raiz do repositório
const PROJECT_ROOT = join(__dirname, '../../../../');
const MIGRATIONS_DIR = join(PROJECT_ROOT, 'supabase/migrations');
const EMULATION_SQL = join(PROJECT_ROOT, 'supabase/tests/supabase-emulation.sql');

/**
 * Cria uma instância PGlite com:
 * - supabase-emulation.sql aplicado (roles, auth.*, auth.uid(), auth.jwt())
 * - Todas as migrations em supabase/migrations/*.sql aplicadas em ordem lexicográfica
 *
 * Uma instância por arquivo de teste; limpeza entre testes via truncateBusinessTables().
 *
 * Com `schema` (ex.: planlifedrb_dev), aplica também as migrations geradas para esse schema, como no
 * Supabase real (ADR 0007): os dois schemas coexistem e o banco devolvido consulta o do ambiente.
 */
export async function createTestDatabase(opts: { schema?: string } = {}): Promise<PGliteDatabase> {
  const schema = opts.schema ?? DEFAULT_SCHEMA;
  const db = new PGliteDatabase(schema);

  const emulation = await readFile(EMULATION_SQL, 'utf-8');
  await db.exec(emulation);

  const entries = await readdir(MIGRATIONS_DIR);
  const sqlFiles = entries.filter((f) => f.endsWith('.sql')).sort();

  const sqls = await Promise.all(sqlFiles.map((file) => readFile(join(MIGRATIONS_DIR, file), 'utf-8')));
  for (const sql of sqls) await db.exec(sql);
  if (schema !== DEFAULT_SCHEMA) {
    for (const sql of sqls) if (/\bplanlifedrb\b/.test(sql)) await db.exec(migrationForSchema(sql, schema));
  }

  return db;
}

/**
 * Trunca todas as tabelas de negócio do schema planlifedrb para isolamento entre testes.
 * Preserva auth.users e planlifedrb.perfis (que possuem chaves estrangeiras globais).
 * Para limpeza total, crie uma instância nova com createTestDatabase().
 */
export async function truncateBusinessTables(db: Database): Promise<void> {
  // Tabelas de negócio sem a tabela-raiz perfis (seria cascateado por auth.users)
  const tables = [
    'planlifedrb.plans',
    'planlifedrb.habits',
    'planlifedrb.accounts',
    'planlifedrb.goals',
    'planlifedrb.budgets',
    'planlifedrb.notifications',
    'planlifedrb.ai_conversations',
    'planlifedrb.ai_settings',
    'planlifedrb.vault_config',
    'planlifedrb.vault_entries',
    'planlifedrb.vault_recovery_codes',
    'planlifedrb.transactions',
    'planlifedrb.goal_contributions',
    'planlifedrb.events',
    'planlifedrb.habit_checkins',
    'planlifedrb.event_exceptions',
    'planlifedrb.event_completions',
    'planlifedrb.ai_messages',
    'planlifedrb.api_keys',
    'planlifedrb.oauth_codes',
    'planlifedrb.oauth_refresh_tokens',
    'planlifedrb.oauth_clients',
    'planlifedrb.ai_connections',
    'planlifedrb.notebook_notes',
  ].join(', ');

  await db.run(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
}

export interface TestUser {
  userId: string;
  claims: JwtClaims;
}

/**
 * Insere um usuário em auth.users com os metadados necessários para o ecossistema
 * (origin_app, termos_aceitos, versao_termos) e retorna userId + claims prontos para asUser().
 *
 * As triggers ecossistema_before_insert e ecossistema_after_insert criam automaticamente
 * o perfil em planlifedrb.perfis e adicionam 'planlifedrb' em raw_app_meta_data.allowed_apps.
 */
export async function createTestUser(
  db: Database,
  opts: { email: string; name: string; timezone?: string; userId?: string; app?: string },
): Promise<TestUser> {
  const userId = opts.userId ?? crypto.randomUUID();
  // app de origem = schema do banco de teste (planlifedrb ou planlifedrb_dev)
  const app = opts.app ?? (db instanceof PGliteDatabase ? db.schema : DEFAULT_SCHEMA);

  // Insere diretamente como superuser (asService usa a conexão sem troca de role em PGlite)
  await db.asService(async (sdb) => {
    await sdb.run(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES ($1, $2, $3)`,
      [
        userId,
        opts.email,
        JSON.stringify({
          origin_app: app,
          nome: opts.name,
          termos_aceitos: true,
          versao_termos: '2026-11-28',
        }),
      ],
    );

    // Atualiza fuso_horario no perfil se fornecido
    if (opts.timezone) {
      await sdb.run(
        `UPDATE planlifedrb.perfis SET fuso_horario = $1 WHERE user_id = $2`,
        [opts.timezone, userId],
      );
    }
  });

  // Busca os allowed_apps criados pelas triggers para garantir que o perfil foi criado
  const row = await db.get<{ allowed_apps: unknown }>(
    `SELECT raw_app_meta_data->'allowed_apps' AS allowed_apps
       FROM auth.users WHERE id = $1`,
    [userId],
  );
  const allowedApps = Array.isArray(row?.allowed_apps)
    ? (row.allowed_apps as string[])
    : [app];

  const claims: JwtClaims = {
    sub: userId,
    email: opts.email,
    app_metadata: { allowed_apps: allowedApps },
  };

  return { userId, claims };
}

export interface TestKeyPair {
  privateKey: KeyLike;
  publicKey: KeyLike;
  jwks: { keys: object[] };
}

/** Gera um par de chaves ES256 para assinar JWTs nos testes (zero rede). */
export async function generateTestKeyPair(): Promise<TestKeyPair> {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const pubJwk = await exportJWK(publicKey);
  return {
    privateKey,
    publicKey,
    jwks: { keys: [{ ...pubJwk, kid: 'test-key-1', use: 'sig', alg: 'ES256' }] },
  };
}

/**
 * Assina um JWT ES256 localmente com a chave privada gerada por generateTestKeyPair().
 * O verificador de auth deve ser configurado com o JWKS correspondente nos testes.
 */
export async function signTestJwt(claims: JwtClaims, privateKey: KeyLike): Promise<string> {
  return new SignJWT(claims as Record<string, unknown>)
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);
}
