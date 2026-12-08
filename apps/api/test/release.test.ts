import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from '../src/config.js';
import {
  BUILD_ID_REGEX,
  SEMVER_BUILD_META,
  ambienteFromChannel,
  commitShaFromEnv,
  deriveChannel,
  formatBuildId,
  formatBuildStamp,
  hashSources,
  loadBuildInfo,
  type BuildInfo,
} from '../src/lib/build-info.js';
import { FLAGS, FLAG_KEYS, defaultFlags, resolveFlags } from '../src/lib/flags.js';
import { createTestApp, signTestToken, TEST_JWT_SECRET, type TestApp } from './helpers.js';

const enc = (s: string) => new TextEncoder().encode(s);

describe('flags (ADR 0005 §5–§6)', () => {
  it('tem exatamente as 4 flags do ADR, cada uma com os campos obrigatórios', () => {
    expect(FLAG_KEYS.sort()).toEqual(['assistente_ia', 'idempotencia_obrigatoria', 'inicio_layout_personalizavel', 'notificacoes_sob_demanda']);
    for (const k of FLAG_KEYS) {
      const f = FLAGS[k];
      expect(typeof f.descricao).toBe('string');
      expect(typeof f.padrao).toBe('boolean');
      expect(['lancamento', 'interruptor']).toContain(f.tipo);
      expect(f.adr).toBeTruthy();
      expect(f.dono).toBeTruthy();
      if (f.tipo === 'lancamento') expect(f.remover_em).toBeTruthy();
      else expect(f.remover_em).toBeNull();
    }
  });

  it('padrões por ambiente: layout do Início ligado só no dev; notificações sob demanda ligadas fora do dev', () => {
    expect(defaultFlags('dev')).toEqual({
      idempotencia_obrigatoria: false,
      inicio_layout_personalizavel: true,
      notificacoes_sob_demanda: false,
      assistente_ia: true,
    });
    expect(defaultFlags('producao')).toEqual({
      idempotencia_obrigatoria: false,
      inicio_layout_personalizavel: false,
      notificacoes_sob_demanda: true,
      assistente_ia: true,
    });
    expect(defaultFlags('preview').notificacoes_sob_demanda).toBe(true);
    expect(defaultFlags('preview').inicio_layout_personalizavel).toBe(false);
  });

  it('variável ausente ou vazia ⇒ padrões, sem avisos', () => {
    for (const raw of [undefined, null, '', '   ']) {
      expect(resolveFlags(raw, 'producao')).toEqual({ flags: defaultFlags('producao'), warnings: [] });
    }
  });

  it('aplica on/off (com espaços e maiúsculas no valor) e mantém o resto no padrão', () => {
    const { flags, warnings } = resolveFlags(' assistente_ia = OFF , inicio_layout_personalizavel=on,', 'producao');
    expect(warnings).toEqual([]);
    expect(flags.assistente_ia).toBe(false);
    expect(flags.inicio_layout_personalizavel).toBe(true);
    expect(flags.notificacoes_sob_demanda).toBe(true);
  });

  it('chave desconhecida ⇒ ignorada com aviso; valor inválido ⇒ padrão com aviso; nunca lança', () => {
    const { flags, warnings } = resolveFlags('nao_existe=on,assistente_ia=talvez,idempotencia_obrigatoria,=on', 'dev');
    expect(flags).toEqual(defaultFlags('dev'));
    expect(warnings).toHaveLength(4);
    expect(warnings[0]).toMatch(/desconhecida.*nao_existe/);
    expect(warnings[1]).toMatch(/inválido.*assistente_ia/);
    expect(() => resolveFlags('===,,,a=b=c', 'dev')).not.toThrow();
  });

  it('a cópia do front (apps/web/src/lib/flags.ts) é idêntica', () => {
    const api = readFileSync(resolve(PROJECT_ROOT, 'apps/api/src/lib/flags.ts'), 'utf8').replace(/\r\n/g, '\n');
    const web = readFileSync(resolve(PROJECT_ROOT, 'apps/web/src/lib/flags.ts'), 'utf8').replace(/\r\n/g, '\n');
    expect(web.slice(web.indexOf('\n') + 1)).toBe(api);
  });
});

