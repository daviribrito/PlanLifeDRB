import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from '../src/config.js';
import { ALLOWED_FILES, SCREENS } from '../src/modules/devdocs/manifest.js';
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
