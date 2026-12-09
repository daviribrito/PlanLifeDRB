import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import type { PGliteDatabase } from '../src/db/pglite.js';
import { migrationForSchema, resolveSchema, sqlForSchema } from '../src/db/schema.js';
import { createTestUser } from '../src/db/test-harness.js';
import { createTestApp, signTestToken, type TestApp } from './helpers.js';

describe('schema por ambiente (ADR 0007) — funções puras', () => {
  it('resolveSchema: padrão planlifedrb, aceita planlifedrb_<sufixo>, recusa o resto', () => {
    expect(resolveSchema(undefined)).toBe('planlifedrb');
    expect(resolveSchema('')).toBe('planlifedrb');
    expect(resolveSchema(' planlifedrb_dev ')).toBe('planlifedrb_dev');
    for (const bad of ['public', 'ecossistema', 'planlifedrb_', 'planlifedrb-dev', 'planlifedrb_dev;drop', 'PLANLIFEDRB']) {
      expect(() => resolveSchema(bad), bad).toThrow(/DB_SCHEMA inválido/);
    }
  });

  it('loadConfig lê DB_SCHEMA', () => {
    const prev = process.env.DB_SCHEMA;
    try {
      process.env.DB_SCHEMA = 'planlifedrb_dev';
      expect(loadConfig({ dbPath: ':memory:' }).dbSchema).toBe('planlifedrb_dev');
      delete process.env.DB_SCHEMA;
      expect(loadConfig({ dbPath: ':memory:' }).dbSchema).toBe('planlifedrb');
    } finally {
      if (prev === undefined) delete process.env.DB_SCHEMA;
      else process.env.DB_SCHEMA = prev;
    }
  });

  it('sqlForSchema troca só referências qualificadas planlifedrb.<objeto>', () => {
    const sql = `SELECT 'planlifedrb' AS slug FROM planlifedrb.habits h JOIN planlifedrb.perfis p ON true`;
    expect(sqlForSchema(sql, 'planlifedrb')).toBe(sql);
    expect(sqlForSchema(sql, 'planlifedrb_dev')).toBe(`SELECT 'planlifedrb' AS slug FROM planlifedrb_dev.habits h JOIN planlifedrb_dev.perfis p ON true`);
  });

  it('migrationForSchema troca nome do schema e slug, sem tocar no que já é planlifedrb_dev', () => {
    const sql = `create schema planlifedrb; select ecossistema.vincular_app('planlifedrb'); -- planlifedrb_dev fica`;
    expect(migrationForSchema(sql, 'planlifedrb_dev')).toBe(
      `create schema planlifedrb_dev; select ecossistema.vincular_app('planlifedrb_dev'); -- planlifedrb_dev fica`,
    );
  });
});

describe('schema por ambiente (ADR 0007) — API apontando para planlifedrb_dev', () => {
  let t: TestApp;
  afterEach(async () => t?.close());

  it('grava e lê no schema de dev, sem tocar no de produção', async () => {
    t = await createTestApp({ schema: 'planlifedrb_dev' });
    const r = await t.req({ method: 'POST', url: '/api/habits', payload: { name: 'Ler', frequencyType: 'daily', startDate: '2026-12-01' } });
    expect(r.statusCode, r.body).toBe(201);

    const raw = (t.ctx.adb as PGliteDatabase).raw;
    const dev = await raw.query<{ n: number }>(`SELECT count(*)::int AS n FROM planlifedrb_dev.habits`);
    const prod = await raw.query<{ n: number }>(`SELECT count(*)::int AS n FROM planlifedrb.habits`);
    expect(dev.rows[0]!.n).toBe(1);
    expect(prod.rows[0]!.n).toBe(0);

    const list = await t.req({ method: 'GET', url: '/api/habits' });
    expect(list.statusCode, list.body).toBe(200);
    expect(JSON.stringify(list.json())).toContain('Ler');
  });

  it('usuário só vinculado à produção recebe 403 APP_NOT_LINKED no ambiente de dev', async () => {
    t = await createTestApp({ schema: 'planlifedrb_dev', register: false });
    const prodUser = await createTestUser(t.ctx.adb, { email: 'prod@example.com', name: 'Prod', app: 'planlifedrb' });
    const r = await t.req({ method: 'GET', url: '/api/habits', token: await signTestToken(prodUser.claims) });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('APP_NOT_LINKED');
  });

  it('o schema de dev tem as mesmas tabelas da produção, todas com RLS', async () => {
    t = await createTestApp({ schema: 'planlifedrb_dev', register: false });
    const raw = (t.ctx.adb as PGliteDatabase).raw;
    const tables = async (schema: string) =>
      (await raw.query<{ tablename: string; rowsecurity: boolean }>(
        `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = $1 ORDER BY tablename`,
        [schema],
      )).rows;
    const prod = await tables('planlifedrb');
    const dev = await tables('planlifedrb_dev');
    expect(dev.map((x) => x.tablename)).toEqual(prod.map((x) => x.tablename));
    expect(dev.length).toBeGreaterThan(15);
    expect(dev.every((x) => x.rowsecurity)).toBe(true);
    const apps = await raw.query<{ slug: string }>(`SELECT slug FROM ecossistema.apps ORDER BY slug`);
    expect(apps.rows.map((x) => x.slug)).toEqual(['planlifedrb', 'planlifedrb_dev']);
  });
});