describe('build id e canal (ADR 0005 §2–§3)', () => {
  const d = new Date('2026-12-01T14:30:59.999Z');

  it('formato AAAAMMDDTHHMMZ.<hash7> em UTC, compatível com metadado SemVer', () => {
    expect(formatBuildStamp(d)).toBe('20261201T1430Z');
    const id = formatBuildId(d, '3F9A1C2DEADBEEF');
    expect(id).toBe('20261201T1430Z.3f9a1c2');
    expect(id).toMatch(BUILD_ID_REGEX);
    expect(id).toMatch(SEMVER_BUILD_META);
    expect(`0.1.1+${id}`).toMatch(/^\d+\.\d+\.\d+\+[0-9A-Za-z.-]+$/);
    // horário de Brasília não vaza: 23:05 BRT = 02:05 UTC do dia seguinte
    expect(formatBuildStamp(new Date('2026-12-01T23:05:00-03:00'))).toBe('20261202T0205Z');
    expect(() => formatBuildId(d, 'xyz')).toThrow();
  });

  it('hash de conteúdo: mesmo conteúdo ⇒ mesmo hash (qualquer ordem e CRLF/LF); um byte diferente ⇒ outro hash', () => {
    const a = [
      { path: 'apps/api/src/a.ts', content: enc('export const a = 1;\n') },
      { path: 'docs/produto/guia.md', content: enc('# Guia\n') },
    ];
    const h1 = hashSources(a);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSources([...a].reverse())).toBe(h1);
    expect(hashSources([{ ...a[0]!, content: enc('export const a = 1;\r\n') }, a[1]!])).toBe(h1);
    expect(hashSources([{ ...a[0]!, path: 'apps\\api\\src\\a.ts' }, a[1]!])).toBe(h1);
    expect(hashSources([{ ...a[0]!, content: enc('export const a = 2;\n') }, a[1]!])).not.toBe(h1);
    // o caminho faz parte do hash
    expect(hashSources([{ ...a[0]!, path: 'apps/api/src/b.ts' }, a[1]!])).not.toBe(h1);
  });

  it('SHA do commit só quando o ambiente de build informa', () => {
    expect(commitShaFromEnv({})).toBeNull();
    expect(commitShaFromEnv({ VERCEL_GIT_COMMIT_SHA: '' })).toBeNull();
    expect(commitShaFromEnv({ VERCEL_GIT_COMMIT_SHA: 'nao-hex' })).toBeNull();
    expect(commitShaFromEnv({ VERCEL_GIT_COMMIT_SHA: 'ABCDEF1234567890' })).toBe('abcdef1234567890');
  });

  it.each([
    ['0.1.1', undefined, 'dev'],
    ['0.1.1', 'development', 'dev'],
    ['1.0.0', 'preview', 'preview'],
    ['0.1.1', 'production', 'beta'],
    ['0.9.9', 'production', 'beta'],
    ['1.0.0-beta.1', 'production', 'beta'],
    ['1.1.0-rc.2', 'production', 'beta'],
    ['1.0.0', 'production', 'estável'],
    ['2.3.4', 'production', 'estável'],
  ] as const)('versão %s com ambiente %s ⇒ canal %s', (version, env, channel) => {
    expect(deriveChannel(version, env)).toBe(channel);
  });

  it('canal → ambiente das flags', () => {
    expect(ambienteFromChannel('dev')).toBe('dev');
    expect(ambienteFromChannel('preview')).toBe('preview');
    expect(ambienteFromChannel('beta')).toBe('producao');
    expect(ambienteFromChannel('estável')).toBe('producao');
  });

  describe('loadBuildInfo', () => {
    let dir = '';
    afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

    it('sem build-info.json ⇒ versão do package.json, build e canal "dev"', () => {
      dir = mkdtempSync(join(tmpdir(), 'plan-bi-'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '9.8.7' }));
      const info = loadBuildInfo(dir);
      expect(info).toMatchObject({ version: '9.8.7', build: 'dev', channel: 'dev' });
      expect(() => new Date(info.builtAt).toISOString()).not.toThrow();
    });

    it('com build-info.json válido ⇒ usa o arquivo; inválido ⇒ cai para dev', () => {
      dir = mkdtempSync(join(tmpdir(), 'plan-bi-'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '0.1.1' }));
      const file: BuildInfo = { version: '0.1.1', build: '20261201T1430Z.3f9a1c2', channel: 'beta', builtAt: '2026-12-01T14:30:00.000Z' };
      writeFileSync(join(dir, 'build-info.json'), JSON.stringify(file));
      expect(loadBuildInfo(dir)).toEqual(file);
      writeFileSync(join(dir, 'build-info.json'), JSON.stringify({ ...file, channel: 'producao' }));
      expect(loadBuildInfo(dir).build).toBe('dev');
      writeFileSync(join(dir, 'build-info.json'), '{ quebrado');
      expect(loadBuildInfo(dir).build).toBe('dev');
    });
  });
});

describe('versão única do produto (ADR 0005 §1)', () => {
  it('workspaces e package-lock têm a mesma versão da raiz', () => {
    const read = (p: string) => JSON.parse(readFileSync(resolve(PROJECT_ROOT, p), 'utf8'));
    const root = read('package.json').version as string;
    expect(root).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
    for (const ws of ['apps/api', 'apps/web', 'supabase']) expect(read(`${ws}/package.json`).version, ws).toBe(root);
    const lock = read('package-lock.json');
    expect(lock.version).toBe(root);
    for (const k of ['', 'apps/api', 'apps/web', 'supabase']) expect(lock.packages[k].version, `lock ${k}`).toBe(root);
  });
});

