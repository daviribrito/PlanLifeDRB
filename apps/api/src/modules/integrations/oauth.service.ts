/**
 * Servidor OAuth 2.1 mínimo para o conector MCP (ADR 0010).
 *
 * - Registro dinâmico de clientes (RFC 7591), clientes públicos (sem segredo), PKCE S256 obrigatório.
 * - O usuário aprova no app (tela /oauth/authorize), logado com a sessão normal do Supabase.
 * - Código de autorização: uso único, 5 minutos. Token de acesso: `pldo_…`, 1 hora, guardado em api_keys.
 * - Refresh token: `pldr_…`, 30 dias, trocado a cada uso. Reuso de um refresh já trocado revoga o acesso
 *   inteiro daquele app (sinal de token vazado).
 * Tudo é guardado só como SHA-256.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import {
  newSecret,
  normalizeScopes,
  OAUTH_ACCESS_PREFIX,
  OAUTH_REFRESH_PREFIX,
  parseScopeParam,
  SCOPE_LABELS,
  type Scope,
} from '../../lib/api-keys.js';
import { randomToken, safeEqual, sha256 } from '../../lib/crypto.js';
import { AppError, parse } from '../../lib/errors.js';
import { revokeOauthGrant } from './api-keys.service.js';

export const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_S = 60 * 60;
export const REFRESH_TTL_MS = 30 * 86_400_000;
export const MCP_PATH = '/api/mcp';

/** Erro no formato do OAuth (`{ error, error_description }`), não no formato padrão da API. */
export class OAuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: string,
    public readonly description: string,
  ) {
    super(description);
    this.name = 'OAuthError';
  }
  body() {
    return { error: this.error, error_description: this.description };
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** URI de retorno aceitável: https, ou http só em loopback. Sem fragmento. */
export function isValidRedirectUri(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.hash || u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && LOOPBACK.has(u.hostname);
}

/** Igual ao registrado; em loopback a porta pode variar (RFC 8252 §7.3). */
export function redirectMatches(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  try {
    const a = new URL(registered);
    const b = new URL(requested);
    return (
      a.protocol === 'http:' &&
      b.protocol === 'http:' &&
      LOOPBACK.has(a.hostname) &&
      a.hostname === b.hostname &&
      a.pathname === b.pathname &&
      a.search === b.search
    );
  } catch {
    return false;
  }
}

export function pkceS256(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

const registerSchema = z
  .object({
    redirect_uris: z.array(z.string().max(500)).min(1).max(10),
    client_name: z.string().trim().max(120).optional(),
  })
  .passthrough();

/** Parâmetros que chegam na tela de autorização (vindos da URL que o cliente montou). */
const authorizeSchema = z.object({
  response_type: z.string(),
  client_id: z.string().min(1).max(100),
  redirect_uri: z.string().max(500),
  code_challenge: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/, 'code_challenge inválido'),
  code_challenge_method: z.string(),
  scope: z.string().max(200).optional(),
  state: z.string().max(1000).optional(),
  resource: z.string().max(500).optional(),
});
export type AuthorizeParams = z.infer<typeof authorizeSchema>;

const decisionSchema = authorizeSchema.extend({
  decision: z.enum(['approve', 'deny']),
  /** Escopos que o usuário marcou na tela; precisam estar entre os pedidos. */
  scopes: z.array(z.string()).optional(),
});

export interface AuthorizeInfo {
  client: { id: string; name: string };
  redirectHost: string;
  scopes: { id: Scope; label: string }[];
}

interface ClientRow {
  client_id: string;
  client_name: string;
  redirect_uris: string[];
}

export class OAuthService {
  constructor(private readonly ctx: AppContext) {}

  private now() {
    return this.ctx.clock.now();
  }

  /** Metadados do recurso protegido (RFC 9728). */
  protectedResourceMetadata(origin: string) {
    return {
      resource: `${origin}${MCP_PATH}`,
      authorization_servers: [origin],
      scopes_supported: ['read', 'write', 'finance'],
      bearer_methods_supported: ['header'],
      resource_name: 'PlanLifeDRB',
    };
  }

  /** Metadados do servidor de autorização (RFC 8414). */
  authorizationServerMetadata(origin: string) {
    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['read', 'write', 'finance'],
    };
  }

  /** Registro dinâmico de cliente (RFC 7591). Sempre cliente público. */
  async register(body: unknown) {
    const r = registerSchema.safeParse(body);
    if (!r.success) throw new OAuthError(400, 'invalid_client_metadata', 'redirect_uris é obrigatório (1 a 10 endereços)');
    const uris = r.data.redirect_uris;
    const bad = uris.find((u) => !isValidRedirectUri(u));
    if (bad) throw new OAuthError(400, 'invalid_redirect_uri', 'redirect_uris aceita só https ou http em localhost/127.0.0.1');
    const clientId = `pldc_${randomToken(16)}`;
    const name = r.data.client_name || 'App sem nome';
    const now = this.now();
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES ($1, $2, $3, $4)`,
        [clientId, name, uris, now.toISOString()],
      ),
    );
    return {
      client_id: clientId,
      client_id_issued_at: Math.floor(now.getTime() / 1000),
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  private async client(clientId: string): Promise<ClientRow | undefined> {
    return this.ctx.adb.asService((db) =>
      db.get<ClientRow>(`SELECT client_id, client_name, redirect_uris FROM planlifedrb.oauth_clients WHERE client_id = $1`, [clientId]),
    );
  }

  /**
   * Confere o pedido de autorização. Erros aqui são mostrados na tela (400), nunca redirecionados:
   * sem cliente e endereço de retorno conferidos, redirecionar abriria um redirecionamento aberto.
   */
  async validateAuthorize(raw: unknown, origin: string): Promise<{ params: AuthorizeParams; client: ClientRow; scopes: Scope[] }> {
    const r = authorizeSchema.safeParse(raw);
    if (!r.success) throw new AppError(400, 'OAUTH_INVALID_REQUEST', 'Pedido de autorização incompleto ou inválido');
    const params = r.data;
    if (params.response_type !== 'code') throw new AppError(400, 'OAUTH_INVALID_REQUEST', 'response_type deve ser "code"');
    if (params.code_challenge_method !== 'S256') throw new AppError(400, 'OAUTH_INVALID_REQUEST', 'PKCE S256 é obrigatório');
    const client = await this.client(params.client_id);
    if (!client) throw new AppError(400, 'OAUTH_INVALID_CLIENT', 'App não registrado');
    if (!client.redirect_uris.some((u) => redirectMatches(u, params.redirect_uri))) {
      throw new AppError(400, 'OAUTH_INVALID_REDIRECT', 'Endereço de retorno não registrado para este app');
    }
    if (params.resource && params.resource.replace(/\/+$/, '') !== `${origin}${MCP_PATH}`) {
      throw new AppError(400, 'OAUTH_INVALID_TARGET', 'Recurso pedido não é o MCP deste PlanLife');
    }
    return { params, client, scopes: parseScopeParam(params.scope) };
  }

  async authorizeInfo(raw: unknown, origin: string): Promise<AuthorizeInfo> {
    const { params, client, scopes } = await this.validateAuthorize(raw, origin);
    return {
      client: { id: client.client_id, name: client.client_name },
      redirectHost: new URL(params.redirect_uri).host,
      scopes: scopes.map((s) => ({ id: s, label: SCOPE_LABELS[s] })),
    };
  }

  /** Usuário aprovou ou recusou na tela. Devolve para onde o navegador deve ir. */
  async decide(userId: string, body: unknown, origin: string): Promise<{ redirectTo: string }> {
    const input = parse(decisionSchema, body);
    const { params, scopes: requested } = await this.validateAuthorize(input, origin);
    const url = new URL(params.redirect_uri);
    if (params.state !== undefined) url.searchParams.set('state', params.state);
    url.searchParams.set('iss', origin);

    if (input.decision === 'deny') {
      url.searchParams.set('error', 'access_denied');
      return { redirectTo: url.toString() };
    }

    // O usuário pode tirar escopos, nunca acrescentar além do pedido
    const chosen = input.scopes ? normalizeScopes(input.scopes).filter((s) => requested.includes(s)) : requested;
    const scopes = normalizeScopes(chosen);
    const code = randomToken(32);
    const now = this.now();
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scopes, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [sha256(code), params.client_id, userId, params.redirect_uri, params.code_challenge, scopes,
          new Date(now.getTime() + CODE_TTL_MS).toISOString(), now.toISOString()],
      ),
    );
    url.searchParams.set('code', code);
    return { redirectTo: url.toString() };
  }

  /** Endpoint de token (form-urlencoded). */
  async token(body: Record<string, unknown>) {
    const grant = body.grant_type;
    if (grant === 'authorization_code') return this.exchangeCode(body);
    if (grant === 'refresh_token') return this.refresh(body);
    throw new OAuthError(400, 'unsupported_grant_type', 'grant_type deve ser authorization_code ou refresh_token');
  }

  private str(body: Record<string, unknown>, key: string): string {
    const v = body[key];
    if (typeof v !== 'string' || !v || v.length > 1000) throw new OAuthError(400, 'invalid_request', `${key} é obrigatório`);
    return v;
  }

  private async exchangeCode(body: Record<string, unknown>) {
    const code = this.str(body, 'code');
    const clientId = this.str(body, 'client_id');
    const redirectUri = this.str(body, 'redirect_uri');
    const verifier = this.str(body, 'code_verifier');
    const now = this.now();

    const row = await this.ctx.adb.asService(async (db) => {
      // Marca como usado na mesma instrução: duas trocas simultâneas do mesmo código, só uma vence.
      return db.get<{ client_id: string; user_id: string; redirect_uri: string; code_challenge: string; scopes: string[]; expires_at: string }>(
        `UPDATE planlifedrb.oauth_codes SET used_at = $2
          WHERE code_hash = $1 AND used_at IS NULL
          RETURNING client_id, user_id, redirect_uri, code_challenge, scopes, expires_at`,
        [sha256(code), now.toISOString()],
      );
    });
    if (!row) throw new OAuthError(400, 'invalid_grant', 'Código inválido ou já usado');
    if (new Date(row.expires_at).getTime() <= now.getTime()) throw new OAuthError(400, 'invalid_grant', 'Código expirado');
    if (row.client_id !== clientId) throw new OAuthError(400, 'invalid_grant', 'Código de outro app');
    if (row.redirect_uri !== redirectUri) throw new OAuthError(400, 'invalid_grant', 'redirect_uri diferente do usado na autorização');
    if (!safeEqual(pkceS256(verifier), row.code_challenge)) throw new OAuthError(400, 'invalid_grant', 'code_verifier não confere');

    return this.issue(row.user_id, row.client_id, normalizeScopes(row.scopes));
  }

  private async refresh(body: Record<string, unknown>) {
    const token = this.str(body, 'refresh_token');
    const clientId = this.str(body, 'client_id');
    if (!token.startsWith(OAUTH_REFRESH_PREFIX)) throw new OAuthError(400, 'invalid_grant', 'Refresh token inválido');
    const now = this.now();
    const row = await this.ctx.adb.asService((db) =>
      db.get<{ client_id: string; user_id: string; scopes: string[]; expires_at: string; revoked_at: string | null }>(
        `SELECT client_id, user_id, scopes, expires_at, revoked_at FROM planlifedrb.oauth_refresh_tokens WHERE token_hash = $1`,
        [sha256(token)],
      ),
    );
    if (!row || row.client_id !== clientId) throw new OAuthError(400, 'invalid_grant', 'Refresh token inválido');
    if (row.revoked_at) {
      // Reuso de um refresh já trocado: alguém tem uma cópia. Corta o acesso inteiro deste app.
      await revokeOauthGrant(this.ctx, row.user_id, row.client_id);
      throw new OAuthError(400, 'invalid_grant', 'Refresh token já usado; acesso revogado');
    }
    if (new Date(row.expires_at).getTime() <= now.getTime()) throw new OAuthError(400, 'invalid_grant', 'Refresh token expirado');

    const consumed = await this.ctx.adb.asService((db) =>
      db.run(
        `UPDATE planlifedrb.oauth_refresh_tokens SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL`,
        [sha256(token), now.toISOString()],
      ),
    );
    if (consumed.changes === 0) throw new OAuthError(400, 'invalid_grant', 'Refresh token já usado');
    return this.issue(row.user_id, row.client_id, normalizeScopes(row.scopes));
  }

  /** Emite token de acesso (api_keys, origem oauth) + refresh token novo. */
  private async issue(userId: string, clientId: string, scopes: Scope[]) {
    const now = this.now();
    const access = newSecret(OAUTH_ACCESS_PREFIX);
    const refresh = newSecret(OAUTH_REFRESH_PREFIX);
    const client = await this.client(clientId);
    await this.ctx.adb.asService(async (db) => {
      await db.run(
        `INSERT INTO planlifedrb.api_keys (user_id, name, prefix, key_hash, scopes, source, client_id, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, 'oauth', $6, $7, $8)`,
        [userId, (client?.client_name ?? 'App').slice(0, 80), access.display, access.hash, scopes, clientId,
          now.toISOString(), new Date(now.getTime() + ACCESS_TTL_S * 1000).toISOString()],
      );
      await db.run(
        `INSERT INTO planlifedrb.oauth_refresh_tokens (token_hash, client_id, user_id, scopes, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [refresh.hash, clientId, userId, scopes, new Date(now.getTime() + REFRESH_TTL_MS).toISOString(), now.toISOString()],
      );
      // Faxina barata: tokens de acesso OAuth vencidos há mais de 1 dia e códigos vencidos
      const old = new Date(now.getTime() - 86_400_000).toISOString();
      await db.run(`DELETE FROM planlifedrb.api_keys WHERE source = 'oauth' AND expires_at < $1`, [old]);
      await db.run(`DELETE FROM planlifedrb.oauth_codes WHERE expires_at < $1`, [old]);
    });
    return {
      access_token: access.secret,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_S,
      refresh_token: refresh.secret,
      scope: scopes.join(' '),
    };
  }
}
