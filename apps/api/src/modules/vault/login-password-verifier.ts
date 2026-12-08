import type { AppContext } from '../../context.js';
import { verifyPassword } from '../../lib/crypto.js';

/**
 * Porta que prova a posse da conta pela senha de LOGIN (ADR 0006 §1) — usada pelo reset do Cofre.
 * O access token sozinho não basta: uma aba esquecida aberta não pode apagar o Cofre.
 *
 * - Fase SQLite (hoje): `SqliteLoginPasswordVerifier`, compara com `users.password_hash`.
 * - Fase Supabase (PL-002): implementação via GoTrue (`grant_type=password` com o e-mail do JWT,
 *   conferindo `user.id === sub` e revogando a sessão recém-criada), sem transação aberta durante a chamada.
 *
 * Nunca loga nem devolve a senha.
 */
export interface LoginPasswordVerifier {
  verify(userId: string, email: string, password: string): Promise<boolean>;
}

export class SqliteLoginPasswordVerifier implements LoginPasswordVerifier {
  constructor(private readonly ctx: AppContext) {}

  async verify(userId: string, _email: string, password: string): Promise<boolean> {
    const stored = this.storedHash(userId);
    if (!stored || !(await verifyPassword(password, stored))) return false;
    // Senha trocada durante o scrypt: a conferida já não é a da conta (BUG-QA-H1).
    return this.storedHash(userId) === stored;
  }

  private storedHash(userId: string): string | undefined {
    return this.ctx.db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [userId])?.password_hash;
  }
}

/** Limite de tentativas do login (fase SQLite), reaproveitado pelo setup do Cofre e pelo reset quando ainda não há `vault_config`. */
export interface LoginThrottle {
  assertLoginAllowed(key: string): void;
  registerLoginFailure(key: string): void;
  withLoginSlot<T>(key: string, verify: () => Promise<T>): Promise<T>;
}
