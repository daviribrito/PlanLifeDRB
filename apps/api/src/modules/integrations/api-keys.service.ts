import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { API_KEY_PREFIX, newSecret, normalizeScopes, SCOPES, type Scope } from '../../lib/api-keys.js';
import { AppError, notFound, parse } from '../../lib/errors.js';

/** Limite de chaves pessoais ativas por usuário. */
export const MAX_ACTIVE_KEYS = 10;

const createSchema = z
  .object({
    name: z.string().trim().min(1, 'Dê um nome à chave').max(80),
    scopes: z.array(z.enum(SCOPES)).min(1).default(['read']),
    /** Dias até expirar; null/omitido ⇒ não expira. */
    expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict();

const uuid = z.string().uuid();

export interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

export interface ConnectedApp {
  clientId: string;
  name: string;
  scopes: Scope[];
  connectedAt: string;
  lastUsedAt: string | null;
}

interface KeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
}

const toItem = (r: KeyRow): ApiKeyItem => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  scopes: normalizeScopes(r.scopes),
  createdAt: r.created_at,
  expiresAt: r.expires_at,
  lastUsedAt: r.last_used_at,
});

/**
 * Chaves de API pessoais e apps conectados por OAuth (ADR 0010). Tabelas só da service role:
 * todo acesso filtra por user_id explicitamente.
 */
export class ApiKeysService {
  constructor(private readonly ctx: AppContext) {}

  private now() {
    return this.ctx.clock.now();
  }

  /** Chaves pessoais ativas (não revogadas e não expiradas), mais nova primeiro. */
  async list(userId: string): Promise<ApiKeyItem[]> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<KeyRow>(
        `SELECT id, name, prefix, scopes, created_at, expires_at, last_used_at
           FROM planlifedrb.api_keys
          WHERE user_id = $1 AND source = 'manual' AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > $2)
          ORDER BY created_at DESC`,
        [userId, this.now().toISOString()],
      ),
    );
    return rows.map(toItem);
  }

  /** Cria uma chave. A chave em texto só existe nesta resposta. */
  async create(userId: string, body: unknown): Promise<{ key: string; item: ApiKeyItem }> {
    const input = parse(createSchema, body);
    const active = await this.list(userId);
    if (active.length >= MAX_ACTIVE_KEYS) {
      throw new AppError(409, 'TOO_MANY_KEYS', `Limite de ${MAX_ACTIVE_KEYS} chaves ativas. Revogue uma antes de criar outra.`);
    }
    const now = this.now();
    const { secret, hash, display } = newSecret(API_KEY_PREFIX);
    const expiresAt = input.expiresInDays ? new Date(now.getTime() + input.expiresInDays * 86_400_000).toISOString() : null;
    const row = await this.ctx.adb.asService((db) =>
      db.get<KeyRow>(
        `INSERT INTO planlifedrb.api_keys (user_id, name, prefix, key_hash, scopes, source, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, 'manual', $6, $7)
         RETURNING id, name, prefix, scopes, created_at, expires_at, last_used_at`,
        [userId, input.name, display, hash, normalizeScopes(input.scopes), now.toISOString(), expiresAt],
      ),
    );
    return { key: secret, item: toItem(row!) };
  }

  async revoke(userId: string, id: unknown): Promise<void> {
    const keyId = parse(uuid, id);
    const r = await this.ctx.adb.asService((db) =>
      db.run(
        `UPDATE planlifedrb.api_keys SET revoked_at = $3
          WHERE id = $1 AND user_id = $2 AND source = 'manual' AND revoked_at IS NULL`,
        [keyId, userId, this.now().toISOString()],
      ),
    );
    if (r.changes === 0) throw notFound('Chave');
  }

  /** Apps conectados pelo OAuth (ex.: Claude) com acesso ainda válido. */
  async listConnectedApps(userId: string): Promise<ConnectedApp[]> {
    const now = this.now().toISOString();
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ client_id: string; client_name: string; scopes: string[]; connected_at: string; last_used_at: string | null }>(
        `SELECT c.client_id, c.client_name,
                (SELECT r3.scopes FROM planlifedrb.oauth_refresh_tokens r3
                  WHERE r3.user_id = $1 AND r3.client_id = c.client_id
                  ORDER BY r3.created_at DESC LIMIT 1) AS scopes,
                (SELECT min(r2.created_at) FROM planlifedrb.oauth_refresh_tokens r2
                  WHERE r2.user_id = $1 AND r2.client_id = c.client_id) AS connected_at,
                (SELECT max(k.last_used_at) FROM planlifedrb.api_keys k
                  WHERE k.user_id = $1 AND k.client_id = c.client_id) AS last_used_at
           FROM planlifedrb.oauth_refresh_tokens r
           JOIN planlifedrb.oauth_clients c ON c.client_id = r.client_id
          WHERE r.user_id = $1 AND r.revoked_at IS NULL AND r.expires_at > $2
          GROUP BY c.client_id, c.client_name
          ORDER BY connected_at DESC`,
        [userId, now],
      ),
    );
    return rows.map((r) => ({
      clientId: r.client_id,
      name: r.client_name,
      scopes: normalizeScopes(r.scopes ?? []),
      connectedAt: r.connected_at,
      lastUsedAt: r.last_used_at,
    }));
  }

  /** Desconecta um app: revoga todos os tokens de acesso e refresh dele para este usuário. */
  async revokeConnectedApp(userId: string, clientId: unknown): Promise<void> {
    const id = parse(z.string().min(1).max(100), clientId);
    const changes = await revokeOauthGrant(this.ctx, userId, id);
    if (changes === 0) throw notFound('App conectado');
  }
}

/** Revoga tudo que o OAuth emitiu para (usuário, cliente). Retorna quantas linhas mudaram. */
export async function revokeOauthGrant(ctx: AppContext, userId: string, clientId: string): Promise<number> {
  const now = ctx.clock.now().toISOString();
  return ctx.adb.asService(async (db) => {
    const a = await db.run(
      `UPDATE planlifedrb.oauth_refresh_tokens SET revoked_at = $3
        WHERE user_id = $1 AND client_id = $2 AND revoked_at IS NULL`,
      [userId, clientId, now],
    );
    const b = await db.run(
      `UPDATE planlifedrb.api_keys SET revoked_at = $3
        WHERE user_id = $1 AND client_id = $2 AND source = 'oauth' AND revoked_at IS NULL`,
      [userId, clientId, now],
    );
    return a.changes + b.changes;
  });
}
