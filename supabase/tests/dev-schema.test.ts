/**
 * Schema de homologação planlifedrb_dev no mesmo projeto Supabase (ADR 0007).
 * Aplica as migrations reais + as geradas em migrations-dev/ e prova o isolamento entre os ambientes.
 */
import type { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEV_DIR, renderDevMigrations, staleDevMigrations } from '../scripts/render-dev.js';
import { asRole, claimsFor, createDb, insertAuthUser, planlifeMeta } from './helpers.js';

const devMeta = (nome = 'Davi') => ({ ...planlifeMeta(nome), origin_app: 'planlifedrb_dev' });

async function createDbWithDev(): Promise<PGlite> {
  const db = await createDb();
  for (const file of renderDevMigrations().keys()) await db.exec(readFileSync(join(DEV_DIR, file), 'utf8'));
  return db;
}

describe('migrations-dev (ADR 0007)', () => {
  it('está em dia com supabase/migrations (rode npm run render:dev -w supabase)', () => {
    expect(staleDevMigrations()).toEqual([]);
  });

  it('não gera a migration do ecossistema, que é compartilhada', () => {
    expect([...renderDevMigrations().keys()]).not.toContain('20261128000001_ecossistema.sql');
  });
});

describe('isolamento planlifedrb × planlifedrb_dev', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createDbWithDev();
  });

  it('cadastro pelo ambiente de dev cria perfil só em planlifedrb_dev e libera só planlifedrb_dev', async () => {
    const u = await insertAuthUser(db, { meta: devMeta() });
    expect(u.raw_app_meta_data.allowed_apps).toEqual(['planlifedrb_dev']);
    const dev = await db.query('select 1 from planlifedrb_dev.perfis where user_id = $1', [u.id]);
    const prod = await db.query('select 1 from planlifedrb.perfis where user_id = $1', [u.id]);
    expect(dev.rows).toHaveLength(1);
    expect(prod.rows).toHaveLength(0);
  });

  it('usuário de produção vincula a mesma conta ao dev pela RPC do schema de dev', async () => {
    const u = await insertAuthUser(db, { meta: planlifeMeta('Prod') });
    const r = await asRole(db, await claimsFor(db, u.id), (tx) =>
      tx.query<{ r: { status: string; app: string } }>(`select planlifedrb_dev.vincular_usuario_existente('Prod', '2026-11-28') as r`),
    );
    expect(r.rows[0]!.r).toEqual({ status: 'LINKED', app: 'planlifedrb_dev' });
    const claims = await claimsFor(db, u.id);
    expect(claims.app_metadata?.allowed_apps).toEqual(['planlifedrb', 'planlifedrb_dev']);
  });

  it('RLS: quem só tem acesso ao dev não lê nem grava na produção, e vice-versa', async () => {
    const devUser = await insertAuthUser(db, { meta: devMeta('Dev') });
    const prodUser = await insertAuthUser(db, { meta: planlifeMeta('Prod2') });
    const insertHabit = (schema: string, userId: string) =>
      `insert into ${schema}.habits (user_id, name, frequency_type, start_date) values ('${userId}', 'H', 'daily', '2026-12-01')`;

    await asRole(db, await claimsFor(db, devUser.id), (tx) => tx.query(insertHabit('planlifedrb_dev', devUser.id)));
    await asRole(db, await claimsFor(db, prodUser.id), (tx) => tx.query(insertHabit('planlifedrb', prodUser.id)));

    await expect(asRole(db, await claimsFor(db, devUser.id), (tx) => tx.query(insertHabit('planlifedrb', devUser.id)))).rejects.toThrow();
    await expect(asRole(db, await claimsFor(db, prodUser.id), (tx) => tx.query(insertHabit('planlifedrb_dev', prodUser.id)))).rejects.toThrow();

    const devReadsProd = await asRole(db, await claimsFor(db, devUser.id), (tx) => tx.query('select * from planlifedrb.perfis'));
    const prodReadsDev = await asRole(db, await claimsFor(db, prodUser.id), (tx) => tx.query('select * from planlifedrb_dev.perfis'));
    expect(devReadsProd.rows).toHaveLength(0);
    expect(prodReadsDev.rows).toHaveLength(0);
  });
});
