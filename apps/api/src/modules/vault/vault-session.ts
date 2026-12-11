import { createHmac } from 'node:crypto';
import type { Clock } from '../../context.js';
import type { Database } from '../../db/types.js';
import { decryptBuffer, encryptBuffer, randomToken, safeEqual, sha256, subKey } from '../../lib/crypto.js';

/**
 * Sessões do Cofre em `planlifedrb.vault_sessions` (ADR 0002): na Vercel cada request pode cair numa instância
 * diferente, então a sessão não pode viver em memória. A DEK vai cifrada com uma chave derivada do token do
 * cliente + APP_SECRET: abrir exige a linha, o env e o token. Uma sessão por usuário, expiração deslizante.
 */
export class VaultSessionStore {
  private readonly hmacKey: Buffer;

  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly ttlMs: number,
    appSecret: string,
  ) {
    this.hmacKey = subKey(appSecret, 'vault-session');
  }

  private sessionKey(token: string): Buffer {
    return createHmac('sha256', this.hmacKey).update(token).digest();
  }

  private aad(userId: string): string {
    return `vault-session:${userId}`;
  }

  private nowMs(): number {
    return this.clock.now().getTime();
  }

  async create(userId: string, dek: Buffer): Promise<{ token: string; expiresAt: string }> {
    const now = this.nowMs();
    const token = randomToken(32);
    const expiresAt = new Date(now + this.ttlMs).toISOString();
    const dekEnc = encryptBuffer(dek, this.sessionKey(token), this.aad(userId));
    await this.db.asService(async (db) => {
      await db.run('DELETE FROM planlifedrb.vault_sessions WHERE expires_at <= $1', [new Date(now).toISOString()]);
      await db.run(
        `INSERT INTO planlifedrb.vault_sessions (user_id, token_hash, dek_enc, expires_at)
         VALUES ($1, $2, convert_to($3, 'UTF8'), $4)
         ON CONFLICT (user_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, dek_enc = EXCLUDED.dek_enc,
           expires_at = EXCLUDED.expires_at, created_at = now()`,
        [userId, sha256(token), dekEnc, expiresAt],
      );
    });
    return { token, expiresAt };
  }

  /** DEK e nova expiração se o token valer para o usuário; renova a expiração. */
  async session(userId: string, token: string | undefined): Promise<{ dek: Buffer; expiresAt: string } | null> {
    if (!token) return null;
    const row = await this.db.asService((db) =>
      db.get<{ token_hash: string; dek_enc: string; expires_at: string }>(
        `SELECT token_hash, convert_from(dek_enc, 'UTF8') AS dek_enc, expires_at
           FROM planlifedrb.vault_sessions WHERE user_id = $1`,
        [userId],
      ),
    );
    if (!row || !safeEqual(row.token_hash, sha256(token))) return null;
    const now = this.nowMs();
    if (new Date(row.expires_at).getTime() <= now) {
      await this.revokeUser(userId);
      return null;
    }
    let dek: Buffer;
    try {
      dek = decryptBuffer(row.dek_enc, this.sessionKey(token), this.aad(userId));
    } catch {
      return null;
    }
    const expiresAt = new Date(now + this.ttlMs).toISOString();
    await this.db.asService((db) =>
      db.run('UPDATE planlifedrb.vault_sessions SET expires_at = $1 WHERE user_id = $2 AND token_hash = $3', [
        expiresAt,
        userId,
        row.token_hash,
      ]),
    );
    return { dek, expiresAt };
  }

  async touch(userId: string, token: string | undefined): Promise<Buffer | null> {
    return (await this.session(userId, token))?.dek ?? null;
  }

  async revokeUser(userId: string): Promise<void> {
    await this.db.asService((db) => db.run('DELETE FROM planlifedrb.vault_sessions WHERE user_id = $1', [userId]));
  }
}
