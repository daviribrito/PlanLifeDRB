import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../../lib/crypto.js';
import { isValidTimeZone } from '../../lib/dates.js';
import { layoutError } from '../../lib/home-layout.js';
import { badRequest, conflict, forbidden, notFound, parse, tooMany, unauthorized } from '../../lib/errors.js';

export interface User {
  id: string;
  email: string;
  name: string;
  timezone: string;
  /** Layout da tela de Início no formato de `lib/home-layout.ts`; `null` = layout padrão. */
  homeLayout: string | null;
  createdAt: string;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  timezone: string;
  home_layout: string | null;
  created_at: string;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  email: r.email,
  name: r.name,
  timezone: r.timezone,
  homeLayout: r.home_layout ?? null,
  createdAt: r.created_at,
});

const timezone = z.string().refine(isValidTimeZone, 'Fuso horário inválido');
const password = z.string().min(8, 'A senha deve ter ao menos 8 caracteres').max(256);

export const registerSchema = z.object({
  email: z.string().trim().email('E-mail inválido').max(254),
  name: z.string().trim().min(1).max(100),
  password,
  timezone: timezone.default('America/Sao_Paulo'),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// layoutError já limita o tamanho (HOME_LAYOUT_MAX_LENGTH) antes da regex.
const homeLayout = z
  .string()
  .superRefine((value, ctx) => {
    const message = layoutError(value);
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  })
  .nullable();

export const updateProfileSchema = z
  .object({ name: z.string().trim().min(1).max(100), timezone, homeLayout })
  .partial();

export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });

/** Resposta de `GET /api/auth/status` (rota pública). */
export const authStatusSchema = z.object({ registrationOpen: z.boolean(), hasUsers: z.boolean() }).strict();

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60_000;
// Vale para login, troca de senha e reset sem Cofre: o limite é um só, o texto também.
const loginTooMany = () => tooMany('Muitas tentativas com a senha de login. Tente novamente em alguns minutos.');
const wrongCurrentPassword = () => badRequest('Senha atual incorreta');
const emailTaken = () => conflict('E-mail já cadastrado');

/** Só a restrição UNIQUE de `users.email` (SQLITE_CONSTRAINT_UNIQUE); qualquer outro erro de banco segue como 500. */
const isEmailUniqueViolation = (err: unknown): boolean =>
  err instanceof Error && (err as { errcode?: number }).errcode === 2067 && err.message.endsWith('users.email');

export class AuthService {
  private loginAttempts = new Map<string, { count: number; firstAt: number }>();
  private loginsInFlight = new Map<string, number>();

  constructor(private readonly ctx: AppContext) {}

  async register(input: unknown): Promise<{ user: User; token: string; expiresAt: string }> {
    const data = parse(registerSchema, input);
    this.assertRegistrationOpen();
    if (this.ctx.db.get('SELECT 1 FROM users WHERE email = ?', [data.email])) throw emailTaken();
    const hash = await hashPassword(data.password);
    const id = randomUUID();
    const session = this.ctx.db.transaction(() => {
      // Outro cadastro pode ter terminado durante o hash (BUG-QA-I1). Sem `await` daqui ao INSERT: no SQLite isso
      // basta; no Postgres, não (cuidado registrado no PL-006).
      this.assertRegistrationOpen();
      try {
        this.ctx.db.run(
          `INSERT INTO users (id, email, name, password_hash, timezone, created_at)
           VALUES (@id, @email, @name, @hash, @timezone, @now)`,
          { id, email: data.email, name: data.name, hash, timezone: data.timezone, now: nowIso(this.ctx) },
        );
      } catch (err) {
        throw isEmailUniqueViolation(err) ? emailTaken() : err; // BUG-QA-I2
      }
      return this.createSession(id);
    });
    return { user: this.getUser(id), ...session };
  }

  private assertRegistrationOpen(): void {
    const { registration } = this.ctx.config;
    if (registration === 'closed') throw forbidden('Cadastro desabilitado');
    if (registration === 'first-user' && this.hasUsers()) throw forbidden('Cadastro permitido apenas para o primeiro usuário');
  }

  async login(input: unknown): Promise<{ user: User; token: string; expiresAt: string }> {
    const data = parse(loginSchema, input);
    const key = data.email.toLowerCase();
    this.assertLoginAllowed(key);
    const row = this.ctx.db.get<UserRow>('SELECT * FROM users WHERE email = ?', [data.email]);
    // Sempre roda o scrypt para não vazar, por tempo de resposta, se o e-mail existe.
    const ok = await this.withLoginSlot(key, () => verifyPassword(data.password, row?.password_hash ?? DUMMY_HASH));
    // Daqui até o fim não há outro await: conferir e abrir a sessão são um passo só.
    if (!this.settlePasswordCheck(key, row, ok)) throw unauthorized('E-mail ou senha inválidos');
    return { user: toUser(row!), ...this.createSession(row!.id) };
  }

