import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../../context.js';
import { requireBrowserSession } from '../../lib/api-keys.js';
import type { ApiKeysService } from './api-keys.service.js';
import { OAuthError, type OAuthService } from './oauth.service.js';

/** Origem pública do app: PUBLIC_URL, ou o Host/X-Forwarded-Proto da requisição (a Vercel preenche). */
export function publicOrigin(ctx: AppContext, req: FastifyRequest): string {
  if (ctx.config.publicUrl) return ctx.config.publicUrl;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim();
  const proto = first(req.headers['x-forwarded-proto']) || req.protocol || 'https';
  const host = first(req.headers['x-forwarded-host']) || first(req.headers.host) || 'localhost';
  return `${proto}://${host}`;
}

function sendOAuthError(reply: FastifyReply, err: unknown) {
  if (err instanceof OAuthError) return reply.code(err.status).send(err.body());
  throw err;
}

/**
 * Rotas públicas do OAuth (ADR 0010): metadados em /.well-known/* e /api/oauth/{register,token}.
 * Registradas na raiz; o limite por IP é aplicado por quem registra.
 */
export async function oauthPublicRoutes(app: FastifyInstance, { ctx, oauth }: { ctx: AppContext; oauth: OAuthService }) {
  // O endpoint de token recebe application/x-www-form-urlencoded (RFC 6749 §4.1.3)
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 16 * 1024 }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  const resource = async (req: FastifyRequest) => oauth.protectedResourceMetadata(publicOrigin(ctx, req));
  app.get('/.well-known/oauth-protected-resource', resource);
  app.get('/.well-known/oauth-protected-resource/api/mcp', resource);
  app.get('/.well-known/oauth-authorization-server', async (req) => oauth.authorizationServerMetadata(publicOrigin(ctx, req)));

  app.post('/api/oauth/register', async (req, reply) => {
    try {
      return reply.code(201).send(await oauth.register(req.body));
    } catch (err) {
      return sendOAuthError(reply, err);
    }
  });

  app.post('/api/oauth/token', async (req, reply) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      reply.header('Pragma', 'no-cache');
      return await oauth.token(body);
    } catch (err) {
      return sendOAuthError(reply, err);
    }
  });
}

/**
 * Rotas logadas, só com a sessão do navegador (nunca com chave): tela de autorização do OAuth,
 * chaves pessoais e apps conectados. Prefixo: /api/integrations
 */
export async function integrationsRoutes(
  app: FastifyInstance,
  { ctx, oauth, apiKeys }: { ctx: AppContext; oauth: OAuthService; apiKeys: ApiKeysService },
) {
  app.addHook('preHandler', async (req) => requireBrowserSession(req));

  app.get('/oauth/authorize', async (req) => oauth.authorizeInfo(req.query, publicOrigin(ctx, req)));
  app.post('/oauth/authorize', async (req) => oauth.decide(req.user.id, req.body, publicOrigin(ctx, req)));

  app.get('/keys', async (req) => apiKeys.list(req.user.id));
  app.post('/keys', async (req, reply) => reply.code(201).send(await apiKeys.create(req.user.id, req.body)));
  app.delete('/keys/:id', async (req, reply) => {
    await apiKeys.revoke(req.user.id, (req.params as { id: string }).id);
    return reply.code(204).send();
  });

  app.get('/apps', async (req) => apiKeys.listConnectedApps(req.user.id));
  app.delete('/apps/:clientId', async (req, reply) => {
    await apiKeys.revokeConnectedApp(req.user.id, (req.params as { clientId: string }).clientId);
    return reply.code(204).send();
  });
}
