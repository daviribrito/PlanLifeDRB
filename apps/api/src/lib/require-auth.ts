/**
 * Hook Fastify que valida o Bearer JWT do Supabase Auth (PL-002).
 *
 * Fluxo:
 * 1. Extrai Bearer token do header Authorization.
 * 2. Verifica assinatura: JWKS remoto (RS256/ES256) ou HS256 se SUPABASE_JWT_SECRET estiver configurado.
 * 3. Valida iss, aud, role, sub (UUID) e exp.
 * 4. Verifica se o app do ambiente (config.dbSchema: 'planlifedrb' ou 'planlifedrb_dev') está em app_metadata.allowed_apps → 403 APP_NOT_LINKED.
 * 5. Carrega perfil de planlifedrb.perfis via adb.asService → 403 se não existir.
 * 6. Popula req.user e req.jwtClaims.
 *
 * Bearer `pld_…`/`pldo_…` é chave de API ou token OAuth (ADR 0010): valida pelo hash no banco, preenche
 * req.apiKey e barra as rotas que chave não alcança (Cofre, IA, gestão de chaves…) e escritas sem escopo.
 */

import type { FastifyRequest } from 'fastify';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload, type KeyLike, type JWTVerifyGetKey } from 'jose';
import type { AppContext } from '../context.js';
import type { JwtClaims } from '../db/types.js';
import { assertKeyAllows, authenticateApiKey, isApiKeyToken } from './api-keys.js';
import { AppError, forbidden, unauthorized } from './errors.js';

export interface RequestUser {
  id: string;
  email: string;
  name: string;
  timezone: string;
  homeLayout: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: RequestUser;
    jwtClaims: JwtClaims;
  }
}

/** Extrai o Bearer token do header Authorization, ou undefined. */
export function bearerToken(req: FastifyRequest): string | undefined {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim() || undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}

function payloadToClaims(payload: JWTPayload): JwtClaims {
  return payload as unknown as JwtClaims;
}

export interface RequireAuthOptions {
  /**
   * JWKS pré-construído para testes (ES256). Quando omitido, o hook cria
   * createRemoteJWKSet a partir de SUPABASE_URL (cache por instância de ctx).
   */
  jwks?: JWTVerifyGetKey;
}

/** Cache do JWKS por supabaseUrl (módulo-level, compartilhado pela instância do processo). */
const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/** Valida o access token (JWT) do Supabase e devolve as claims. Qualquer falha vira 401. */
async function verifySupabaseJwt(ctx: AppContext, token: string, opts?: RequireAuthOptions): Promise<JwtClaims> {
  try {
    const { supabaseUrl, supabaseJwtSecret } = ctx.config;
    let payload: JWTPayload;

    // A integração Vercel↔Supabase define SUPABASE_JWT_SECRET mesmo com chaves assimétricas: decide pelo alg do token.
    if (supabaseJwtSecret && decodeProtectedHeader(token).alg === 'HS256') {
      // HS256 — usado em testes ou instâncias legadas
      const { createSecretKey } = await import('node:crypto');
      const key = createSecretKey(Buffer.from(supabaseJwtSecret, 'utf-8'));
      const result = await jwtVerify(token, key as KeyLike, { algorithms: ['HS256'] });
      payload = result.payload;
    } else {
      // JWKS (RS256/ES256) — caminho padrão em produção
      let jwks = opts?.jwks;
      if (!jwks) {
        if (!supabaseUrl) throw new Error('SUPABASE_URL não configurada');
        if (!jwksCache.has(supabaseUrl)) {
          jwksCache.set(supabaseUrl, createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`)));
        }
        jwks = jwksCache.get(supabaseUrl)!;
      }
      const result = await jwtVerify(token, jwks);
      payload = result.payload;
    }

    // Validação de claims obrigatórias
    if (payload.iss && supabaseUrl && payload.iss !== `${supabaseUrl}/auth/v1`) throw unauthorized();
    if (payload.aud) {
      const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
      if (!aud.includes('authenticated')) throw unauthorized();
    }
    if ((payload as Record<string, unknown>).role !== 'authenticated') throw unauthorized();
    if (typeof payload.sub !== 'string' || !isUuid(payload.sub)) throw unauthorized();

    return payloadToClaims(payload);
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw unauthorized();
  }
}

/**
 * Cria o hook `requireAuth` para ser usado em `scope.addHook('onRequest', requireAuth(ctx))`.
 * Aceita opts.jwks nos testes para injetar o JWKS sem rede.
 */
export function requireAuth(ctx: AppContext, opts?: RequireAuthOptions) {
  return async (req: FastifyRequest): Promise<void> => {
    const token = bearerToken(req);
    if (!token) throw unauthorized();
    req.apiKey = null;

    let claims: JwtClaims;
    if (isApiKeyToken(token)) {
      const auth = await authenticateApiKey(ctx, token);
      if (!auth) throw unauthorized('Chave de API inválida, expirada ou revogada');
      req.apiKey = auth.key;
      claims = auth.claims;
      assertKeyAllows(auth.key, req.method, req.url);
    } else {
      claims = await verifySupabaseJwt(ctx, token, opts);
    }

    // Verifica vínculo com o app deste ambiente (o slug no ecossistema é o nome do schema, ADR 0007)
    const allowedApps = (claims.app_metadata?.allowed_apps ?? []) as string[];
    if (!allowedApps.includes(ctx.config.dbSchema)) {
      throw new AppError(403, 'APP_NOT_LINKED', 'Conta não vinculada ao PlanLifeDRB');
    }

    // Carrega perfil
    const perfil = await ctx.adb.asService((db) =>
      db.get<{ nome: string; fuso_horario: string; layout_inicio: string | null }>(
        `SELECT nome, fuso_horario, layout_inicio FROM planlifedrb.perfis WHERE user_id = $1 AND ativo = true`,
        [claims.sub],
      ),
    );
    if (!perfil) throw forbidden('Perfil não encontrado');

    req.user = {
      id: claims.sub,
      email: typeof claims.email === 'string' ? claims.email : '',
      name: perfil.nome,
      timezone: perfil.fuso_horario,
      homeLayout: perfil.layout_inicio ?? null,
    };
    req.jwtClaims = claims;
  };
}
