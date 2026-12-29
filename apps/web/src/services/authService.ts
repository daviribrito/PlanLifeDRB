/**
 * Autenticação do PlanLifeDRB no ecossistema Supabase (conta única + isolamento por sistema).
 *
 * Regras:
 *  - Login: credencial válida NÃO basta. É preciso allowed_apps ∋ 'planlifedrb' (app_metadata do JWT)
 *    E um perfil ativo em planlifedrb.perfis. Senão → signOut imediato + MODULE_NOT_ACTIVATED.
 *  - Cadastro:
 *      A) e-mail novo → signUp com origin_app; a trigger grava allowed_apps e cria o perfil.
 *      B) e-mail já existe sem perfil aqui → tenta login com a senha digitada; se bater, chama a RPC
 *         vincular_usuario_existente e faz refreshSession(); se não bater, erro de senha do ecossistema.
 *      C) e-mail já ativo aqui → erro "já está ativo, faça login".
 *
 * O cliente é injetado (createAuthService) para permitir testes; a UI usa as funções exportadas
 * no final, que usam o cliente padrão de ./supabaseClient.
 */
import type { AuthError, Session, SupabaseClient, User } from '@supabase/supabase-js';
import { APP_SCHEMA } from './appSchema';

/** Slug do app no ecossistema = schema do ambiente (planlifedrb ou planlifedrb_dev, ADR 0007). */
export const APP_SLUG = APP_SCHEMA;
/** Versão vigente dos Termos de Uso do PlanLifeDRB — deve bater com ecossistema.apps.versao_termos_atual */
export const TERMOS_VERSAO = '2026-11-28';

export const ECOSYSTEM_NOTICE =
  'Conta única do ecossistema: use sua mesma credencial para acessar todos os sistemas. Seus dados e aceites de termos permanecem isolados e protegidos individualmente em cada aplicação.';

export const MESSAGES = {
  LOGIN_OK: 'Login realizado.',
  SIGNUP_OK: 'Cadastro concluído. Bem-vindo ao PlanLifeDRB!',
  ECOSYSTEM_LINKED: 'Sua conta do ecossistema foi vinculada ao PlanLifeDRB.',
  SIGNUP_PENDING_CONFIRMATION: 'Enviamos um e-mail de confirmação. Confirme para acessar o PlanLifeDRB.',
  MODULE_NOT_ACTIVATED:
    'Sua conta do ecossistema ainda não tem acesso ao PlanLifeDRB. Use "Criar conta / ativar" com seu e-mail e a mesma senha, e aceite os termos deste sistema.',
  ECOSYSTEM_PASSWORD_MISMATCH:
    'Este e-mail já pertence a uma conta do ecossistema. Para vincular este sistema, utilize a mesma senha já cadastrada nos outros módulos (ou redefina sua senha).',
  ALREADY_ACTIVE: 'Este e-mail já está ativo no PlanLifeDRB. Faça login utilizando sua senha do ecossistema.',
  INVALID_CREDENTIALS: 'E-mail ou senha inválidos.',
  EMAIL_NOT_CONFIRMED: 'Confirme seu e-mail antes de entrar (verifique sua caixa de entrada).',
  TERMS_NOT_ACCEPTED: 'Para usar o PlanLifeDRB é preciso aceitar os Termos de Uso deste sistema.',
  INVALID_INPUT: 'Preencha nome, e-mail e senha corretamente.',
  WEAK_PASSWORD: 'Senha fraca. Use ao menos 8 caracteres, misturando letras e números.',
  RATE_LIMITED: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  PASSWORD_CHANGED: 'Senha alterada. Os outros aparelhos foram desconectados.',
  WRONG_CURRENT_PASSWORD: 'A senha atual não confere.',
  SAME_PASSWORD: 'A nova senha precisa ser diferente da atual.',
  SESSION_MISSING: 'Sua sessão expirou. Entre de novo para trocar a senha.',
  ERROR: 'Não foi possível concluir agora. Tente novamente em instantes.',
} as const;

export type AuthCode = keyof typeof MESSAGES;

export interface AuthResult {
  ok: boolean;
  code: AuthCode;
  message: string;
  /** Mostrar o banner de "conta única do ecossistema" com destaque (cenários de vínculo) */
  showEcosystemBanner: boolean;
  scenario?: 'A' | 'B' | 'C';
  session?: Session | null;
  user?: User | null;
}

