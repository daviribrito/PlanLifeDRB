import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';

export { bearerToken, requireAuth } from '../../lib/require-auth.js';
export type { RequestUser } from '../../lib/require-auth.js';

/** Rota pública: status mínimo (compatibilidade com clientes existentes). */
export async function publicAuthRoutes(app: FastifyInstance, { services: _services }: { services: Services }) {
  app.get('/status', async () => ({ status: 'ok' }));
}

/** Rotas autenticadas: GET/PATCH /api/auth/me */
export async function privateAuthRoutes(app: FastifyInstance, { services }: { services: Services }) {
  app.get('/me', async (req) =>
    services.auth.getProfile(req.user.id, req.user.email),
  );

  app.patch('/me', async (req) =>
    services.auth.updateProfile(req.user.id, req.user.email, req.jwtClaims, req.body),
  );
}
