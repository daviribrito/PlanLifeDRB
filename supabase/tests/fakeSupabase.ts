/**
 * Cliente Supabase falso para testar o authService de ponta a ponta.
 * - A parte de Auth imita o GoTrue (respostas e códigos de erro reais do Supabase).
 * - A parte de dados (rpc/from) executa SQL REAL no PGlite, como o PostgREST: SET ROLE + claims,
 *   então RLS, triggers e a RPC de vínculo são os mesmos das migrações de produção.
 */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { asRole, claimsFor, sha } from './helpers.js';

interface FakeUser {
  id: string;
  email: string;
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  identities: { provider: string }[];
}
interface FakeSession {
  access_token: string;
  user: FakeUser;
}

const authError = (message: string, code: string, status: number) => ({ name: 'AuthApiError', message, code, status });

export class FakeSupabase {
  session: FakeSession | null = null;
  calls: string[] = [];
  /** Simula falha de rede em qualquer chamada (cenário de erro inesperado) */
  failNetwork = false;
  /** Simula o GoTrue recusando encerrar as outras sessões */
  failSignOutOthers = false;
  /** Simula "Secure password change" pedindo reautenticação por código */
  requireReauth = false;

  constructor(
    private readonly db: PGlite,
    /** "Confirm email" do Supabase: true = padrão do plano Free */
    private readonly confirmEmail = false,
  ) {}

  private async userRow(id: string): Promise<FakeUser> {
    const c = await claimsFor(this.db, id);
    return { id, email: c.email!, app_metadata: c.app_metadata ?? {}, user_metadata: c.user_metadata ?? {}, identities: [{ provider: 'email' }] };
  }

  private async newSession(id: string): Promise<FakeSession> {
    const claims = await claimsFor(this.db, id);
    return { access_token: JSON.stringify(claims), user: await this.userRow(id) };
  }

  private guard() {
    if (this.failNetwork) throw new TypeError('fetch failed');
  }

  auth = {
    signUp: async ({ email, password, options }: { email: string; password: string; options?: { data?: Record<string, unknown> } }) => {
      this.calls.push('signUp');
      this.guard();
      if (password.length < 6) return { data: { user: null, session: null }, error: authError('Password should be at least 6 characters.', 'weak_password', 422) };
      const exists = await this.db.query<{ id: string }>('select id from auth.users where lower(email) = lower($1)', [email]);
      if (exists.rows.length) {
        if (this.confirmEmail) {
          // anti-enumeração do Supabase: usuário "falso" sem identities e sem erro
          return { data: { user: { id: randomUUID(), email, app_metadata: {}, user_metadata: {}, identities: [] }, session: null }, error: null };
        }
        return { data: { user: null, session: null }, error: authError('User already registered', 'user_already_exists', 422) };
      }
      try {
        const r = await this.db.query<{ id: string }>(
          `insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
           values ($1, $2, $3, $4, $5) returning id`,
          [email, sha(password), this.confirmEmail ? null : new Date().toISOString(), JSON.stringify({ provider: 'email', providers: ['email'] }), JSON.stringify(options?.data ?? {})],
        );
        const id = r.rows[0]!.id;
        if (this.confirmEmail) return { data: { user: await this.userRow(id), session: null }, error: null };
        this.session = await this.newSession(id);
        return { data: { user: this.session.user, session: this.session }, error: null };
      } catch {
        // erro em trigger → o GoTrue responde 500 genérico
        return { data: { user: null, session: null }, error: authError('Database error saving new user', 'unexpected_failure', 500) };
      }
    },

    signInWithPassword: async ({ email, password }: { email: string; password: string }) => {
      this.calls.push('signInWithPassword');
      this.guard();
      const r = await this.db.query<{ id: string; encrypted_password: string; email_confirmed_at: string | null }>(
        'select id, encrypted_password, email_confirmed_at from auth.users where lower(email) = lower($1)',
        [email],
      );
      const u = r.rows[0];
      if (!u || u.encrypted_password !== sha(password)) {
        return { data: { user: null, session: null }, error: authError('Invalid login credentials', 'invalid_credentials', 400) };
      }
      if (!u.email_confirmed_at) return { data: { user: null, session: null }, error: authError('Email not confirmed', 'email_not_confirmed', 400) };
      this.session = await this.newSession(u.id);
      return { data: { user: this.session.user, session: this.session }, error: null };
    },

    signOut: async (opts?: { scope?: string }) => {
      // "others" encerra as outras sessões e mantém esta, como no GoTrue
      if (opts?.scope === 'others') {
        this.calls.push('signOut:others');
        this.guard();
        if (this.failSignOutOthers) return { error: authError('Internal Server Error', 'unexpected_failure', 500) };
        return { error: null };
      }
      this.calls.push('signOut');
      this.session = null;
      return { error: null };
    },

    updateUser: async ({ password }: { password?: string }) => {
      this.calls.push('updateUser');
      this.guard();
      if (!this.session) return { data: { user: null }, error: authError('Auth session missing!', 'session_not_found', 400) };
      if (this.requireReauth) return { data: { user: null }, error: authError('Password update requires reauthentication', 'reauthentication_needed', 400) };
      if (password !== undefined) {
        if (password.length < 6) return { data: { user: null }, error: authError('Password should be at least 6 characters.', 'weak_password', 422) };
        const id = this.session.user.id;
        const r = await this.db.query<{ encrypted_password: string }>('select encrypted_password from auth.users where id = $1', [id]);
        if (r.rows[0]?.encrypted_password === sha(password)) {
          return { data: { user: null }, error: authError('New password should be different from the old password.', 'same_password', 422) };
        }
        await this.db.query('update auth.users set encrypted_password = $2 where id = $1', [id, sha(password)]);
      }
      return { data: { user: this.session.user }, error: null };
    },

    refreshSession: async () => {
      this.calls.push('refreshSession');
      if (!this.session) return { data: { user: null, session: null }, error: authError('Auth session missing!', 'session_not_found', 400) };
      this.session = await this.newSession(this.session.user.id);
      return { data: { user: this.session.user, session: this.session }, error: null };
    },

    getSession: async () => ({ data: { session: this.session }, error: null }),
  };

  private claims() {
    return this.session ? (JSON.parse(this.session.access_token) as Parameters<typeof asRole>[1]) : null;
  }

  schema(name: string) {
    return {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        this.calls.push(`rpc:${fn}`);
        this.guard();
        const keys = Object.keys(args);
        const sql = `select ${name}.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
        try {
          const r = await asRole(this.db, this.claims(), (tx) => tx.query<{ r: unknown }>(sql, keys.map((k) => args[k])));
          return { data: r.rows[0]?.r ?? null, error: null };
        } catch (e) {
          return { data: null, error: { message: (e as Error).message, code: 'P0001' } };
        }
      },
      from: (table: string) => {
        const filters: [string, unknown][] = [];
        let cols = '*';
        const builder = {
          select: (c = '*') => {
            cols = c;
            return builder;
          },
          eq: (col: string, val: unknown) => {
            filters.push([col, val]);
            return builder;
          },
          maybeSingle: async () => {
            this.calls.push(`from:${table}`);
            const where = filters.length ? `where ${filters.map(([c], i) => `${c} = $${i + 1}`).join(' and ')}` : '';
            try {
              const r = await asRole(this.db, this.claims(), (tx) => tx.query(`select ${cols} from ${name}.${table} ${where} limit 2`, filters.map(([, v]) => v)));
              return { data: r.rows[0] ?? null, error: null };
            } catch (e) {
              return { data: null, error: { message: (e as Error).message } };
            }
          },
        };
        return builder;
      },
    };
  }
}
