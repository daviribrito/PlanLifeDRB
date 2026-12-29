import type { AppContext } from './context.js';
import { AiService } from './modules/ai/ai.service.js';
import { AuthService } from './modules/auth/auth.service.js';
import { DashboardService } from './modules/dashboard/dashboard.service.js';
import { FinanceService } from './modules/finance/finance.service.js';
import { HabitsService } from './modules/habits/habits.service.js';
import { ApiKeysService } from './modules/integrations/api-keys.service.js';
import { OAuthService } from './modules/integrations/oauth.service.js';
import { NotebookService } from './modules/notebook/notebook.service.js';
import { NotificationsService } from './modules/notifications/notifications.service.js';
import { RoutineService } from './modules/routine/routine.service.js';
import { LoginRateLimiter, type LoginPasswordVerifier, SupabaseLoginPasswordVerifier } from './modules/vault/login-password-verifier.js';
import { VaultSessionStore } from './modules/vault/vault-session.js';
import { VaultService } from './modules/vault/vault.service.js';

export interface Services {
  ctx: AppContext;
  auth: AuthService;
  routine: RoutineService;
  habits: HabitsService;
  finance: FinanceService;
  vault: VaultService;
  notifications: NotificationsService;
  notebook: NotebookService;
  dashboard: DashboardService;
  ai: AiService;
  apiKeys: ApiKeysService;
  oauth: OAuthService;
}

/**
 * Composição dos serviços (injeção de dependência manual). Cada serviço recebe o contexto e,
 * quando precisa, os outros serviços — assim as rotas HTTP e as ferramentas da IA usam
 * exatamente a mesma regra de negócio.
 */
export function createServices(ctx: AppContext, overrides: { loginPasswordVerifier?: LoginPasswordVerifier } = {}): Services {
  const auth = new AuthService(ctx);
  const routine = new RoutineService(ctx);
  const habits = new HabitsService(ctx, routine);
  const finance = new FinanceService(ctx);
  const vaultSessions = new VaultSessionStore(ctx.adb, ctx.clock, ctx.config.vaultSessionMinutes * 60_000, ctx.config.appSecret);
  const vault = new VaultService(ctx, vaultSessions, {
    loginVerifier: overrides.loginPasswordVerifier ?? new SupabaseLoginPasswordVerifier(ctx.config, ctx.fetch),
    loginThrottle: new LoginRateLimiter(() => ctx.clock.now().getTime()),
  });
  const notifications = new NotificationsService(ctx, { routine, habits, finance, vault });
  const dashboard = new DashboardService(ctx, { routine, habits, finance, vault, notifications });
  const notebook = new NotebookService(ctx);
  const apiKeys = new ApiKeysService(ctx);
  const oauth = new OAuthService(ctx);
  const services = { ctx, auth, routine, habits, finance, vault, notifications, notebook, dashboard, apiKeys, oauth } as Services;
  // A IA usa todos os serviços como ferramentas (referência tardia evita ciclo na construção)
  services.ai = new AiService(ctx, () => services);
  return services;
}
