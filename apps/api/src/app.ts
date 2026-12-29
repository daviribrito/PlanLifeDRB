import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { type AppConfig, loadConfig, PROJECT_ROOT } from './config.js';
import { type AppContext, type Clock, type FetchFn, systemClock } from './context.js';
import { PGliteDatabase } from './db/pglite.js';
import { PgDatabase, pgConfigFromUrl } from './db/pg.js';
import type { Database as AsyncDatabase } from './db/types.js';
import { ambienteFromChannel, type BuildInfo, loadBuildInfo } from './lib/build-info.js';
import { AppError, validationError } from './lib/errors.js';
import { resolveFlags } from './lib/flags.js';
import { LOG_REDACT_PATHS } from './lib/log-redact.js';
import { limitByIp, limitByUser, RateLimiter } from './lib/rate-limit.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { devdocsRoutes } from './modules/devdocs/devdocs.routes.js';
import { DevDocsService } from './modules/devdocs/devdocs.service.js';
import { privateAuthRoutes, publicAuthRoutes, requireAuth } from './modules/auth/auth.routes.js';
import { financeRoutes } from './modules/finance/finance.routes.js';
import { habitsRoutes } from './modules/habits/habits.routes.js';
import { integrationsRoutes, oauthPublicRoutes, publicOrigin } from './modules/integrations/integrations.routes.js';
import { mcpRoutes } from './modules/integrations/mcp.js';
import { notebookRoutes } from './modules/notebook/notebook.routes.js';
import { notificationsRoutes } from './modules/notifications/notifications.routes.js';
import { routineRoutes } from './modules/routine/routine.routes.js';
import { type Release, versionRoutes } from './modules/system/release.js';
import type { LoginPasswordVerifier } from './modules/vault/login-password-verifier.js';
import { vaultRoutes } from './modules/vault/vault.routes.js';
import { createServices, type Services } from './services.js';

export interface BuildOptions {
  config?: Partial<AppConfig>;
  clock?: Clock;
  fetch?: FetchFn;
  logger?: boolean;
  /** Versão/build/canal; sem isso lê build-info.json da raiz (ou usa valores de dev). */
  buildInfo?: BuildInfo;
  /** Destino do log (testes capturam a saída para provar que nenhum segredo vaza). */
  logStream?: { write(msg: string): void };
  /** Verificador da senha de login usado pelo reset do Cofre (ADR 0006). */
  loginPasswordVerifier?: LoginPasswordVerifier;
  /** Banco assíncrono (Postgres/PGlite). Se omitido, cria PgDatabase (se databaseUrl) ou PGliteDatabase. */
  adb?: AsyncDatabase;
}

export interface BuiltApp {
  app: FastifyInstance;
  services: Services;
  ctx: AppContext;
  release: Release;
}

