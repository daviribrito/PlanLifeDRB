import { randomUUID } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import type { AppContext } from '../src/context.js';
import { requireAuth } from '../src/lib/require-auth.js';
import { signTestToken, TEST_JWT_SECRET } from './helpers.js';

const perfil = { nome: 'Davi', fuso_horario: 'America/Sao_Paulo', layout_inicio: null };
const ctx = {
  config: { supabaseUrl: '', supabaseJwtSecret: TEST_JWT_SECRET, dbSchema: 'planlifedrb' },
  adb: { asService: async (fn: (db: unknown) => unknown) => fn({ get: async () => perfil }) },
} as unknown as AppContext;

const claims = (sub: string) => ({ sub, email: 'davi@example.com', app_metadata: { allowed_apps: ['planlifedrb'] } });
const reqWith = (token: string) => ({ headers: { authorization: `Bearer ${token}` } }) as unknown as FastifyRequest;

describe('requireAuth com SUPABASE_JWT_SECRET definido', () => {
  it('aceita token ES256 via JWKS (chaves assimétricas do Supabase)', async () => {
    const { privateKey, publicKey } = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' };
    const sub = randomUUID();
    const token = await new SignJWT({ ...claims(sub), role: 'authenticated', aud: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(privateKey);
    const req = reqWith(token);
    await requireAuth(ctx, { jwks: createLocalJWKSet({ keys: [jwk] }) })(req);
    expect(req.user.id).toBe(sub);
  });

  it('continua aceitando token HS256 assinado com o segredo', async () => {
    const sub = randomUUID();
    const req = reqWith(await signTestToken(claims(sub)));
    await requireAuth(ctx)(req);
    expect(req.user.id).toBe(sub);
  });

  it('recusa token malformado com 401', async () => {
    await expect(requireAuth(ctx)(reqWith('nao-e-jwt'))).rejects.toMatchObject({ statusCode: 401 });
  });
});
