import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from '../src/config.js';
import { DevDocsService } from '../src/modules/devdocs/devdocs.service.js';
import { ALLOWED_FILES, ALWAYS_TABLES, SCREENS, TABLES } from '../src/modules/devdocs/manifest.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

const grant = (app: TestApp, userId: string) =>
  app.ctx.adb.asService((db) => db.run("INSERT INTO planlifedrb.permissoes (user_id, permissao) VALUES ($1, 'docs_codigo')", [userId]));

describe('devdocs: manifesto acompanha o código', () => {
  it('toda âncora existe no arquivo atual', () => {
    const missing: string[] = [];
    for (const s of SCREENS) {
      for (const f of s.fields) {
        for (const c of f.code) {
          const abs = resolve(PROJECT_ROOT, c.file);
          if (!existsSync(abs)) {
            missing.push(`${s.id}.${f.id}: arquivo ${c.file} não existe`);
            continue;
          }
          if (!readFileSync(abs, 'utf8').includes(c.anchor)) missing.push(`${s.id}.${f.id}: "${c.anchor}" sumiu de ${c.file}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('ids de tela e de campo são únicos e todo campo tem código', () => {
    expect(new Set(SCREENS.map((s) => s.id)).size).toBe(SCREENS.length);
    for (const s of SCREENS) {
      expect(new Set(s.fields.map((f) => f.id)).size, s.id).toBe(s.fields.length);
      for (const f of s.fields) expect(f.code.length, `${s.id}.${f.id}`).toBeGreaterThan(0);
    }
  });

  it('toda tabela citada existe nas migrations do schema do app', () => {
    const dir = resolve(PROJECT_ROOT, 'supabase/migrations');
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => readFileSync(resolve(dir, f), 'utf8'))
      .join('\n');
    const created = new Set([...sql.matchAll(/create table (?:if not exists )?planlifedrb\.(\w+)/gi)].map((m) => m[1]));
    const missing = Object.entries(TABLES)
      .filter(([name, t]) => t.schema === 'app' && !created.has(name))
      .map(([name]) => name);
    expect(missing).toEqual([]);
    const used = [...ALWAYS_TABLES, ...SCREENS.flatMap((s) => s.fields.flatMap((f) => f.tables ?? []))];
    for (const t of used) expect(Object.keys(TABLES), t.table).toContain(t.table);
  });

  it('as colunas de cada tabela batem com as migrations, e toda tabela do app aparece em algum campo', () => {
    const dir = resolve(PROJECT_ROOT, 'supabase/migrations');
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .map((f) => readFileSync(resolve(dir, f), 'utf8').replace(/--[^\n]*/g, ''))
      .join('\n');
    const cols = new Map<string, string[]>();
    for (const m of sql.matchAll(/create table (?:if not exists )?planlifedrb\.(\w+)\s*\(([\s\S]*?)\n\);/gi)) {
      let depth = 0;
      let cur = '';
      const parts: string[] = [];
      for (const ch of m[2]!) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) {
          parts.push(cur);
          cur = '';
        } else cur += ch;
      }
      parts.push(cur);
      const names = parts
        .map((p) => p.trim().split(/\s+/)[0]!)
        .filter((w) => w && !/^(constraint|primary|foreign|unique|check|exclude)$/i.test(w));
      cols.set(m[1]!, names);
    }
    for (const m of sql.matchAll(/alter table (?:if exists )?(?:only )?planlifedrb\.(\w+)([\s\S]*?);/gi)) {
      for (const a of m[2]!.matchAll(/add column (?:if not exists )?(\w+)/gi)) cols.get(m[1]!)?.push(a[1]!);
    }
    const wrong = Object.entries(TABLES)
      .filter(([name, t]) => t.schema === 'app' && [...(cols.get(name) ?? [])].sort().join() !== [...t.columns].sort().join())
      .map(([name]) => name);
    expect(wrong).toEqual([]);
    // Tabela do app que nenhuma tela usa precisa estar aqui, com o motivo
    const semTela: Record<string, string> = { idempotency_keys: 'helper de idempotência (ADR 0004) sem rota que o use hoje' };
    const used = new Set([...ALWAYS_TABLES, ...SCREENS.flatMap((s) => s.fields.flatMap((f) => f.tables ?? []))].map((t) => t.table as string));
    const missing = [...cols.keys()].filter((t) => !used.has(t) && !(t in semTela));
    expect(missing).toEqual([]);
  });

  it('todo campo que chama a API diz quais tabelas usa (vazio = nenhuma), sem repetir tabela', () => {
    const problems: string[] = [];
    for (const s of SCREENS) {
      for (const f of s.fields) {
        if (f.api && !f.tables) problems.push(`${s.id}.${f.id}: chama ${f.api.path} e não lista as tabelas`);
        const names = (f.tables ?? []).map((t) => t.table);
        if (new Set(names).size !== names.length) problems.push(`${s.id}.${f.id}: tabela repetida`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('só arquivos de código do app entram na lista de permitidos', () => {
    for (const file of ALLOWED_FILES) expect(file).toMatch(/^apps\/(web|api)\/src\/[\w/.-]+\.(ts|tsx)$/);
  });
});

describe('devdocs: permissão docs_codigo', () => {
  it('/auth/me traz as permissões (vazio por padrão)', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/auth/me' })).json().permissions).toEqual([]);
    await grant(t, t.userId);
    expect((await t.req({ method: 'GET', url: '/api/auth/me' })).json().permissions).toEqual(['docs_codigo']);
  });

  it('deploy antes da migration: sem a tabela, /auth/me segue funcionando e devdocs dá 403', async () => {
    t = await createTestApp();
    await t.ctx.adb.asService((db) => db.run('DROP TABLE planlifedrb.permissoes', []));
    const me = await t.req({ method: 'GET', url: '/api/auth/me' });
    expect(me.statusCode).toBe(200);
    expect(me.json().permissions).toEqual([]);
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens' })).statusCode).toBe(403);
  });

  it('sem sessão 401, sem permissão 403', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens', token: null })).statusCode).toBe(401);
    const r = await t.req({ method: 'GET', url: '/api/devdocs/screens' });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('FORBIDDEN');
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens/assistente' })).statusCode).toBe(403);
    expect((await t.req({ method: 'GET', url: `/api/devdocs/file?arquivo=${encodeURIComponent('apps/web/src/components/AiAssistant.tsx')}` })).statusCode).toBe(403);
  });

  it('a permissão de um usuário não vale para outro', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const other = await t.createOtherUser({ email: 'outra@example.com', name: 'Outra' });
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens', token: other.token })).statusCode).toBe(403);
  });

  it('usuário não consegue se conceder permissão (RLS sem política de escrita)', async () => {
    t = await createTestApp();
    const other = await t.createOtherUser({ email: 'outra@example.com', name: 'Outra' });
    await expect(
      t.ctx.adb.asUser(other.claims, (db) => db.run("INSERT INTO planlifedrb.permissoes (user_id, permissao) VALUES ($1, 'docs_codigo')", [other.userId])),
    ).rejects.toThrow();
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens', token: other.token })).statusCode).toBe(403);
  });
});

describe('devdocs: conteúdo', () => {
  it('lista as telas com campos e arquivos', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const list = (await t.req({ method: 'GET', url: '/api/devdocs/screens' })).json();
    expect(list.length).toBe(SCREENS.length);
    const ai = list.find((s: { id: string }) => s.id === 'assistente');
    expect(ai.files).toContain('apps/web/src/components/AiAssistant.tsx');
    expect(ai).not.toHaveProperty('fields');
  });

  it('tela traz o trecho atual de cada arquivo, com a linha de início', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const s = (await t.req({ method: 'GET', url: '/api/devdocs/screens/assistente' })).json();
    const msg = s.fields.find((f: { id: string }) => f.id === 'mensagem');
    expect(msg.api).toEqual({ method: 'POST', path: '/api/ai/chat' });
    const [front, route] = msg.code;
    expect(front).toMatchObject({ file: 'apps/web/src/components/AiAssistant.tsx', role: 'tela', found: true });
    const realLine = readFileSync(resolve(PROJECT_ROOT, front.file), 'utf8').split(/\r?\n/).findIndex((l) => l.includes('async function send')) + 1;
    expect(front.startLine).toBe(realLine);
    expect(front.code.split('\n')[0]).toContain('async function send');
    expect(route.code).toContain("gated.post('/chat'");
    for (const f of s.fields) for (const c of f.code) expect(c.found, `${f.id} ${c.anchor}`).toBe(true);
  });

  it('cada campo e cada tela trazem as tabelas do banco, com o que lê e o que grava', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const list = (await t.req({ method: 'GET', url: '/api/devdocs/screens' })).json();
    expect(list.find((s: { id: string }) => s.id === 'inicio').tables).toEqual(expect.arrayContaining(['planlifedrb.events', 'planlifedrb.habit_checkins']));
    const s = (await t.req({ method: 'GET', url: '/api/devdocs/screens/inicio' })).json();
    const hoje = s.fields.find((f: { id: string }) => f.id === 'hoje');
    expect(hoje.tables).toContainEqual(expect.objectContaining({ table: 'planlifedrb.event_completions', access: 'grava' }));
    expect(hoje.tables[0].what).toBeTruthy();
    // Na tela, a tabela que um campo lê e outro grava aparece uma vez só, como "lê e grava"
    const perfis = s.tables.filter((x: { table: string }) => x.table === 'planlifedrb.perfis');
    expect(perfis).toEqual([expect.objectContaining({ access: 'lê e grava' })]);
    expect(s.alwaysTables.map((x: { table: string }) => x.table)).toEqual(['planlifedrb.perfis', 'planlifedrb.rate_limits']);
    // Campo sem API não traz tabelas; campo com API que não usa o banco traz lista vazia
    expect(s.fields.find((f: { id: string }) => f.id === 'perguntas').tables).toBeUndefined();
    const habitos = (await t.req({ method: 'GET', url: '/api/devdocs/screens/habitos' })).json();
    expect(habitos.fields.find((f: { id: string }) => f.id === 'adicionar').tables).toEqual([]);
  });

  it('índice por tabela: colunas e os campos que leem ou gravam (ex.: api_keys nas Chaves de API)', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const r = await t.req({ method: 'GET', url: '/api/devdocs/tables' });
    expect(r.statusCode).toBe(200);
    const keys = r.json().find((x: { table: string }) => x.table === 'planlifedrb.api_keys');
    expect(keys.columns).toContain('key_hash');
    expect(keys.usedBy).toContainEqual(expect.objectContaining({ screenId: 'integracoes', fieldId: 'gerar', access: 'grava' }));
    expect(r.json().find((x: { table: string }) => x.table === 'planlifedrb.rate_limits').always).toBe(true);
    const other = await t.createOtherUser({ email: 'outra@example.com', name: 'Outra' });
    expect((await t.req({ method: 'GET', url: '/api/devdocs/tables', token: other.token })).statusCode).toBe(403);
  });

  it('nomes das tabelas saem com o schema do ambiente (dev = planlifedrb_dev); auth.users fica igual', async () => {
    const dev = new DevDocsService(PROJECT_ROOT, 'planlifedrb_dev');
    const login = await dev.getScreen({ id: 'login' });
    const entrar = login.fields.find((f) => f.id === 'entrar')!;
    expect(entrar.tables?.map((x) => x.table)).toEqual(['auth.users', 'planlifedrb_dev.perfis']);
    expect(dev.listScreens().find((s) => s.id === 'rotina')!.tables).toContain('planlifedrb_dev.events');
  });

  it('valida id da tela (400) e tela inexistente (404)', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens/..%2Fetc' })).statusCode).toBe(400);
    expect((await t.req({ method: 'GET', url: '/api/devdocs/screens/nao-existe' })).statusCode).toBe(404);
  });

  it('arquivo inteiro só se estiver no manifesto', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const ok = await t.req({ method: 'GET', url: `/api/devdocs/file?arquivo=${encodeURIComponent('apps/web/src/components/AiAssistant.tsx')}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().code).toContain('export function AiAssistant');
    for (const path of ['.env', 'package.json', '../.env', 'apps/api/src/../../.env', 'apps/api/src/config.ts']) {
      const r = await t.req({ method: 'GET', url: `/api/devdocs/file?arquivo=${encodeURIComponent(path)}` });
      expect(r.statusCode, path).toBe(400);
    }
    expect((await t.req({ method: 'GET', url: '/api/devdocs/file' })).statusCode).toBe(400);
  });

  it('o `path` que o rewrite da Vercel injeta na query não atrapalha', async () => {
    t = await createTestApp();
    await grant(t, t.userId);
    const r = await t.req({
      method: 'GET',
      url: `/api/devdocs/file?arquivo=${encodeURIComponent('apps/web/src/components/AiAssistant.tsx')}&path=devdocs%2Ffile`,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().file).toBe('apps/web/src/components/AiAssistant.tsx');
  });
});
