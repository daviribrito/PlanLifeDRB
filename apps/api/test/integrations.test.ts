import { afterEach, describe, expect, it } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { assertKeyAllows, normalizeScopes, parseScopeParam } from '../src/lib/api-keys.js';
import { isValidRedirectUri, redirectMatches } from '../src/modules/integrations/oauth.service.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

const ORIGIN = 'https://plan.test';
const app = () => createTestApp({ config: { publicUrl: ORIGIN } });

async function createKey(scopes: string[] = ['read'], extra: Record<string, unknown> = {}) {
  const res = await t.req({ method: 'POST', url: '/api/integrations/keys', payload: { name: 'Claude', scopes, ...extra } });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { key: string; item: { id: string; prefix: string; scopes: string[] } };
}

const rpc = (token: string | null, body: unknown) =>
  t.req({ method: 'POST', url: '/api/mcp', payload: body as object, token, headers: { accept: 'application/json, text/event-stream' } });

describe('regras de escopo (unitário)', () => {
  it('normaliza escopos e sempre inclui leitura', () => {
    expect(normalizeScopes(['finance', 'x', 'write', 'write'])).toEqual(['read', 'write', 'finance']);
    expect(parseScopeParam(undefined)).toEqual(['read', 'write']);
    expect(parseScopeParam('read')).toEqual(['read']);
  });

  it('chave nunca alcança Cofre, IA, código ou gestão de chaves', () => {
    const key = { id: 'k', scopes: normalizeScopes(['read', 'write', 'finance']), source: 'manual' as const, clientId: null };
    for (const path of ['/api/vault/entries', '/api/ai/settings', '/api/ai/chat', '/api/devdocs/screens', '/api/integrations/keys']) {
      expect(() => assertKeyAllows(key, 'GET', path)).toThrow(/não aceita chave/);
    }
    expect(() => assertKeyAllows(key, 'GET', '/api/routine/day?date=2026-12-01')).not.toThrow();
    expect(() => assertKeyAllows(key, 'PATCH', '/api/auth/me')).toThrow();
  });

  it('URIs de retorno: https ou loopback; loopback aceita outra porta', () => {
    expect(isValidRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isValidRedirectUri('http://localhost/callback')).toBe(true);
    expect(isValidRedirectUri('http://evil.com/cb')).toBe(false);
    expect(isValidRedirectUri('https://a.com/cb#x')).toBe(false);
    expect(redirectMatches('http://localhost/callback', 'http://localhost:3118/callback')).toBe(true);
    expect(redirectMatches('http://localhost/callback', 'http://localhost:3118/outra')).toBe(false);
    expect(redirectMatches('https://a.com/cb', 'https://a.com:444/cb')).toBe(false);
  });
});