export async function buildApp(opts: BuildOptions = {}): Promise<BuiltApp> {
  const config = loadConfig(opts.config);
  let adb: AsyncDatabase;
  if (opts.adb) {
    adb = opts.adb;
  } else if (config.databaseUrl) {
    adb = new PgDatabase(pgConfigFromUrl(config.databaseUrl), config.dbSchema);
  } else {
    adb = new PGliteDatabase(config.dbSchema);
  }
  const ctx: AppContext = {
    config,
    adb,
    clock: opts.clock ?? systemClock,
    fetch: opts.fetch ?? globalThis.fetch.bind(globalThis),
  };
  const services = createServices(ctx, { loginPasswordVerifier: opts.loginPasswordVerifier });
  const buildInfo = opts.buildInfo ?? loadBuildInfo(PROJECT_ROOT);
  const resolved = resolveFlags(config.featureFlags, ambienteFromChannel(buildInfo.channel));
  const release: Release = { info: buildInfo, flags: Object.freeze(resolved.flags) };

  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : {
            level: config.logLevel,
            redact: { paths: LOG_REDACT_PATHS, censor: '[REDACTED]' },
            ...(opts.logStream ? { stream: opts.logStream } : {}),
          },
    bodyLimit: 2 * 1024 * 1024, // roadmaps longos enviados à IA
  });

  // Flag desconhecida ou valor inválido: só aviso, nunca derruba o boot (ADR 0005 §5).
  for (const w of resolved.warnings) app.log.warn(w);

  if (config.corsOrigin) {
    await app.register(cors, {
      origin: config.corsOrigin,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
      exposedHeaders: ['Idempotency-Replayed'],
    });
  }
  app.decorateRequest('user', null as never);
  app.decorateRequest('jwtClaims', null as never);
  app.decorateRequest('apiKey', null);

  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof ZodError) error = validationError(error);
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message, details: error.details } });
    }
    const err = error as { validation?: unknown; statusCode?: number; message?: string };
    if (err.validation || (err.statusCode && err.statusCode < 500)) {
      return reply.code(err.statusCode ?? 400).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    }
    req.log.error(error);
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Erro interno do servidor' } });
  });

  app.get('/', async () => ({
    name: 'PlanLifeDRB API',
    status: 'ok',
    message: 'API no ar. As rotas ficam em /api/* (ex.: /api/health). O front-end ainda será construído.',
  }));

  // Limite de requisições (ADR 0009): por IP nas rotas públicas, por usuário nas logadas.
  const limiter = new RateLimiter(ctx);
  const ipLimit = limitByIp(ctx, limiter);

  app.get('/api/health', { onRequest: ipLimit }, async (_req, reply) => {
    try {
      await ctx.adb.asService((db) => db.get('SELECT 1', []));
    } catch (err) {
      reply.log.error(err, 'health: db check failed');
      return reply.code(503).send({ status: 'error', time: ctx.clock.now().toISOString() });
    }
    return { status: 'ok', time: ctx.clock.now().toISOString() };
  });

  await app.register(
    async (scope) => {
      scope.addHook('onRequest', ipLimit);
      await scope.register(publicAuthRoutes, { services });
    },
    { prefix: '/api/auth' },
  );

  // OAuth do conector MCP (ADR 0010): metadados e endpoints públicos, com limite por IP
  await app.register(async (scope) => {
    scope.addHook('onRequest', ipLimit);
    await scope.register(oauthPublicRoutes, { ctx, oauth: services.oauth });
  });

  // MCP (ADR 0010): mesma autenticação das rotas logadas, mas o 401 aponta onde fazer login (RFC 9728)
  await app.register(
    async (scope) => {
      const auth = requireAuth(ctx);
      scope.addHook('onRequest', async (req, reply) => {
        try {
          await auth(req);
        } catch (err) {
          if (err instanceof AppError && err.statusCode === 401) {
            reply.header('WWW-Authenticate', `Bearer resource_metadata="${publicOrigin(ctx, req)}/.well-known/oauth-protected-resource"`);
          }
          throw err;
        }
      });
      scope.addHook('onRequest', limitByUser(ctx, limiter));
      await scope.register(mcpRoutes, { services, version: buildInfo.version });
    },
    { prefix: '/api/mcp' },
  );

  // Tudo abaixo exige sessão
  await app.register(
    async (scope) => {
      scope.addHook('onRequest', requireAuth(ctx));
      scope.addHook('onRequest', limitByUser(ctx, limiter));
      await scope.register(privateAuthRoutes, { prefix: '/auth', services });
      await scope.register(routineRoutes, { prefix: '/routine', services });
      await scope.register(habitsRoutes, { prefix: '/habits', services });
      await scope.register(financeRoutes, { prefix: '/finance', services });
      await scope.register(vaultRoutes, { prefix: '/vault', services });
      await scope.register(notificationsRoutes, { prefix: '/notifications', services });
      await scope.register(notebookRoutes, { prefix: '/notebook', services });
      await scope.register(aiRoutes, { prefix: '/ai', services, release });
      await scope.register(versionRoutes, { release });
      await scope.register(devdocsRoutes, { prefix: '/devdocs', ctx, devdocs: new DevDocsService(PROJECT_ROOT, ctx.config.dbSchema) });
      await scope.register(integrationsRoutes, { prefix: '/integrations', ctx, oauth: services.oauth, apiKeys: services.apiKeys });
      scope.get('/dashboard', async (req) => services.dashboard.overview(req.user.id));
      scope.get('/dashboard/week-progress', async (req) => services.dashboard.weeklyProgress(req.user.id));
    },
    { prefix: '/api' },
  );

  if (config.startScheduler) {
    app.addHook('onReady', async () => services.notifications.startScheduler((err) => app.log.error(err, 'notification scheduler')));
  }
  app.addHook('onClose', async () => {
    services.notifications.stopScheduler();
    await ctx.adb.close?.();
  });
  return { app, services, ctx, release };
}
