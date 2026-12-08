import { afterEach, describe, expect, it } from 'vitest';
import type { JwtClaims } from '../src/db/types.js';
import { createTestApp, signTestToken, TEST_JWT_SECRET, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

describe('GET /api/auth/status', () => {
  it('resposta pública sem autenticação', async () => {
    t = await createTestApp({ register: false });
    const r = await t.req({ method: 'GET', url: '/api/auth/status', token: null });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'ok' });
  });
});

describe('requireAuth — rejeições', () => {
  it('sem token → 401 UNAUTHORIZED', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/auth/me', token: null })).statusCode).toBe(401);
  });

  it('token expirado → 401', async () => {
    t = await createTestApp();
    const claims: JwtClaims = { sub: t.userId, email: 'davi@example.com', app_metadata: { allowed_apps: ['planlifedrb'] } };
    const expired = await signTestToken(claims, '-1s'); // já expirou
    expect((await t.req({ method: 'GET', url: '/api/auth/me', token: expired })).statusCode).toBe(401);
  });

  it('alg:none não é aceito → 401', async () => {
    t = await createTestApp();
    // JWT com alg:none forjado manualmente (não assina com HS256)
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: t.userId, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    const fakeJwt = `${header}.${payload}.`;
    expect((await t.req({ method: 'GET', url: '/api/auth/me', token: fakeJwt })).statusCode).toBe(401);
  });

  it('sem planlifedrb em allowed_apps → 403 APP_NOT_LINKED', async () => {
    t = await createTestApp({ register: false });
    const claims: JwtClaims = {
      sub: crypto.randomUUID(),
      email: 'stranger@example.com',
      app_metadata: { allowed_apps: [] },
    };
    const token = await signTestToken(claims);
    const r = await t.req({ method: 'GET', url: '/api/auth/me', token });
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('APP_NOT_LINKED');
  });

  it('planlifedrb em allowed_apps mas sem perfil → 403', async () => {
    t = await createTestApp({ register: false });
    const claims: JwtClaims = {
      sub: crypto.randomUUID(),
      email: 'noperfil@example.com',
      app_metadata: { allowed_apps: ['planlifedrb'] },
    };
    const token = await signTestToken(claims);
    const r = await t.req({ method: 'GET', url: '/api/auth/me', token });
    expect(r.statusCode).toBe(403);
  });
});

describe('GET /api/auth/me', () => {
  it('retorna dados do perfil autenticado', async () => {
    t = await createTestApp();
    const r = await t.req({ method: 'GET', url: '/api/auth/me' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      id: t.userId,
      email: 'davi@example.com',
      name: 'Davi',
      timezone: 'America/Sao_Paulo',
      homeLayout: null,
    });
  });
});

describe('PATCH /api/auth/me', () => {
  it('atualiza nome e fuso horário', async () => {
    t = await createTestApp();
    const r = await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { name: 'Davi R.', timezone: 'Europe/Lisbon' } });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ name: 'Davi R.', timezone: 'Europe/Lisbon' });
    // GET /me reflete a mudança
    const me = await t.req({ method: 'GET', url: '/api/auth/me' });
    expect(me.json()).toMatchObject({ name: 'Davi R.', timezone: 'Europe/Lisbon' });
  });

  it('fuso inválido → 400', async () => {
    t = await createTestApp();
    const r = await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { timezone: 'Marte/Base' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('VALIDATION_ERROR');
  });
});

describe('auth — layout da tela de Início (homeLayout)', () => {
  const me = (token?: string) => t.req({ method: 'GET', url: '/api/auth/me', ...(token ? { token } : {}) });
  const patch = (payload: unknown, token?: string) =>
    t.req({ method: 'PATCH', url: '/api/auth/me', payload: payload as object, ...(token ? { token } : {}) });

  it('começa em null (layout padrão), salva, lê de volta e volta para null', async () => {
    t = await createTestApp();
    expect((await me()).json().homeLayout).toBeNull();

    const saved = await patch({ homeLayout: '1:A0B5C1D4' });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ homeLayout: '1:A0B5C1D4', name: 'Davi' });
    expect((await me()).json().homeLayout).toBe('1:A0B5C1D4');

    // Nova sessão do mesmo usuário vê o mesmo layout
    const claims: JwtClaims = { sub: t.userId, email: 'davi@example.com', app_metadata: { allowed_apps: ['planlifedrb'] } };
    const newToken = await signTestToken(claims);
    expect((await me(newToken)).json().homeLayout).toBe('1:A0B5C1D4');

    expect((await patch({ homeLayout: '1:' })).json().homeLayout).toBe('1:'); // tudo oculto ≠ padrão
    expect((await patch({ homeLayout: null })).json().homeLayout).toBeNull();
    expect((await me()).json().homeLayout).toBeNull();
  });

  it('PATCH sem homeLayout não mexe no layout, e homeLayout sozinho não mexe no resto', async () => {
    t = await createTestApp();
    await patch({ homeLayout: '1:Z3' });
    expect((await patch({ name: 'Davi R.' })).json()).toMatchObject({ name: 'Davi R.', homeLayout: '1:Z3' });
    expect((await patch({ homeLayout: '1:A0' })).json()).toMatchObject({ name: 'Davi R.', timezone: 'America/Sao_Paulo', homeLayout: '1:A0' });
  });

  it('layout inválido → 400 VALIDATION_ERROR e nada é gravado', async () => {
    t = await createTestApp();
    await patch({ homeLayout: '1:A0' });
    for (const bad of ['2:A0', '1:A0A5', '1:A0BF', '1:A0B', '1:a0', `1:${'A0'.repeat(27)}`, '', 42, ['1:A0']]) {
      const res = await patch({ homeLayout: bad });
      expect(res.statusCode, JSON.stringify(bad)).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
      expect(res.json().error.details[0].path).toBe('homeLayout');
    }
    expect((await me()).json().homeLayout).toBe('1:A0');
  });

  it('isolamento: o layout de um usuário não afeta o de outro', async () => {
    t = await createTestApp();
    const { token: tokenB } = await t.createOtherUser({ email: 'b@example.com', name: 'B' });
    expect((await me(tokenB)).json().homeLayout).toBeNull();

    await patch({ homeLayout: '1:A0B5' });
    await patch({ homeLayout: '1:Cf' }, tokenB);
    expect((await me()).json().homeLayout).toBe('1:A0B5');
    expect((await me(tokenB)).json().homeLayout).toBe('1:Cf');

    await patch({ homeLayout: null }, tokenB);
    expect((await me()).json().homeLayout).toBe('1:A0B5');
  });
});