describe('chaves de API', () => {
  it('cria, mostra a chave uma vez, guarda só o hash e autentica', async () => {
    t = await app();
    const { key, item } = await createKey();
    expect(key).toMatch(/^pld_[A-Za-z0-9_-]{43}$/);
    expect(item.prefix).toBe(`${key.slice(0, 10)}…`);

    const list = (await t.req({ method: 'GET', url: '/api/integrations/keys' })).json();
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(key);

    const row = await t.ctx.adb.asService((db) => db.get<{ key_hash: string }>('SELECT key_hash FROM planlifedrb.api_keys'));
    expect(row!.key_hash).toBe(createHash('sha256').update(key).digest('hex'));

    expect((await t.req({ method: 'GET', url: '/api/habits', token: key })).statusCode).toBe(200);
    const me = await t.req({ method: 'GET', url: '/api/auth/me', token: key });
    expect(me.statusCode).toBe(200);
    expect(me.json().email).toBe('davi@example.com');

    const used = await t.ctx.adb.asService((db) => db.get<{ last_used_at: string | null }>('SELECT last_used_at FROM planlifedrb.api_keys'));
    expect(used!.last_used_at).not.toBeNull();
  });

  it('chave não abre Cofre, IA, código, nem cria outras chaves', async () => {
    t = await app();
    const { key } = await createKey(['read', 'write', 'finance']);
    for (const url of ['/api/vault/status', '/api/ai/settings', '/api/devdocs/screens', '/api/integrations/keys', '/api/integrations/apps']) {
      const r = await t.req({ method: 'GET', url, token: key });
      expect(r.statusCode, url).toBe(403);
      expect(r.json().error.code).toBe('API_KEY_NOT_ALLOWED');
    }
    const make = await t.req({ method: 'POST', url: '/api/integrations/keys', token: key, payload: { name: 'x' } });
    expect(make.statusCode).toBe(403);
    expect((await t.req({ method: 'PATCH', url: '/api/auth/me', token: key, payload: { name: 'Outro' } })).statusCode).toBe(403);
  });

  it('leitura não escreve; escrita escreve; finanças só com escopo', async () => {
    t = await app();
    const read = (await createKey(['read'])).key;
    const write = (await createKey(['read', 'write'])).key;
    const fin = (await createKey(['read', 'finance'])).key;

    const denied = await t.req({ method: 'POST', url: '/api/habits', token: read, payload: { templateKey: 'gym' } });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('INSUFFICIENT_SCOPE');
    expect((await t.req({ method: 'POST', url: '/api/habits', token: write, payload: { templateKey: 'gym' } })).statusCode).toBe(201);

    expect((await t.req({ method: 'GET', url: '/api/finance/accounts', token: write })).statusCode).toBe(403);
    expect((await t.req({ method: 'GET', url: '/api/finance/accounts', token: fin })).statusCode).toBe(200);
    // finanças com escopo de leitura não grava
    const acc = await t.req({ method: 'POST', url: '/api/finance/accounts', token: fin, payload: { name: 'Nubank', type: 'checking', initialBalanceCents: 0 } });
    expect(acc.statusCode).toBe(403);
  });

  it('revogada ou expirada deixa de valer; chave inventada dá 401', async () => {
    t = await app();
    const a = await createKey();
    const b = await createKey(['read'], { expiresInDays: 1 });
    expect((await t.req({ method: 'DELETE', url: `/api/integrations/keys/${a.item.id}` })).statusCode).toBe(204);
    expect((await t.req({ method: 'GET', url: '/api/habits', token: a.key })).statusCode).toBe(401);
    expect((await t.req({ method: 'GET', url: '/api/habits', token: b.key })).statusCode).toBe(200);
    t.clock.advance(86_400_000 + 1000);
    expect((await t.req({ method: 'GET', url: '/api/habits', token: b.key })).statusCode).toBe(401);
    expect((await t.req({ method: 'GET', url: '/api/habits', token: `pld_${randomBytes(32).toString('base64url')}` })).statusCode).toBe(401);
    expect((await t.req({ method: 'GET', url: '/api/integrations/keys' })).json()).toHaveLength(0);
  });

  it('outro usuário não revoga nem usa a chave como sua', async () => {
    t = await app();
    const { key, item } = await createKey();
    const other = await t.createOtherUser({ email: 'outro@exemplo.com', name: 'Outro' });
    expect((await t.req({ method: 'DELETE', url: `/api/integrations/keys/${item.id}`, token: other.token })).statusCode).toBe(404);
    const me = (await t.req({ method: 'GET', url: '/api/auth/me', token: key })).json();
    expect(me.email).toBe('davi@example.com');
  });

  it('limite de chaves ativas e validação', async () => {
    t = await app();
    for (let i = 0; i < 10; i++) await createKey();
    const r = await t.req({ method: 'POST', url: '/api/integrations/keys', payload: { name: 'Mais uma' } });
    expect(r.statusCode).toBe(409);
    expect((await t.req({ method: 'POST', url: '/api/integrations/keys', payload: { name: '' } })).statusCode).toBe(400);
    expect((await t.req({ method: 'POST', url: '/api/integrations/keys', payload: { name: 'x', scopes: ['admin'] } })).statusCode).toBe(400);
  });
});

