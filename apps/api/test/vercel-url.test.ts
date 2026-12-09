import { afterEach, describe, expect, it } from 'vitest';
import { stripRewritePathParam } from '../src/lib/vercel-url.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

describe('stripRewritePathParam (rewrite /api/:path* da Vercel)', () => {
  it('tira só o `path` injetado e mantém o resto', () => {
    expect(stripRewritePathParam('/api/habits/weekly?weeks=12&path=habits%2Fweekly')).toBe('/api/habits/weekly?weeks=12');
    expect(stripRewritePathParam('/api/habits/weekly?path=habits/weekly&weeks=12')).toBe('/api/habits/weekly?weeks=12');
    expect(stripRewritePathParam('/api/habits?path=habits')).toBe('/api/habits');
    expect(stripRewritePathParam('/api/habits?archived=true')).toBe('/api/habits?archived=true');
    expect(stripRewritePathParam('/api/health')).toBe('/api/health');
    expect(stripRewritePathParam(undefined)).toBeUndefined();
  });

  it('com o `path` injetado a query estrita dá 400; sem ele, 200', async () => {
    t = await createTestApp();
    const raw = '/api/habits/weekly?weeks=12&path=habits%2Fweekly';
    expect((await t.req({ method: 'GET', url: raw })).statusCode).toBe(400);
    const ok = await t.req({ method: 'GET', url: stripRewritePathParam(raw)! });
    expect(ok.statusCode).toBe(200);
    const times = await t.req({ method: 'GET', url: stripRewritePathParam('/api/habits/checkin-times?from=2026-09-11&to=2026-12-09&path=habits%2Fcheckin-times')! });
    expect(times.statusCode).toBe(200);
  });
});
