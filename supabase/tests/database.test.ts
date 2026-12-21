import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { nome } from './cases.js';
import { TERMOS, asRole, claimsFor, createDb, errorOf, estoqueMeta, insertAuthUser, planlifeMeta, registerEstoqueApp } from './helpers.js';

let db: PGlite;
beforeAll(async () => {
  db = await createDb();
  await registerEstoqueApp(db);
}, 60_000);

/** Cria usuário ativo no PlanLifeDRB e devolve id + claims do JWT. */
async function activeUser(n = 'Davi') {
  const u = await insertAuthUser(db, { meta: planlifeMeta(n) });
  return { id: u.id, claims: await claimsFor(db, u.id) };
}

const today = new Date().toISOString().slice(0, 10);

describe('Estrutura e permissões', () => {
  it(nome('DB-01'), async () => {
    const schemas = await db.query<{ n: string }>(`select nspname as n from pg_namespace where nspname in ('ecossistema','planlifedrb') order by 1`);
    expect(schemas.rows.map((r) => r.n)).toEqual(['ecossistema', 'planlifedrb']);
    const t = await db.query<{ c: number }>(`select count(*)::int as c from pg_tables where schemaname = 'planlifedrb'`);
    expect(t.rows[0]!.c).toBe(28);
  });

  it(nome('DB-02'), async () => {
    const pub = await db.query(`select tablename from pg_tables where schemaname = 'public'`);
    expect(pub.rows).toHaveLength(0);
  });

  it(nome('DB-03'), async () => {
    // vault_sessions e idempotency_keys são acessíveis apenas pela service_role —
    // REVOKE ALL from anon, authenticated + sem política é a proteção intencional.
    // api_keys e oauth_* (ADR 0010) também: chave e token só existem como hash e só a API mexe.
    const serviceRoleOnly = new Set(['vault_sessions', 'idempotency_keys', 'rate_limits', 'api_keys', 'oauth_clients', 'oauth_codes', 'oauth_refresh_tokens', 'ai_connections']);
    // permissoes (ADR 0008): o usuário só lê as próprias linhas; conceder é só pela service role.
    const readOnly = new Set(['permissoes']);
    const tables = await db.query<{ tablename: string; rowsecurity: boolean }>(`select tablename, rowsecurity from pg_tables where schemaname = 'planlifedrb'`);
    const policies = await db.query<{ tablename: string; roles: string[] | string; qual: string; with_check: string; cmd: string }>(
      `select tablename, roles::text[] as roles, qual, with_check, cmd from pg_policies where schemaname = 'planlifedrb'`,
    );
    for (const t of tables.rows) {
      expect(t.rowsecurity, `${t.tablename} sem RLS`).toBe(true);
      if (serviceRoleOnly.has(t.tablename)) continue;
      const p = policies.rows.find((x) => x.tablename === t.tablename);
      expect(p, `${t.tablename} sem política`).toBeTruthy();
      expect(p!.cmd).toBe(readOnly.has(t.tablename) ? 'SELECT' : 'ALL');
      if (readOnly.has(t.tablename)) expect(policies.rows.filter((x) => x.tablename === t.tablename)).toHaveLength(1);
      expect(String(p!.roles)).toContain('authenticated');
      for (const expr of readOnly.has(t.tablename) ? [p!.qual] : [p!.qual, p!.with_check]) {
        expect(expr).toMatch(/auth\.uid\(\)/);
        expect(expr).toMatch(/user_id/);
        expect(expr).toMatch(/allowed_apps/);
        expect(expr).toMatch(/planlifedrb/);
      }
    }
  });

  it(nome('DB-04'), async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const r = await db.query<{ ok: boolean }>(`select has_schema_privilege($1, 'planlifedrb', 'USAGE') as ok`, [role]);
      expect(r.rows[0]!.ok, role).toBe(true);
    }
    await db.exec(`create table planlifedrb.tmp_default_priv (id int)`);
    const r = await db.query<{ ok: boolean }>(`select has_table_privilege('authenticated', 'planlifedrb.tmp_default_priv', 'SELECT') as ok`);
    expect(r.rows[0]!.ok).toBe(true);
    await db.exec(`drop table planlifedrb.tmp_default_priv`);
  });
});

