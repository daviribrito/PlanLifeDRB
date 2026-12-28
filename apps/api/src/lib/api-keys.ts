/**
 * Chaves de API (ADR 0010): formato, escopos e o que uma chave pode acessar.
 *
 * - Chave pessoal: `pld_<43 chars>` (gerada em Ajustes, não expira por padrão).
 * - Token de acesso OAuth: `pldo_<43 chars>` (emitido para o conector, expira em 1 h).
 * - Refresh token OAuth: `pldr_<43 chars>` — NUNCA vale como Bearer; só no /api/oauth/token.
 *
 * O banco guarda só o SHA-256 (hex). Chaves têm 256 bits aleatórios, então não precisam de KDF lento.
 * O Cofre de Senhas, as configurações do provedor de IA, o chat da IA, a página de código e a própria
 * gestão de chaves nunca aceitam chave: só a sessão do navegador (JWT do Supabase).
 */
import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import type { JwtClaims } from '../db/types.js';
import { AppError } from './errors.js';
import { randomToken, sha256 } from './crypto.js';

export const API_KEY_PREFIX = 'pld_';
export const OAUTH_ACCESS_PREFIX = 'pldo_';
export const OAUTH_REFRESH_PREFIX = 'pldr_';

export const SCOPES = ['read', 'write', 'finance'] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABELS: Record<Scope, string> = {
  read: 'Ler agenda, planos, hábitos e avisos',
  write: 'Criar, alterar e excluir itens',
  finance: 'Acessar finanças',
};

/** Quem fez a requisição quando ela veio com chave (em vez da sessão do navegador). */
export interface ApiKeyPrincipal {
  id: string;
  scopes: Scope[];
  source: 'manual' | 'oauth';
  clientId: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    apiKey: ApiKeyPrincipal | null;
  }
}

/** true quando o Bearer tem cara de chave/token de acesso do PlanLife (e não de JWT do Supabase). */
export function isApiKeyToken(token: string): boolean {
  return token.startsWith(API_KEY_PREFIX) || token.startsWith(OAUTH_ACCESS_PREFIX);
}

export function newSecret(prefix: string): { secret: string; hash: string; display: string } {
  const secret = `${prefix}${randomToken(32)}`;
  return { secret, hash: sha256(secret), display: `${secret.slice(0, prefix.length + 6)}…` };
}

/** Lista de escopos válida, sem repetição, na ordem canônica. `read` vem junto sempre. */
export function normalizeScopes(input: readonly string[]): Scope[] {
  const set = new Set(input.filter((s): s is Scope => (SCOPES as readonly string[]).includes(s)));
  set.add('read');
  return SCOPES.filter((s) => set.has(s));
}

/** Escopos de um parâmetro OAuth `scope` (separados por espaço). Vazio ⇒ leitura e escrita. */
export function parseScopeParam(scope: unknown): Scope[] {
  if (typeof scope !== 'string' || !scope.trim()) return ['read', 'write'];
  return normalizeScopes(scope.trim().split(/\s+/));
}

// ------------------------------------------------------------------ o que a chave alcança

/** Prefixos de rota que aceitam chave. Qualquer outra rota logada responde 403 para chave. */
const KEY_ROUTES: { prefix: string; finance?: boolean }[] = [
  { prefix: '/api/mcp' },
  { prefix: '/api/auth/me' },
  { prefix: '/api/routine' },
  { prefix: '/api/habits' },
  { prefix: '/api/notifications' },
  { prefix: '/api/dashboard' },
  { prefix: '/api/version' },
  { prefix: '/api/finance', finance: true },
];

/** POSTs que só calculam/pré-visualizam (não gravam) e por isso valem com escopo de leitura. */
const READ_ONLY_POSTS = new Set(['/api/routine/plans/study/preview', '/api/finance/simulate', '/api/mcp']);

