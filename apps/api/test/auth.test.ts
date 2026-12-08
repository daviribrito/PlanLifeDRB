import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

describe('auth', () => {
  it('registra o primeiro usuário e bloqueia cadastros seguintes (modo first-user)', async () => {
    t = await createTestApp();
    const status = await t.req({ method: 'GET', url: '/api/auth/status', token: null });
    expect(status.json()).toEqual({ registrationOpen: false, hasUsers: true });

    const res = await t.req({
      method: 'POST',
      url: '/api/auth/register',
      token: null,
      payload: { email: 'outro@example.com', name: 'Outro', password: 'senha-forte-123' },
    });
    expect(res.statusCode).toBe(403);
  });

  it.each([
    ['first-user', false, true],
    ['first-user', true, false],
    ['open', false, true],
    ['open', true, true],
    ['closed', false, false],
    ['closed', true, false],
  ] as const)('status público: cadastro %s, com usuário %s → só dois booleanos (BUG-QA-H3)', async (registration, hasUsers, registrationOpen) => {
    t = await createTestApp({ register: false, config: { registration: 'open' } });
    if (hasUsers) {
      for (const email of ['a@example.com', 'b@example.com']) {
        await t.req({ method: 'POST', url: '/api/auth/register', token: null, payload: { email, name: 'A', password: 'senha-forte-123' } });
      }
    }
    t.ctx.config.registration = registration;
    const r = await t.req({ method: 'GET', url: '/api/auth/status', token: null });
    expect(r.json()).toEqual({ registrationOpen, hasUsers });
  });

  it('valida dados do cadastro', async () => {
    t = await createTestApp({ register: false });
    const res = await t.req({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'invalido', name: '', password: '123' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('faz login, acessa /me e logout invalida o token', async () => {
    t = await createTestApp();
    const login = await t.req({
      method: 'POST',
      url: '/api/auth/login',
      token: null,
      payload: { email: 'DAVI@example.com', password: 'senha-forte-123' },
    });
    expect(login.statusCode).toBe(200);
    const token = login.json().token as string;

    const me = await t.req({ method: 'GET', url: '/api/auth/me', token });
    expect(me.json()).toMatchObject({ email: 'davi@example.com', timezone: 'America/Sao_Paulo' });

    expect((await t.req({ method: 'POST', url: '/api/auth/logout', token })).statusCode).toBe(204);
    expect((await t.req({ method: 'GET', url: '/api/auth/me', token })).statusCode).toBe(401);
  });

  it('rejeita requisições sem token e senha errada', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/auth/me', token: null })).statusCode).toBe(401);
    const bad = await t.req({
      method: 'POST',
      url: '/api/auth/login',
      token: null,
      payload: { email: 'davi@example.com', password: 'errada' },
    });
    expect(bad.statusCode).toBe(401);
  });

  it('limita tentativas de login', async () => {
    t = await createTestApp();
    const attempt = () =>
      t.req({ method: 'POST', url: '/api/auth/login', token: null, payload: { email: 'davi@example.com', password: 'errada' } });
    for (let i = 0; i < 5; i++) expect((await attempt()).statusCode).toBe(401);
    expect((await attempt()).statusCode).toBe(429);
    t.clock.advance(16 * 60_000);
    expect((await attempt()).statusCode).toBe(401);
  });

  it('expira sessões após o TTL', async () => {
    t = await createTestApp();
    t.clock.advance(31 * 86_400_000);
    expect((await t.req({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(401);
  });

  it('atualiza perfil e troca senha revogando outras sessões', async () => {
    t = await createTestApp();
    const upd = await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { name: 'Davi R.', timezone: 'Europe/Lisbon' } });
    expect(upd.json()).toMatchObject({ name: 'Davi R.', timezone: 'Europe/Lisbon' });
    expect((await t.req({ method: 'PATCH', url: '/api/auth/me', payload: { timezone: 'Marte/Base' } })).statusCode).toBe(400);

    const other = await t.req({
      method: 'POST',
      url: '/api/auth/login',
      token: null,
      payload: { email: 'davi@example.com', password: 'senha-forte-123' },
    });
    const otherToken = other.json().token as string;

    const pw = await t.req({
      method: 'POST',
      url: '/api/auth/password',
      payload: { currentPassword: 'senha-forte-123', newPassword: 'nova-senha-456' },
    });
    expect(pw.statusCode).toBe(204);
    expect((await t.req({ method: 'GET', url: '/api/auth/me', token: otherToken })).statusCode).toBe(401);
    expect((await t.req({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(200);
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

    // Outra "máquina" (nova sessão) vê o mesmo layout — inclusive no retorno do login.
    const login = await t.req({
      method: 'POST',
      url: '/api/auth/login',
      token: null,
      payload: { email: 'davi@example.com', password: 'senha-forte-123' },
    });
    expect(login.json().user.homeLayout).toBe('1:A0B5C1D4');
    expect((await me(login.json().token)).json().homeLayout).toBe('1:A0B5C1D4');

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
    t = await createTestApp({ config: { registration: 'open' } });
    const other = await t.req({
      method: 'POST',
      url: '/api/auth/register',
      token: null,
      payload: { email: 'b@example.com', name: 'B', password: 'senha-forte-123' },
    });
    const tokenB = other.json().token as string;
    expect(other.json().user.homeLayout).toBeNull();

    await patch({ homeLayout: '1:A0B5' });
    await patch({ homeLayout: '1:Cf' }, tokenB);
    expect((await me()).json().homeLayout).toBe('1:A0B5');
    expect((await me(tokenB)).json().homeLayout).toBe('1:Cf');

    await patch({ homeLayout: null }, tokenB);
    expect((await me()).json().homeLayout).toBe('1:A0B5');
  });
});