describe('Trigger de cadastro (auth.users)', () => {
  it(nome('DB-05'), async () => {
    const u = await insertAuthUser(db, { meta: planlifeMeta('Davi Ribeiro') });
    expect(u.raw_app_meta_data.allowed_apps).toEqual(['planlifedrb']);
    expect(u.raw_app_meta_data.provider).toBe('email'); // chaves do GoTrue preservadas
    const p = await db.query<{ nome: string; versao_termos: string; ativo: boolean; segundos: number }>(
      `select nome, versao_termos, ativo, extract(epoch from now() - termos_aceitos_em)::float as segundos from planlifedrb.perfis where user_id = $1`,
      [u.id],
    );
    expect(p.rows[0]).toMatchObject({ nome: 'Davi Ribeiro', versao_termos: TERMOS, ativo: true });
    expect(p.rows[0]!.segundos).toBeLessThan(5);
  });

  it(nome('DB-06'), async () => {
    const u = await insertAuthUser(db, { meta: {} });
    expect(u.raw_app_meta_data.allowed_apps).toEqual([]);
    const p = await db.query(`select 1 from planlifedrb.perfis where user_id = $1`, [u.id]);
    expect(p.rows).toHaveLength(0);
  });

  it(nome('DB-07'), async () => {
    const before = (await db.query<{ c: number }>('select count(*)::int as c from auth.users')).rows[0]!.c;
    const err = await errorOf(insertAuthUser(db, { meta: { ...planlifeMeta(), origin_app: 'hacker_app' } }));
    expect(err).toMatch(/APP_DESCONHECIDO/);
    const after = (await db.query<{ c: number }>('select count(*)::int as c from auth.users')).rows[0]!.c;
    expect(after).toBe(before);
  });

  it(nome('DB-08'), async () => {
    expect(await errorOf(insertAuthUser(db, { meta: { ...planlifeMeta(), termos_aceitos: false } }))).toMatch(/TERMOS_NAO_ACEITOS/);
    expect(await errorOf(insertAuthUser(db, { meta: { ...planlifeMeta(), versao_termos: '2020-01-01' } }))).toMatch(/TERMOS_VERSAO_INVALIDA/);
    expect(await errorOf(insertAuthUser(db, { meta: { ...planlifeMeta(), nome: '  ' } }))).toMatch(/NOME_OBRIGATORIO/);
  });

  it(nome('DB-09'), async () => {
    const u = await insertAuthUser(db, { meta: estoqueMeta() });
    expect(u.raw_app_meta_data.allowed_apps).toEqual(['estoque']);
    expect((await db.query('select 1 from estoque.perfis where user_id = $1', [u.id])).rows).toHaveLength(1);
    expect((await db.query('select 1 from planlifedrb.perfis where user_id = $1', [u.id])).rows).toHaveLength(0);
  });
});

