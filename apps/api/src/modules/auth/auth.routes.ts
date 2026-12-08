import type { FastifyInstance, FastifyRequest } from 'fastify';
import { unauthorized } from '../../lib/errors.js';
import type { Services } from '../../services.js';
import type { User } from './auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: User;
    sessionToken: string;
  }
}

export function bearerToken(req: FastifyRequest): string | undefined {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim() || undefined;
}

/** Hook que exige sessão válida; popula `req.user`. */
export function requireAuth(services: Services) {
  return async (req: FastifyRequest) => {
    const token = bearerToken(req);
    const user = services.auth.authenticate(token);
    if (!user || !token) throw unauthorized();
    req.user = user;
    req.sessionToken = token;
  };
}

/** Rotas públicas: /api/auth/register e /api/auth/login */
export async function publicAuthRoutes(app: FastifyInstance, { services }: { services: Services }) {
  app.post('/register', async (req, reply) => reply.code(201).send(await services.auth.register(req.body)));
  app.post('/login', async (req) => services.auth.login(req.body));
  app.get('/status', async () => services.auth.publicStatus());
}

/** Rotas autenticadas: /api/auth/me, /logout, /password */
export async function privateAuthRoutes(app: FastifyInstance, { services }: { services: Services }) {
  app.get('/me', async (req) => req.user);
  app.patch('/me', async (req) => services.auth.updateProfile(req.user.id, req.body));
  app.post('/logout', async (req, reply) => {
    services.auth.logout(req.sessionToken);
    return reply.code(204).send();
  });
  app.post('/password', async (req, reply) => {
    await services.auth.changePassword(req.user.id, req.sessionToken, req.body);
    return reply.code(204).send();
  });
}
