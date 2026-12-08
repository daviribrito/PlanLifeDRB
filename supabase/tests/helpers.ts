import { PGlite, type Transaction } from '@electric-sql/pglite';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');

export const TERMOS = '2026-11-28';

/** Postgres limpo + emulação do Supabase + TODAS as migrações reais, na ordem. */
export async function createDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(here, 'supabase-emulation.sql'), 'utf8'));
  for (const f of readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  }
  return db;
}

/**
 * Postgres limpo + emulação do Supabase + migrações ATÉ (exclusive) o prefixo informado.
 * Exemplo: createDbUpTo('20261201000003') aplica 20261201000002 mas NÃO 20261201000003.
 */
export async function createDbUpTo(until: string): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(here, 'supabase-emulation.sql'), 'utf8'));
  for (const f of readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
    if (f >= until) break;
    await db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  }
  return db;
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const email = (tag = 'u') => `${tag}.${randomUUID().slice(0, 8)}@teste.dev`;

export interface Claims {
  sub?: string;
  role: 'authenticated' | 'anon';
  email?: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

/** Monta as claims do JWT a partir da linha atual de auth.users (como o GoTrue faria). */
export async function claimsFor(db: PGlite, userId: string): Promise<Claims> {
  const r = await db.query<{ id: string; email: string; raw_app_meta_data: Record<string, unknown>; raw_user_meta_data: Record<string, unknown> }>(
    'select id, email, raw_app_meta_data, raw_user_meta_data from auth.users where id = $1',
    [userId],
  );
  const u = r.rows[0]!;
  return { sub: u.id, role: 'authenticated', email: u.email, app_metadata: u.raw_app_meta_data ?? {}, user_metadata: u.raw_user_meta_data ?? {} };
}

/** Executa como o PostgREST faria: SET LOCAL ROLE + request.jwt.claims, dentro de uma transação. */
export async function asRole<T>(db: PGlite, claims: Claims | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const c = claims ?? { role: 'anon' as const };
    await tx.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [c.role, JSON.stringify(c)]);
    return fn(tx);
  });
}

/** Cria usuário direto em auth.users (como o GoTrue/supabase_auth_admin), disparando as triggers. */
export async function insertAuthUser(
  db: PGlite,
  opts: { email?: string; password?: string; meta?: Record<string, unknown>; appMeta?: Record<string, unknown>; confirmed?: boolean } = {},
): Promise<{ id: string; email: string; raw_app_meta_data: { allowed_apps?: string[]; [k: string]: unknown } }> {
  const r = await db.query<{ id: string; email: string; raw_app_meta_data: { allowed_apps?: string[] } }>(
    `insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
     values ($1, $2, $3, $4, $5) returning id, email, raw_app_meta_data`,
    [
      opts.email ?? email(),
      sha(opts.password ?? 'senha-forte-123'),
      opts.confirmed === false ? null : new Date().toISOString(),
      JSON.stringify(opts.appMeta ?? { provider: 'email', providers: ['email'] }),
      JSON.stringify(opts.meta ?? {}),
    ],
  );
  return r.rows[0]!;
}

export const planlifeMeta = (nome = 'Davi') => ({ origin_app: 'planlifedrb', nome, versao_termos: TERMOS, termos_aceitos: true });

/** Registra um 2º sistema fictício ("estoque") seguindo o contrato de perfis, para testar escala. */
export async function registerEstoqueApp(db: PGlite) {
  await db.exec(`
    create schema if not exists estoque;
    create table if not exists estoque.perfis (
      user_id uuid primary key references auth.users (id) on delete cascade,
      nome text not null,
      termos_aceitos_em timestamptz not null default now(),
      versao_termos text not null,
      ativo boolean not null default true,
      criado_em timestamptz default now()
    );
    insert into ecossistema.apps (slug, nome, versao_termos_atual) values ('estoque', 'Estoque', 'v1')
    on conflict do nothing;
  `);
}

export const estoqueMeta = (nome = 'Davi') => ({ origin_app: 'estoque', nome, versao_termos: 'v1', termos_aceitos: true });

/** Mensagem do erro lançado por uma promise (ou null se não lançou). */
export async function errorOf(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