describe('RPC vincular_usuario_existente', () => {
  it(nome('DB-10'), async () => {
    const u = await insertAuthUser(db, { meta: estoqueMeta() });
    const claims = await claimsFor(db, u.id);
    const r = await asRole(db, claims, (tx) =>
      tx.query<{ r: { status: string } }>(`select planlifedrb.vincular_usuario_existente('Davi', $1) as r`, [TERMOS]),
    );
    expect(r.rows[0]!.r.status).toBe('LINKED');
    const meta = (await claimsFor(db, u.id)).app_metadata!;
    expect(meta.allowed_apps).toEqual(['estoque', 'planlifedrb']);
    expect((await db.query('select 1 from planlifedrb.perfis where user_id = $1', [u.id])).rows).toHaveLength(1);
  });

  it(nome('DB-11'), async () => {
    const u = await insertAuthUser(db, { meta: estoqueMeta() });
    const claims = await claimsFor(db, u.id);
    const call = () => asRole(db, claims, (tx) => tx.query<{ r: { status: string } }>(`select planlifedrb.vincular_usuario_existente('Davi', $1) as r`, [TERMOS]));
    await call();
    expect((await call()).rows[0]!.r.status).toBe('ALREADY_ACTIVE');
    expect((await db.query('select 1 from planlifedrb.perfis where user_id = $1', [u.id])).rows).toHaveLength(1);
    const apps = (await claimsFor(db, u.id)).app_metadata!.allowed_apps as string[];
    expect(apps.filter((a) => a === 'planlifedrb')).toHaveLength(1);
  });

  it(nome('DB-12'), async () => {
    const anonErr = await errorOf(asRole(db, null, (tx) => tx.query(`select planlifedrb.vincular_usuario_existente('X', $1)`, [TERMOS])));
    expect(anonErr).toMatch(/permission denied/i);

    const u = await insertAuthUser(db, { meta: estoqueMeta() });
    const claims = await claimsFor(db, u.id);
    const verErr = await errorOf(asRole(db, claims, (tx) => tx.query(`select planlifedrb.vincular_usuario_existente('Davi', '2000-01-01')`)));
    expect(verErr).toMatch(/TERMOS_VERSAO_INVALIDA/);
    expect((await db.query('select 1 from planlifedrb.perfis where user_id = $1', [u.id])).rows).toHaveLength(0);
    expect((await claimsFor(db, u.id)).app_metadata!.allowed_apps).toEqual(['estoque']);
  });
});

describe('Row Level Security', () => {
  it(nome('DB-13'), async () => {
    const a = await activeUser('A');
    const b = await activeUser('B');
    const ins = (u: typeof a, title: string) =>
      asRole(db, u.claims, (tx) => tx.query<{ id: string }>(`insert into planlifedrb.events (title, date) values ($1, $2) returning id`, [title, today]));
    await ins(a, 'Evento de A');
    const evB = (await ins(b, 'Evento de B')).rows[0]!.id;

    const seen = await asRole(db, a.claims, (tx) => tx.query<{ title: string }>(`select title from planlifedrb.events`));
    expect(seen.rows.map((r) => r.title)).toEqual(['Evento de A']);
    const upd = await asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.events set title = 'hack' where id = $1`, [evB]));
    expect(upd.affectedRows ?? 0).toBe(0);
    const del = await asRole(db, a.claims, (tx) => tx.query(`delete from planlifedrb.events where id = $1`, [evB]));
    expect(del.affectedRows ?? 0).toBe(0);
    const forged = await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.events (user_id, title, date) values ($1, 'forjado', $2)`, [b.id, today])));
    expect(forged).toMatch(/row-level security/i);
    const still = await db.query<{ title: string }>(`select title from planlifedrb.events where id = $1`, [evB]);
    expect(still.rows[0]!.title).toBe('Evento de B');
  });

  it(nome('DB-14'), async () => {
    const a = await activeUser('Stale');
    await asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.habits (name, frequency_type, start_date) values ('Ler', 'daily', $1)`, [today]));
    const stale = { ...a.claims, app_metadata: { ...a.claims.app_metadata, allowed_apps: ['estoque'] } };
    const seen = await asRole(db, stale, (tx) => tx.query(`select * from planlifedrb.habits`));
    expect(seen.rows).toHaveLength(0);
    const err = await errorOf(asRole(db, stale, (tx) => tx.query(`insert into planlifedrb.habits (name, frequency_type, start_date) values ('X', 'daily', $1)`, [today])));
    expect(err).toMatch(/row-level security/i);
  });

  it(nome('DB-15'), async () => {
    await activeUser('Alguém');
    const seen = await asRole(db, null, (tx) => tx.query(`select * from planlifedrb.perfis`));
    expect(seen.rows).toHaveLength(0);
    const err = await errorOf(asRole(db, null, (tx) => tx.query(`insert into planlifedrb.events (user_id, title, date) values (gen_random_uuid(), 'x', $1)`, [today])));
    expect(err).toMatch(/row-level security|violates foreign key|permission denied/i);
  });

  it(nome('DB-16'), async () => {
    const a = await activeUser('A2');
    const b = await activeUser('B2');
    const habitB = (
      await asRole(db, b.claims, (tx) => tx.query<{ id: string }>(`insert into planlifedrb.habits (name, frequency_type, start_date) values ('Academia', 'daily', $1) returning id`, [today]))
    ).rows[0]!.id;
    const err = await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.habit_checkins (habit_id, date) values ($1, $2)`, [habitB, today])));
    expect(err).toMatch(/foreign key/i);
    expect((await db.query('select 1 from planlifedrb.habit_checkins where habit_id = $1', [habitB])).rows).toHaveLength(0);
  });

  it(nome('DB-17'), async () => {
    const a = await activeUser('Auto');
    const r = await asRole(db, a.claims, (tx) => tx.query<{ user_id: string }>(`insert into planlifedrb.events (title, date) values ('auto', $1) returning user_id`, [today]));
    expect(r.rows[0]!.user_id).toBe(a.id);
  });
});

