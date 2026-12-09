import { afterEach, describe, expect, it } from 'vitest';
import { clientIp, ipBucket, RateLimiter } from '../src/lib/rate-limit.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

const limits = (o: { ip?: number; user?: number; ai?: number }) => ({
  config: { rateLimitIpPerMin: o.ip ?? 100_000, rateLimitUserPerMin: o.user ?? 100_000, rateLimitAiPerMin: o.ai ?? 100_000 },
});

describe('limite por usuário (rotas logadas)', () => {
  it('passa do limite → 429 com Retry-After; na janela seguinte libera', async () => {
    t = await createTestApp(limits({ user: 3 }));
    for (let i = 0; i < 3; i++) expect((await t.req({ method: 'GET', url: '/api/habits' })).statusCode).toBe(200);
    const blocked = await t.req({ method: 'GET', url: '/api/habits' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('TOO_MANY_REQUESTS');
    expect(blocked.json().error.message).toMatch(/Aguarde \d+ s/);
    const retry = Number(blocked.headers['retry-after']);
    expect(retry).toBeGreaterThanOrEqual(1);
    expect(retry).toBeLessThanOrEqual(60);

    t.clock.advance(retry * 1000);
    expect((await t.req({ method: 'GET', url: '/api/habits' })).statusCode).toBe(200);
  });

  it('cada usuário tem o próprio balde', async () => {
    t = await createTestApp(limits({ user: 2 }));
    await t.req({ method: 'GET', url: '/api/habits' });
    await t.req({ method: 'GET', url: '/api/habits' });
    expect((await t.req({ method: 'GET', url: '/api/habits' })).statusCode).toBe(429);
    const other = await t.createOtherUser({ email: 'outro@exemplo.com', name: 'Outro' });
    expect((await t.req({ method: 'GET', url: '/api/habits', token: other.token })).statusCode).toBe(200);
  });

  it('sem token continua 401 (não conta no balde de ninguém)', async () => {
    t = await createTestApp(limits({ user: 1 }));
    for (let i = 0; i < 3; i++) expect((await t.req({ method: 'GET', url: '/api/habits', token: null })).statusCode).toBe(401);
    expect((await t.req({ method: 'GET', url: '/api/habits' })).statusCode).toBe(200);
  });

  it('0 desliga o limite', async () => {
    t = await createTestApp(limits({ user: 0 }));
    for (let i = 0; i < 5; i++) expect((await t.req({ method: 'GET', url: '/api/habits' })).statusCode).toBe(200);
  });
});

describe('limite da IA', () => {
  it('chat tem limite próprio, mais baixo, sem travar o resto do app', async () => {
    t = await createTestApp(limits({ ai: 2 }));
    for (let i = 0; i < 2; i++) expect((await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'oi' } })).statusCode).not.toBe(429);
    const blocked = await t.req({ method: 'POST', url: '/api/ai/chat', payload: { message: 'oi' } });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.message).toContain('assistente');
    expect((await t.req({ method: 'GET', url: '/api/ai/settings' })).statusCode).toBe(200);
  });
});

describe('limite por IP (rotas públicas)', () => {
  it('health e /auth/status por IP; IPs diferentes não se somam', async () => {
    t = await createTestApp(limits({ ip: 2 }));
    const from = (ip: string, url = '/api/health') => t.req({ method: 'GET', url, token: null, headers: { 'x-real-ip': ip } });
    expect((await from('203.0.113.1')).statusCode).toBe(200);
    expect((await from('203.0.113.1', '/api/auth/status')).statusCode).toBe(200);
    const blocked = await from('203.0.113.1');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect((await from('203.0.113.2')).statusCode).toBe(200);
  });

  it('não grava o IP em claro', async () => {
    t = await createTestApp(limits({ ip: 5 }));
    await t.req({ method: 'GET', url: '/api/health', token: null, headers: { 'x-real-ip': '198.51.100.7' } });
    const rows = await t.ctx.adb.asService((db) => db.all<{ bucket: string }>('SELECT bucket FROM planlifedrb.rate_limits', []));
    expect(rows.length).toBe(1);
    expect(rows[0]!.bucket).toMatch(/^ip:[0-9a-f]{32}$/);
    expect(JSON.stringify(rows)).not.toContain('198.51.100.7');
  });

  it('clientIp: x-real-ip, depois 1º do x-forwarded-for, depois a conexão', () => {
    const req = (headers: Record<string, string>) => ({ headers, ip: '10.0.0.1' }) as never;
    expect(clientIp(req({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }))).toBe('1.1.1.1');
    expect(clientIp(req({ 'x-forwarded-for': '2.2.2.2, 3.3.3.3' }))).toBe('2.2.2.2');
    expect(clientIp(req({}))).toBe('10.0.0.1');
    expect(ipBucket('1.1.1.1', 'a')).not.toBe(ipBucket('1.1.1.1', 'b'));
  });
});

describe('RateLimiter', () => {
  it('falha aberta: sem a tabela (deploy antes da migration) a requisição segue', async () => {
    t = await createTestApp(limits({ user: 1 }));
    await t.ctx.adb.asService((db) => db.run('DROP TABLE planlifedrb.rate_limits', []));
    for (let i = 0; i < 3; i++) expect((await t.req({ method: 'GET', url: '/api/habits' })).statusCode).toBe(200);
  });

  it('limpeza apaga só baldes parados há mais de 10 min', async () => {
    t = await createTestApp();
    const limiter = new RateLimiter(t.ctx, () => 1);
    await limiter.hit('u:velho', 10);
    t.clock.advance(11 * 60_000);
    await limiter.hit('u:novo', 10);
    expect(await limiter.cleanup()).toBe(1);
    const rows = await t.ctx.adb.asService((db) => db.all<{ bucket: string }>('SELECT bucket FROM planlifedrb.rate_limits ORDER BY bucket', []));
    expect(rows.map((r) => r.bucket)).toEqual(['u:novo']);
  });

  it('usuário logado não lê nem grava a tabela (só a service role)', async () => {
    t = await createTestApp();
    const claims = { sub: t.userId, app_metadata: { allowed_apps: ['planlifedrb'] } };
    await expect(t.ctx.adb.asUser(claims, (db) => db.all('SELECT * FROM planlifedrb.rate_limits', []))).rejects.toThrow();
    await expect(
      t.ctx.adb.asUser(claims, (db) => db.run("INSERT INTO planlifedrb.rate_limits (bucket, window_start) VALUES ('x', now())", [])),
    ).rejects.toThrow();
  });
});