  /** Resolve o usuário a partir do bearer token. */
  authenticate(token: string | undefined): User | null {
    if (!token) return null;
    const row = this.ctx.db.get<UserRow & { expires_at: string }>(
      `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      [sha256(token)],
    );
    if (!row) return null;
    if (row.expires_at <= nowIso(this.ctx)) {
      this.ctx.db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
      return null;
    }
    return toUser(row);
  }

  logout(token: string): void {
    this.ctx.db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  }

  getUser(id: string): User {
    const row = this.ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    if (!row) throw notFound('Usuário');
    return toUser(row);
  }

  updateProfile(userId: string, input: unknown): User {
    const data = parse(updateProfileSchema, input);
    if (data.name !== undefined) this.ctx.db.run('UPDATE users SET name = ? WHERE id = ?', [data.name, userId]);
    if (data.timezone !== undefined) this.ctx.db.run('UPDATE users SET timezone = ? WHERE id = ?', [data.timezone, userId]);
    if (data.homeLayout !== undefined) this.ctx.db.run('UPDATE users SET home_layout = ? WHERE id = ?', [data.homeLayout, userId]);
    return this.getUser(userId);
  }

  async changePassword(userId: string, currentToken: string, input: unknown): Promise<void> {
    const data = parse(changePasswordSchema, input);
    const row = this.ctx.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
    if (!row) throw notFound('Usuário');
    // Mesmo contador e mesmas vagas do login (BUG-QA-H1): quem tem só uma sessão roubada não ganha palpites extras.
    const key = row.email.toLowerCase();
    this.assertLoginAllowed(key);
    const ok = await this.withLoginSlot(key, () => verifyPassword(data.currentPassword, row.password_hash));
    if (!this.settlePasswordCheck(key, row, ok)) throw wrongCurrentPassword();
    const hash = await hashPassword(data.newPassword);
    this.ctx.db.transaction(() => {
      // Só vale se a senha conferida ainda é a atual: outra troca pode ter terminado durante o hash.
      const { changes } = this.ctx.db.run('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?', [hash, userId, row.password_hash]);
      if (changes !== 1) throw wrongCurrentPassword();
      // Revoga todas as outras sessões
      this.ctx.db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [userId, sha256(currentToken)]);
    });
  }

  hasUsers(): boolean {
    return this.ctx.db.get('SELECT 1 FROM users LIMIT 1') !== undefined;
  }

  /** Estado público da tela de entrada: só booleanos, nunca contagem nem e-mails. */
  publicStatus(): z.infer<typeof authStatusSchema> {
    const { registration } = this.ctx.config;
    const hasUsers = this.hasUsers();
    return authStatusSchema.parse({ registrationOpen: registration === 'open' || (registration === 'first-user' && !hasUsers), hasUsers });
  }

  listUsers(): User[] {
    return this.ctx.db.all<UserRow>('SELECT * FROM users').map(toUser);
  }

  private createSession(userId: string): { token: string; expiresAt: string } {
    const token = randomToken(32);
    const now = this.ctx.clock.now();
    const expiresAt = new Date(now.getTime() + this.ctx.config.sessionTtlDays * 86_400_000).toISOString();
    this.ctx.db.run(
      'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
      [randomUUID(), userId, sha256(token), expiresAt, now.toISOString()],
    );
    return { token, expiresAt };
  }

  /** Limite de tentativas por e-mail (minúsculo). Público porque o Cofre o reaproveita no setup e no reset sem `vault_config` (ADR 0006). */
  assertLoginAllowed(key: string): void {
    const entry = this.loginAttempts.get(key);
    if (!entry) return;
    if (this.ctx.clock.now().getTime() - entry.firstAt > LOGIN_WINDOW_MS) {
      this.loginAttempts.delete(key);
      return;
    }
    if (entry.count >= LOGIN_MAX_ATTEMPTS) throw loginTooMany();
  }

  /**
   * Fecha uma verificação de senha, sem `await`: aceita (e zera o contador) ou conta a falha. Reavalia o limite
   * depois do scrypt, com a senha certa ou errada: um pedido em voo não passa por um bloqueio atingido enquanto
   * esperava (nem o zera), e a resposta não revela se o palpite estava certo (BUG-QA-G1). Também relê o hash: se a
   * senha foi trocada na espera, a conferida já não vale (BUG-QA-H1).
   */
  private settlePasswordCheck(key: string, checked: UserRow | undefined, ok: boolean): boolean {
    this.assertLoginAllowed(key);
    const current = checked && this.ctx.db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', [checked.id]);
    if (ok && current && current.password_hash === checked.password_hash) {
      this.loginAttempts.delete(key);
      return true;
    }
    this.registerLoginFailure(key);
    return false;
  }

  /** No máximo `LOGIN_MAX_ATTEMPTS` verificações simultâneas por e-mail: um lote paralelo não vira um lote de scrypt. */
  async withLoginSlot<T>(key: string, verify: () => Promise<T>): Promise<T> {
    const running = this.loginsInFlight.get(key) ?? 0;
    if (running >= LOGIN_MAX_ATTEMPTS) throw loginTooMany();
    this.loginsInFlight.set(key, running + 1);
    try {
      return await verify();
    } finally {
      const left = this.loginsInFlight.get(key)! - 1;
      if (left > 0) this.loginsInFlight.set(key, left);
      else this.loginsInFlight.delete(key);
    }
  }

  registerLoginFailure(key: string): void {
    const now = this.ctx.clock.now().getTime();
    const entry = this.loginAttempts.get(key);
    if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) this.loginAttempts.set(key, { count: 1, firstAt: now });
    else entry.count++;
  }
}

// Hash válido de uma senha aleatória, usado para equalizar o tempo quando o e-mail não existe.
const DUMMY_HASH = 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