describe('Endurecimento', () => {
  it(nome('DB-18'), async () => {
    const a = await activeUser('Cofre');
    await db.query(
      `insert into planlifedrb.vault_config (user_id, salt, kdf, wrapped_dek, totp_secret_enc, failed_attempts) values ($1, 's', '{}', 'w', 't', 4)`,
      [a.id],
    ); // escrito pelo servidor (service/owner)
    const upd = await errorOf(asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.vault_config set failed_attempts = 0`)));
    expect(upd).toMatch(/permission denied/i);
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.vault_entries (data_enc) values ('x')`)))).toMatch(/permission denied/i);
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.ai_settings (provider, model) values ('gemini', 'm')`)))).toMatch(/permission denied/i);
    const read = await asRole(db, a.claims, (tx) => tx.query<{ failed_attempts: number }>(`select failed_attempts from planlifedrb.vault_config`));
    expect(read.rows).toEqual([{ failed_attempts: 4 }]);
  });

  it(nome('DB-19'), async () => {
    const a = await activeUser('Esperto');
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`update auth.users set raw_app_meta_data = '{"allowed_apps":["estoque","planlifedrb"]}' where id = auth.uid()`)))).toMatch(
      /permission denied/i,
    );
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.perfis (user_id, nome, versao_termos) values (auth.uid(), 'x', 'y')`)))).toMatch(/permission denied/i);
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.perfis set termos_aceitos_em = '2000-01-01'`)))).toMatch(/permission denied/i);
    const ok = await asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.perfis set nome = 'Davi R.', fuso_horario = 'Europe/Lisbon' returning nome`));
    expect(ok.rows).toEqual([{ nome: 'Davi R.' }]);
  });
});

describe('Layout da tela de Início (perfis.layout_inicio)', () => {
  const layoutOf = async (id: string) =>
    (await db.query<{ layout_inicio: string | null }>(`select layout_inicio from planlifedrb.perfis where user_id = $1`, [id])).rows[0]!.layout_inicio;

  it(nome('DB-23'), async () => {
    const a = await activeUser('Layout A');
    const b = await activeUser('Layout B');
    expect(await layoutOf(a.id)).toBeNull(); // padrão

    const own = await asRole(db, a.claims, (tx) =>
      tx.query<{ layout_inicio: string }>(`update planlifedrb.perfis set layout_inicio = '1:A0B5C1D4' where user_id = auth.uid() returning layout_inicio`),
    );
    expect(own.rows).toEqual([{ layout_inicio: '1:A0B5C1D4' }]);

    const other = await asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.perfis set layout_inicio = '1:Z0' where user_id = $1`, [b.id]));
    expect(other.affectedRows ?? 0).toBe(0);
    expect(await layoutOf(b.id)).toBeNull();

    // Sem allowed_apps (token antigo) também não grava
    const stale = { ...a.claims, app_metadata: { ...a.claims.app_metadata, allowed_apps: [] } };
    const staleUpd = await asRole(db, stale, (tx) => tx.query(`update planlifedrb.perfis set layout_inicio = '1:'`));
    expect(staleUpd.affectedRows ?? 0).toBe(0);

    await asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.perfis set layout_inicio = null`));
    expect(await layoutOf(a.id)).toBeNull();
    expect(await errorOf(asRole(db, null, (tx) => tx.query(`update planlifedrb.perfis set layout_inicio = '1:'`)))).toMatch(/permission denied/i);
  });

  it(nome('DB-24'), async () => {
    const a = await activeUser('Layout C');
    const set = (v: string) => asRole(db, a.claims, (tx) => tx.query(`update planlifedrb.perfis set layout_inicio = $1`, [v]));
    for (const ok of ['1:', '1:A0', '1:A0B5C1D4', '1:Af', `1:${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c) => `${c}5`).join('')}`]) {
      expect(await errorOf(set(ok)), ok).toBeNull();
    }
    for (const bad of ['2:A0', '1:A0A5', '1:A0B5C1A4', '1:AF', '1:A0B', '1:a0', '1: A0', '1:A0\n', 'A0', `1:${'A0'.repeat(27)}`, '']) {
      expect(await errorOf(set(bad)), JSON.stringify(bad)).toMatch(/check|perfis_layout_inicio_formato/i);
    }
  });
});

