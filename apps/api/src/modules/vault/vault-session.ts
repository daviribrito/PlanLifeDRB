import type { Clock } from '../../context.js';
import { randomToken, sha256 } from '../../lib/crypto.js';

interface VaultSession {
  userId: string;
  dek: Buffer;
  expiresAt: number;
}

/**
 * Sessões do cofre mantidas SOMENTE em memória: a chave de dados (DEK) nunca vai para disco.
 * Reiniciar o servidor tranca todos os cofres. Expiração deslizante.
 */
export class VaultSessionStore {
  private sessions = new Map<string, VaultSession>();

  constructor(
    private readonly clock: Clock,
    private readonly ttlMs: number,
  ) {}

  /** Quantidade de sessões em memória (observabilidade/testes). */
  get size(): number {
    return this.sessions.size;
  }

  create(userId: string, dek: Buffer): { token: string; expiresAt: string } {
    const now = this.clock.now().getTime();
    // Uma sessão de cofre por usuário. No mesmo passe, descarta sessões já expiradas de qualquer
    // usuário: antes elas só saíam do Map se o dono voltasse (touch), então quem nunca voltava
    // deixava a sessão — e a DEK — na memória até o processo reiniciar.
    for (const [k, s] of this.sessions) if (s.userId === userId || s.expiresAt <= now) this.destroy(k);
    const token = randomToken(32);
    const expiresAt = now + this.ttlMs;
    this.sessions.set(sha256(token), { userId, dek, expiresAt });
    return { token, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** Retorna a DEK se o token for válido para o usuário, renovando a expiração. */
  touch(userId: string, token: string | undefined): Buffer | null {
    if (!token) return null;
    const key = sha256(token);
    const s = this.sessions.get(key);
    const now = this.clock.now().getTime();
    if (!s || s.userId !== userId) return null;
    if (s.expiresAt <= now) {
      this.destroy(key);
      return null;
    }
    s.expiresAt = now + this.ttlMs;
    return s.dek;
  }

  expiresAt(token: string): string | null {
    const s = this.sessions.get(sha256(token));
    return s ? new Date(s.expiresAt).toISOString() : null;
  }

  isUnlocked(userId: string): boolean {
    const now = this.clock.now().getTime();
    for (const s of this.sessions.values()) if (s.userId === userId && s.expiresAt > now) return true;
    return false;
  }

  revoke(token: string): void {
    this.destroy(sha256(token));
  }

  revokeUser(userId: string): void {
    for (const [k, s] of this.sessions) if (s.userId === userId) this.destroy(k);
  }

  private destroy(key: string): void {
    const s = this.sessions.get(key);
    if (s) s.dek.fill(0); // apaga a chave da memória
    this.sessions.delete(key);
  }
}