const matches = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** Decide se a chave pode chamar `method path`. Lança 403 com motivo, ou retorna normalmente. */
export function assertKeyAllows(key: ApiKeyPrincipal, method: string, rawPath: string): void {
  const path = rawPath.split('?')[0]!.replace(/\/+$/, '') || '/';
  const route = KEY_ROUTES.find((r) => matches(path, r.prefix));
  if (!route) throw new AppError(403, 'API_KEY_NOT_ALLOWED', 'Esta rota não aceita chave de API');
  if (route.finance && !key.scopes.includes('finance')) {
    throw new AppError(403, 'INSUFFICIENT_SCOPE', 'A chave não tem acesso às finanças');
  }
  if (path === '/api/auth/me' && method !== 'GET') {
    throw new AppError(403, 'API_KEY_NOT_ALLOWED', 'O perfil só pode ser alterado pelo app');
  }
  const reads = method === 'GET' || method === 'HEAD' || (method === 'POST' && READ_ONLY_POSTS.has(path));
  if (!reads && !key.scopes.includes('write')) {
    throw new AppError(403, 'INSUFFICIENT_SCOPE', 'A chave só tem permissão de leitura');
  }
}

// ------------------------------------------------------------------ autenticação por chave

interface KeyRow {
  id: string;
  user_id: string;
  scopes: string[];
  source: 'manual' | 'oauth';
  client_id: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
  email: string | null;
  allowed_apps: unknown;
}

/** Grava último uso no máximo uma vez por minuto (evita uma escrita a cada chamada). */
const LAST_USED_EVERY_MS = 60_000;

export interface KeyAuthResult {
  key: ApiKeyPrincipal;
  userId: string;
  email: string;
  claims: JwtClaims;
}

/**
 * Valida uma chave/token de acesso. Retorna null se não existir, estiver revogada, expirada, ou se a conta
 * não estiver mais vinculada a este ambiente (mesma regra do JWT: allowed_apps contém o schema).
 */
export async function authenticateApiKey(ctx: AppContext, token: string): Promise<KeyAuthResult | null> {
  if (!isApiKeyToken(token) || token.length > 200) return null;
  const now = ctx.clock.now();
  const row = await ctx.adb.asService((db) =>
    db.get<KeyRow>(
      `SELECT k.id, k.user_id, k.scopes, k.source, k.client_id, k.expires_at, k.revoked_at, k.last_used_at,
              u.email, u.raw_app_meta_data->'allowed_apps' AS allowed_apps
         FROM planlifedrb.api_keys k
         JOIN auth.users u ON u.id = k.user_id
        WHERE k.key_hash = $1`,
      [sha256(token)],
    ),
  );
  if (!row || row.revoked_at) return null;
  if (row.expires_at && new Date(row.expires_at).getTime() <= now.getTime()) return null;
  // Token OAuth só vale se começar com o prefixo certo para a origem (chave manual não vira token OAuth e vice-versa)
  if ((row.source === 'oauth') !== token.startsWith(OAUTH_ACCESS_PREFIX)) return null;
  const allowedApps = Array.isArray(row.allowed_apps) ? (row.allowed_apps as string[]) : [];
  if (!allowedApps.includes(ctx.config.dbSchema)) {
    throw new AppError(403, 'APP_NOT_LINKED', 'Conta não vinculada ao PlanLifeDRB');
  }

  if (!row.last_used_at || now.getTime() - new Date(row.last_used_at).getTime() >= LAST_USED_EVERY_MS) {
    await ctx.adb
      .asService((db) => db.run('UPDATE planlifedrb.api_keys SET last_used_at = $1 WHERE id = $2', [now.toISOString(), row.id]))
      .catch(() => undefined);
  }

  const email = row.email ?? '';
  return {
    key: { id: row.id, scopes: normalizeScopes(row.scopes), source: row.source, clientId: row.client_id },
    userId: row.user_id,
    email,
    // Claims equivalentes às do JWT, para o pouco código que roda com asUser (RLS)
    claims: { sub: row.user_id, email, role: 'authenticated', aud: 'authenticated', app_metadata: { allowed_apps: allowedApps } },
  };
}

/** Rejeita a requisição se ela veio com chave (rotas só do navegador: gestão de chaves, autorização OAuth). */
export function requireBrowserSession(req: FastifyRequest): void {
  if (req.apiKey) throw new AppError(403, 'API_KEY_NOT_ALLOWED', 'Esta ação só pode ser feita no app');
}