describe('Integridade', () => {
  it(nome('DB-20'), async () => {
    const a = await activeUser('Cascata');
    await asRole(db, a.claims, async (tx) => {
      await tx.query(`insert into planlifedrb.events (title, date) values ('e', $1)`, [today]);
      const h = await tx.query<{ id: string }>(`insert into planlifedrb.habits (name, frequency_type, start_date) values ('h', 'daily', $1) returning id`, [today]);
      await tx.query(`insert into planlifedrb.habit_checkins (habit_id, date) values ($1, $2)`, [h.rows[0]!.id, today]);
    });
    await db.query('delete from auth.users where id = $1', [a.id]);
    for (const t of ['perfis', 'events', 'habits', 'habit_checkins']) {
      expect((await db.query(`select 1 from planlifedrb.${t} where user_id = $1`, [a.id])).rows, t).toHaveLength(0);
    }
  });

  it(nome('DB-21'), async () => {
    const a = await activeUser('Dominio');
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.events (title, date, start_time, end_time) values ('x', $1, '10:00', '09:00')`, [today])))).toMatch(/check/i);
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.transactions (type, amount_cents, category, date) values ('expense', 0, 'X', $1)`, [today])))).toMatch(/check/i);
    expect(await errorOf(asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.habits (name, frequency_type, weekdays, start_date) values ('x', 'weekdays', '{}', $1)`, [today])))).toMatch(/check/i);
  });

  it(nome('DB-22'), async () => {
    const a = await activeUser('Tempo');
    const ev = await asRole(db, a.claims, (tx) => tx.query<{ id: string; updated_at: string }>(`insert into planlifedrb.events (title, date) values ('t', $1) returning id, updated_at`, [today]));
    await new Promise((r) => setTimeout(r, 20));
    const upd = await asRole(db, a.claims, (tx) => tx.query<{ updated_at: string }>(`update planlifedrb.events set title = 't2' where id = $1 returning updated_at`, [ev.rows[0]!.id]));
    expect(new Date(upd.rows[0]!.updated_at).getTime()).toBeGreaterThan(new Date(ev.rows[0]!.updated_at).getTime());

    const acc = await asRole(db, a.claims, (tx) => tx.query<{ id: string }>(`insert into planlifedrb.accounts (name, type) values ('Nubank', 'checking') returning id`));
    await asRole(db, a.claims, (tx) => tx.query(`insert into planlifedrb.transactions (account_id, type, amount_cents, category, date) values ($1, 'income', 1000, 'Salário', $2)`, [acc.rows[0]!.id, today]));
    await asRole(db, a.claims, (tx) => tx.query(`delete from planlifedrb.accounts where id = $1`, [acc.rows[0]!.id]));
    const tx = await db.query<{ account_id: string | null; user_id: string }>(`select account_id, user_id from planlifedrb.transactions where user_id = $1`, [a.id]);
    expect(tx.rows).toEqual([{ account_id: null, user_id: a.id }]);
  });
});