export interface SignupInput {
  nome: string;
  email: string;
  password: string;
  aceitouTermos: boolean;
}

const BANNER_CODES: AuthCode[] = ['MODULE_NOT_ACTIVATED', 'ECOSYSTEM_PASSWORD_MISMATCH', 'ALREADY_ACTIVE', 'ECOSYSTEM_LINKED'];

function result(code: AuthCode, extra: Partial<AuthResult> = {}): AuthResult {
  const ok = code === 'LOGIN_OK' || code === 'SIGNUP_OK' || code === 'ECOSYSTEM_LINKED' || code === 'SIGNUP_PENDING_CONFIRMATION' || code === 'PASSWORD_CHANGED';
  return { ok, code, message: MESSAGES[code], showEcosystemBanner: BANNER_CODES.includes(code), ...extra };
}

const allowedApps = (user: User | null | undefined): string[] => {
  const apps = (user?.app_metadata as { allowed_apps?: unknown } | undefined)?.allowed_apps;
  return Array.isArray(apps) ? apps.filter((a): a is string => typeof a === 'string') : [];
};

/** Mensagem quando a senha mudou, mas o Supabase não confirmou a saída dos outros aparelhos. */
const PASSWORD_CHANGED_ONLY = 'Senha alterada.';

/** Classifica erros do GoTrue (Supabase Auth) por código, com fallback pela mensagem. */
function classify(error: AuthError | { code?: string; message?: string; status?: number } | null): AuthCode | 'USER_EXISTS' | null {
  if (!error) return null;
  const code = (error as { code?: string }).code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  const status = (error as { status?: number }).status;
  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) return 'USER_EXISTS';
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'INVALID_CREDENTIALS';
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'EMAIL_NOT_CONFIRMED';
  if (code === 'same_password' || msg.includes('should be different from the old password')) return 'SAME_PASSWORD';
  if (code === 'weak_password' || msg.includes('password should be')) return 'WEAK_PASSWORD';
  if (status === 429 || code.startsWith('over_') || msg.includes('rate limit')) return 'RATE_LIMITED';
  return 'ERROR';
}

