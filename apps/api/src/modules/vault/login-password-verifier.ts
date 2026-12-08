import type { AppConfig } from '../../config.js';
import type { FetchFn } from '../../context.js';
import { AppError, tooMany } from '../../lib/errors.js';

/**
 * Porta que prova a posse da conta pela senha de LOGIN (ADR 0006 §1) — usada pelo reset do Cofre.
 * O access token sozinho não basta: uma aba esquecida aberta não pode apagar o Cofre.
 *
 * Implementação via GoTrue (`grant_type=password`, e-mail do JWT, conferindo `user.id === sub`
 * e revogando a sessão recém-criada). Sem transação aberta durante o fetch.
 *
 * Nunca loga nem devolve a senha.
 */
export interface LoginPasswordVerifier {
  verify(userId: string, email: string, password: string): Promise<boolean>;
}

export class SupabaseLoginPasswordVerifier implements LoginPasswordVerifier {
  constructor(
    private readonly config: Pick<AppConfig, 'supabaseUrl' | 'supabaseAnonKey'>,
    private readonly fetch: FetchFn,
  ) {}

  async verify(userId: string, email: string, password: string): Promise<boolean> {
    const { supabaseUrl, supabaseAnonKey } = this.config;
    const tokenUrl = `${supabaseUrl}/auth/v1/token?grant_type=password`;

    let res: Response;
    try {
      res = await this.fetch(tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseAnonKey,
        },
        body: JSON.stringify({ email, password }),
      });
    } catch {
      throw new AppError(502, 'AUTH_UNAVAILABLE', 'Serviço de autenticação indisponível');
    }

    if (!res.ok) return false;

    let body: { access_token?: string; user?: { id?: string } };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      return false;
    }

    // Garante que o userId do JWT confere (evita verificar senha de outro usuário)
    if (body.user?.id !== userId) return false;

    // Revoga a sessão criada (scope=local: só esta sessão)
    if (body.access_token) {
      try {
        await this.fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
          method: 'POST',
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${body.access_token}`,
          },
        });
      } catch {
        // Falha na revogação não é crítica: a sessão expira naturalmente
      }
    }

    return true;
  }
}

/** Limite de tentativas compartilhado pelo vault (setup, reset, change-master-password). */
export interface LoginThrottle {
  assertLoginAllowed(key: string): void;
  registerLoginFailure(key: string): void;
  withLoginSlot<T>(key: string, verify: () => Promise<T>): Promise<T>;
}

const THROTTLE_MAX = 5;
const THROTTLE_WINDOW_MS = 15 * 60_000;
const throttleMsg = 'Muitas tentativas com a senha de login. Tente novamente em alguns minutos.';

/** Rate limiter em memória, implementa LoginThrottle para o vault (PL-002). */
export class LoginRateLimiter implements LoginThrottle {
  private readonly attempts = new Map<string, { count: number; firstAt: number }>();
  private readonly inFlight = new Map<string, number>();

  constructor(private readonly nowMs: () => number = Date.now) {}

  assertLoginAllowed(key: string): void {
    const entry = this.attempts.get(key);
    if (!entry) return;
    if (this.nowMs() - entry.firstAt > THROTTLE_WINDOW_MS) {
      this.attempts.delete(key);
      return;
    }
    if (entry.count >= THROTTLE_MAX) throw tooMany(throttleMsg);
  }

  registerLoginFailure(key: string): void {
    const now = this.nowMs();
    const entry = this.attempts.get(key);
    if (!entry || now - entry.firstAt > THROTTLE_WINDOW_MS) {
      this.attempts.set(key, { count: 1, firstAt: now });
    } else {
      entry.count++;
    }
  }

  async withLoginSlot<T>(key: string, verify: () => Promise<T>): Promise<T> {
    const running = this.inFlight.get(key) ?? 0;
    if (running >= THROTTLE_MAX) throw tooMany(throttleMsg);
    this.inFlight.set(key, running + 1);
    try {
      return await verify();
    } finally {
      const left = (this.inFlight.get(key) ?? 1) - 1;
      if (left > 0) this.inFlight.set(key, left);
      else this.inFlight.delete(key);
    }
  }
}