describe('MCP', () => {
  it('sem credencial: 401 apontando os metadados do OAuth', async () => {
    t = await app();
    const r = await rpc(null, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    expect(r.statusCode).toBe(401);
    expect(r.headers['www-authenticate']).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`);
  });

  it('initialize, notificação, ping e lote', async () => {
    t = await app();
    const { key } = await createKey();
    const init = await rpc(key, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } });
    expect(init.statusCode).toBe(200);
    expect(init.json().result.protocolVersion).toBe('2025-06-18');
    expect(init.json().result.capabilities.tools).toBeDefined();
    const unknownVersion = (await rpc(key, { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).json();
    expect(unknownVersion.result.protocolVersion).toBe('2025-11-25');

    expect((await rpc(key, { jsonrpc: '2.0', method: 'notifications/initialized' })).statusCode).toBe(202);
    const batch = (await rpc(key, [{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', id: 'b', method: 'nada' }])).json();
    expect(batch[0]).toEqual({ jsonrpc: '2.0', id: 'a', result: {} });
    expect(batch[1].error.code).toBe(-32601);
    expect((await t.req({ method: 'GET', url: '/api/mcp', token: key })).statusCode).toBe(405);
  });

  it('ferramentas seguem os escopos e nunca incluem o Cofre', async () => {
    t = await app();
    const read = (await createKey(['read'])).key;
    const all = (await createKey(['read', 'write', 'finance'])).key;
    const names = async (k: string) =>
      ((await rpc(k, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json().result.tools as { name: string }[]).map((x) => x.name);

    const r = await names(read);
    expect(r).toContain('get_overview');
    expect(r).toContain('list_agenda');
    expect(r).not.toContain('create_event');
    expect(r).not.toContain('get_finance_summary');
    const a = await names(all);
    expect(a).toContain('create_study_plan');
    expect(a).toContain('get_finance_summary');
    expect(a.some((n) => /vault|senha|password/i.test(n))).toBe(false);
  });

  it('tools/call: lê, escreve com escopo, recusa sem escopo', async () => {
    t = await app();
    const read = (await createKey(['read'])).key;
    const write = (await createKey(['read', 'write'])).key;

    const overview = (await rpc(read, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_overview', arguments: {} } })).json();
    expect(overview.result.isError).toBe(false);
    const data = JSON.parse(overview.result.content[0].text);
    expect(data.now).toBeDefined();
    expect(data.finance).toBeUndefined();

    const blocked = (await rpc(read, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_habit', arguments: { templateKey: 'gym' } } })).json();
    expect(blocked.result.isError).toBe(true);

    const made = (await rpc(write, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_habit', arguments: { templateKey: 'gym' } } })).json();
    expect(made.result.isError).toBe(false);
    expect((await t.req({ method: 'GET', url: '/api/habits' })).json()).toHaveLength(1);

    const unknown = (await rpc(write, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_vault', arguments: {} } })).json();
    expect(unknown.error.code).toBe(-32602);
  });
});

// ------------------------------------------------------------------ OAuth

const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const tokenReq = (o: Record<string, string>) =>
  t.req({ method: 'POST', url: '/api/oauth/token', token: null, headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: form(o) });

async function register(redirect = 'https://claude.ai/api/mcp/auth_callback') {
  const r = await t.req({ method: 'POST', url: '/api/oauth/register', token: null, payload: { client_name: 'Claude', redirect_uris: [redirect] } });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().client_id as string;
}

async function authorize(clientId: string, opts: { scope?: string; scopes?: string[]; redirect?: string; decision?: 'approve' | 'deny' } = {}) {
  const p = pkce();
  const params = {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: opts.redirect ?? 'https://claude.ai/api/mcp/auth_callback',
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
    state: 'xyz',
    resource: `${ORIGIN}/api/mcp`,
    ...(opts.scope ? { scope: opts.scope } : {}),
  };
  const r = await t.req({ method: 'POST', url: '/api/integrations/oauth/authorize', payload: { ...params, decision: opts.decision ?? 'approve', scopes: opts.scopes } });
  expect(r.statusCode, r.body).toBe(200);
  const to = new URL(r.json().redirectTo);
  return { to, code: to.searchParams.get('code') ?? '', verifier: p.verifier, redirect: params.redirect_uri };
}

describe('OAuth do conector', () => {
  it('metadados apontam para este app', async () => {
    t = await app();
    const pr = (await t.req({ method: 'GET', url: '/.well-known/oauth-protected-resource', token: null })).json();
    expect(pr.resource).toBe(`${ORIGIN}/api/mcp`);
    expect(pr.authorization_servers).toEqual([ORIGIN]);
    const as = (await t.req({ method: 'GET', url: '/.well-known/oauth-authorization-server', token: null })).json();
    expect(as).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/api/oauth/token`,
      registration_endpoint: `${ORIGIN}/api/oauth/register`,
      code_challenge_methods_supported: ['S256'],
    });
  });

  it('registro recusa endereço de retorno inseguro', async () => {
    t = await app();
    const r = await t.req({ method: 'POST', url: '/api/oauth/register', token: null, payload: { redirect_uris: ['http://evil.com/cb'] } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('invalid_redirect_uri');
  });

  it('fluxo completo: autoriza, troca o código, usa no MCP, renova e desconecta', async () => {
    t = await app();
    const clientId = await register();

    const info = await t.req({
      method: 'GET',
      url: `/api/integrations/oauth/authorize?${form({ response_type: 'code', client_id: clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: pkce().challenge, code_challenge_method: 'S256' })}`,
    });
    expect(info.statusCode, info.body).toBe(200);
    expect(info.json().client.name).toBe('Claude');
    expect(info.json().redirectHost).toBe('claude.ai');

    const { to, code, verifier, redirect } = await authorize(clientId);
    expect(to.searchParams.get('state')).toBe('xyz');
    expect(to.searchParams.get('iss')).toBe(ORIGIN);

    const wrong = await tokenReq({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: redirect, code_verifier: 'errado'.repeat(8) });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toBe('invalid_grant');

    // o código foi gasto na tentativa errada: autoriza de novo
    const second = await authorize(clientId);
    const ok = await tokenReq({ grant_type: 'authorization_code', code: second.code, client_id: clientId, redirect_uri: redirect, code_verifier: second.verifier });
    expect(ok.statusCode, ok.body).toBe(200);
    const tok = ok.json();
    expect(tok).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'read write' });
    expect(tok.access_token).toMatch(/^pldo_/);
    expect(tok.refresh_token).toMatch(/^pldr_/);
    expect(verifier).not.toBe(second.verifier);

    // reusar o mesmo código falha
    const reuse = await tokenReq({ grant_type: 'authorization_code', code: second.code, client_id: clientId, redirect_uri: redirect, code_verifier: second.verifier });
    expect(reuse.json().error).toBe('invalid_grant');

    // token de acesso vale no MCP; refresh token não vale como Bearer
    expect((await rpc(tok.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(200);
    expect((await rpc(tok.refresh_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(401);

    const apps = (await t.req({ method: 'GET', url: '/api/integrations/apps' })).json();
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ clientId, name: 'Claude', scopes: ['read', 'write'] });

    // renova: novo par; o antigo refresh não vale mais e o reuso derruba o acesso todo
    const ref = (await tokenReq({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: clientId })).json();
    expect(ref.access_token).toMatch(/^pldo_/);
    expect((await rpc(ref.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(200);
    const replay = await tokenReq({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: clientId });
    expect(replay.json().error).toBe('invalid_grant');
    expect((await rpc(ref.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(401);
    expect((await t.req({ method: 'GET', url: '/api/integrations/apps' })).json()).toHaveLength(0);
  });

  it('token de acesso expira em 1 hora; desconectar no app corta o acesso', async () => {
    t = await app();
    const clientId = await register();
    const a = await authorize(clientId);
    const tok = (await tokenReq({ grant_type: 'authorization_code', code: a.code, client_id: clientId, redirect_uri: a.redirect, code_verifier: a.verifier })).json();
    t.clock.advance(3600_000 + 1000);
    expect((await rpc(tok.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(401);
    const ref = (await tokenReq({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: clientId })).json();
    expect((await rpc(ref.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(200);

    expect((await t.req({ method: 'DELETE', url: `/api/integrations/apps/${clientId}` })).statusCode).toBe(204);
    expect((await rpc(ref.access_token, { jsonrpc: '2.0', id: 1, method: 'ping' })).statusCode).toBe(401);
    expect((await tokenReq({ grant_type: 'refresh_token', refresh_token: ref.refresh_token, client_id: clientId })).json().error).toBe('invalid_grant');
  });

  it('o usuário escolhe menos escopos do que o pedido, nunca mais', async () => {
    t = await app();
    const clientId = await register();
    const a = await authorize(clientId, { scope: 'read write', scopes: ['read', 'finance'] });
    const tok = (await tokenReq({ grant_type: 'authorization_code', code: a.code, client_id: clientId, redirect_uri: a.redirect, code_verifier: a.verifier })).json();
    expect(tok.scope).toBe('read');
  });

  it('recusa redireciona com access_denied; retorno não registrado não redireciona', async () => {
    t = await app();
    const clientId = await register();
    const d = await authorize(clientId, { decision: 'deny' });
    expect(d.to.searchParams.get('error')).toBe('access_denied');
    expect(d.code).toBe('');

    const bad = await t.req({
      method: 'POST',
      url: '/api/integrations/oauth/authorize',
      payload: { response_type: 'code', client_id: clientId, redirect_uri: 'https://evil.com/cb', code_challenge: pkce().challenge, code_challenge_method: 'S256', decision: 'approve' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('OAUTH_INVALID_REDIRECT');
  });

  it('loopback do Claude Code aceita outra porta; código expira em 5 minutos', async () => {
    t = await app();
    const clientId = await register('http://localhost/callback');
    const a = await authorize(clientId, { redirect: 'http://localhost:3118/callback' });
    expect(a.to.port).toBe('3118');
    t.clock.advance(5 * 60_000 + 1000);
    const late = await tokenReq({ grant_type: 'authorization_code', code: a.code, client_id: clientId, redirect_uri: a.redirect, code_verifier: a.verifier });
    expect(late.json().error).toBe('invalid_grant');
  });

  it('aprovar só com a sessão do navegador, nunca com chave', async () => {
    t = await app();
    const { key } = await createKey(['read', 'write']);
    const r = await t.req({ method: 'GET', url: '/api/integrations/oauth/authorize?client_id=x', token: key });
    expect(r.statusCode).toBe(403);
  });
});