describe('GET /api/version e /api/health', () => {
  let t: TestApp;
  afterEach(async () => t?.close());

  const info: BuildInfo = { version: '0.1.1', build: '20261201T1430Z.3f9a1c2', channel: 'beta', builtAt: '2026-12-01T14:30:00.000Z' };

  it('exige login (401 sem token)', async () => {
    t = await createTestApp();
    const res = await t.req({ method: 'GET', url: '/api/version', token: null });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
  });

  it('devolve version, build, channel, builtAt e flags (padrões de produção no canal beta)', async () => {
    const { buildApp } = await import('../src/app.js');
    const { createTestDatabase, createTestUser } = await import('../src/db/test-harness.js');
    const adb = await createTestDatabase();
    const user = await createTestUser(adb, { email: 'a@example.com', name: 'A' });
    const token = await signTestToken(user.claims);
    const built = await buildApp({ config: { dbPath: ':memory:', startScheduler: false, logLevel: 'silent', supabaseJwtSecret: TEST_JWT_SECRET }, logger: false, buildInfo: info, adb });
    built.ctx.db.run('INSERT INTO users (id, email, name, password_hash, timezone, created_at) VALUES (?,?,?,?,?,?)', [user.userId, 'a@example.com', 'A', 'unused-test-hash', 'America/Sao_Paulo', new Date().toISOString()]);
    try {
      const res = await built.app.inject({ method: 'GET', url: '/api/version', headers: { authorization: `Bearer ${token}` } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ...info, flags: defaultFlags('producao') });
    } finally {
      await built.app.close();
    }
  });

  it('flags refletem a variável de ambiente', async () => {
    t = await createTestApp({ config: { featureFlags: 'assistente_ia=off,idempotencia_obrigatoria=on' } });
    const body = (await t.req({ method: 'GET', url: '/api/version' })).json();
    expect(body.flags.assistente_ia).toBe(false);
    expect(body.flags.idempotencia_obrigatoria).toBe(true);
    expect(Object.keys(body.flags).sort()).toEqual([...FLAG_KEYS].sort());
  });

  it('variável com lixo não derruba o boot', async () => {
    t = await createTestApp({ config: { featureFlags: 'xpto=on,assistente_ia=quem-sabe' } });
    expect((await t.req({ method: 'GET', url: '/api/version' })).statusCode).toBe(200);
  });

  it('/api/health continua público e sem versão', async () => {
    t = await createTestApp({ register: false });
    const res = await t.req({ method: 'GET', url: '/api/health', token: null });
    expect(res.statusCode).toBe(200);
    expect(Object.keys(res.json()).sort()).toEqual(['status', 'time']);
    expect(res.body).not.toMatch(/version|build|channel|0\.1\./);
  });
});

describe('interruptor assistente_ia', () => {
  let t: TestApp;
  afterEach(async () => t?.close());

  it('ligado (padrão): conversas respondem 200', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/ai/conversations' })).statusCode).toBe(200);
  });

  it('desligado: chat e conversas ⇒ 404 FEATURE_DISABLED; configurações continuam acessíveis', async () => {
    t = await createTestApp({ config: { featureFlags: 'assistente_ia=off' } });
    const calls = [
      { method: 'POST', url: '/api/ai/chat', payload: { message: 'oi' } },
      { method: 'GET', url: '/api/ai/conversations' },
      { method: 'GET', url: '/api/ai/conversations/qualquer' },
      { method: 'DELETE', url: '/api/ai/conversations/qualquer' },
    ] as const;
    for (const c of calls) {
      const res = await t.req(c);
      expect(res.statusCode, `${c.method} ${c.url}`).toBe(404);
      expect(res.json().error.code).toBe('FEATURE_DISABLED');
    }
    expect((await t.req({ method: 'GET', url: '/api/ai/settings' })).statusCode).toBe(200);
    expect((await t.req({ method: 'GET', url: '/api/ai/providers' })).statusCode).toBe(200);
    // sem login continua 401 (a flag não vaza a existência da rota para anônimos)
    expect((await t.req({ method: 'GET', url: '/api/ai/conversations', token: null })).statusCode).toBe(401);
  });

  it('dados preservados: conversa criada com a flag ligada continua no banco', async () => {
    t = await createTestApp({ config: { featureFlags: 'assistente_ia=off' } });
    await t.ctx.adb.asService((db) => db.run("INSERT INTO planlifedrb.ai_conversations (id, user_id, title, created_at, updated_at) VALUES ('00000000-0000-0000-0000-000000000001', $1, 'x', '2026-12-01', '2026-12-01')", [t.userId]));
    expect((await t.req({ method: 'GET', url: '/api/ai/conversations' })).statusCode).toBe(404);
    expect(await t.ctx.adb.asService((db) => db.get<{ n: number }>('SELECT COUNT(*)::int AS n FROM planlifedrb.ai_conversations'))).toMatchObject({ n: 1 });
  });
});