export function createAuthService(supabase: SupabaseClient<any, any, any>) {
  /** Encerra a sessão local sem propagar erro (usado ao negar acesso). */
  async function dropSession() {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      /* sessão já inexistente */
    }
  }

  /** Perfil ativo do usuário atual em planlifedrb.perfis (consulta sob RLS). */
  async function hasActiveProfile(userId: string): Promise<boolean> {
    const { data, error } = await supabase.schema(APP_SLUG).from('perfis').select('user_id, ativo').eq('user_id', userId).maybeSingle();
    if (error) return false;
    return !!data && (data as { ativo?: boolean }).ativo !== false;
  }

  async function loginPlanLife(email: string, password: string): Promise<AuthResult> {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      const err = classify(error);
      if (err) return result(err === 'USER_EXISTS' ? 'ERROR' : err);

      const user = data.user;
      if (!user || !allowedApps(user).includes(APP_SLUG) || !(await hasActiveProfile(user.id))) {
        await dropSession(); // nunca manter sessão sem acesso ao módulo
        return result('MODULE_NOT_ACTIVATED');
      }
      return result('LOGIN_OK', { session: data.session, user });
    } catch {
      await dropSession();
      return result('ERROR');
    }
  }

  async function cadastrarPlanLife(input: SignupInput): Promise<AuthResult> {
    const nome = input.nome.trim();
    const email = input.email.trim().toLowerCase();
    if (!input.aceitouTermos) return result('TERMS_NOT_ACCEPTED');
    if (!nome || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !input.password) return result('INVALID_INPUT');
    if (input.password.length < 8) return result('WEAK_PASSWORD');

    try {
      // ---------------------------------------------------------------- Cenário A
      const { data, error } = await supabase.auth.signUp({
        email,
        password: input.password,
        options: {
          data: { origin_app: APP_SLUG, nome, versao_termos: TERMOS_VERSAO, termos_aceitos: true },
        },
      });
      const err = classify(error);
      // Com "Confirm email" ligado, o Supabase NÃO devolve erro para e-mail existente:
      // retorna um usuário "ofuscado" com identities = [] (proteção contra enumeração).
      const obfuscatedExisting = !error && !!data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;

      if (!err && !obfuscatedExisting) {
        if (!data.session) return result('SIGNUP_PENDING_CONFIRMATION', { scenario: 'A', user: data.user });
        return result('SIGNUP_OK', { scenario: 'A', session: data.session, user: data.user });
      }
      if (err && err !== 'USER_EXISTS') return result(err);

      // ---------------------------------------------------------------- Cenários B / C
      const login = await supabase.auth.signInWithPassword({ email, password: input.password });
      const loginErr = classify(login.error);
      if (loginErr === 'INVALID_CREDENTIALS') return result('ECOSYSTEM_PASSWORD_MISMATCH', { scenario: 'B' });
      if (loginErr) return result(loginErr === 'USER_EXISTS' ? 'ERROR' : loginErr, { scenario: 'B' });

      const { data: rpc, error: rpcError } = await supabase.schema(APP_SLUG).rpc('vincular_usuario_existente', {
        p_nome: nome,
        p_versao_termos: TERMOS_VERSAO,
      });
      if (rpcError) {
        await dropSession();
        return result('ERROR', { scenario: 'B' });
      }
      const status = (rpc as { status?: string } | null)?.status;
      if (status === 'ALREADY_ACTIVE') {
        // Cenário C: já é usuário deste sistema → orientar login (não cadastrar de novo)
        await dropSession();
        return result('ALREADY_ACTIVE', { scenario: 'C' });
      }

      // JWT antigo não traz o app recém-liberado: renova para o RLS reconhecer o acesso
      const refreshed = await supabase.auth.refreshSession();
      const user = refreshed.data.user ?? refreshed.data.session?.user ?? null;
      if (refreshed.error || !allowedApps(user).includes(APP_SLUG)) {
        await dropSession();
        return result('ERROR', { scenario: 'B' });
      }
      return result('ECOSYSTEM_LINKED', { scenario: 'B', session: refreshed.data.session, user });
    } catch {
      await dropSession();
      return result('ERROR');
    }
  }

  async function logoutPlanLife() {
    await dropSession();
  }

  /**
   * Troca a senha de login no Supabase Auth (BUG-001: antes chamava POST /api/auth/password, que não existe mais).
   * 1. Confere a senha atual entrando de novo com ela (isso também renova a sessão, o que o Supabase pede
   *    quando a opção "Secure password change" está ligada).
   * 2. Grava a nova senha com updateUser.
   * 3. Desconecta os outros aparelhos (signOut scope "others"); este continua logado.
   * Nunca lança: devolve um AuthResult com a mensagem para a tela.
   */
  async function trocarSenhaPlanLife(currentPassword: string, newPassword: string): Promise<AuthResult> {
    if (!currentPassword || !newPassword) return result('INVALID_INPUT', { message: 'Preencha a senha atual e a nova senha.' });
    if (newPassword.length < 8) return result('WEAK_PASSWORD');
    if (newPassword === currentPassword) return result('SAME_PASSWORD');

    try {
      const { data: current } = await supabase.auth.getSession();
      const email = current.session?.user?.email;
      if (!email) return result('SESSION_MISSING');

      const login = await supabase.auth.signInWithPassword({ email, password: currentPassword });
      const loginErr = classify(login.error);
      if (loginErr === 'INVALID_CREDENTIALS') return result('WRONG_CURRENT_PASSWORD');
      if (loginErr) return result(loginErr === 'USER_EXISTS' ? 'ERROR' : loginErr);

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      const updateErr = classify(error);
      if (updateErr) return result(updateErr === 'USER_EXISTS' || updateErr === 'INVALID_CREDENTIALS' ? 'ERROR' : updateErr);

      try {
        const others = await supabase.auth.signOut({ scope: 'others' });
        if (others?.error) return result('PASSWORD_CHANGED', { message: PASSWORD_CHANGED_ONLY });
      } catch {
        return result('PASSWORD_CHANGED', { message: PASSWORD_CHANGED_ONLY });
      }
      return result('PASSWORD_CHANGED');
    } catch {
      return result('ERROR');
    }
  }

  return { loginPlanLife, cadastrarPlanLife, logoutPlanLife, trocarSenhaPlanLife };
}
