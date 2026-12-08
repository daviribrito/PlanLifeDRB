import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';

type P = { id: string };
type Q = Record<string, string | undefined>;

/** Prefixo: /api/notifications */
export async function notificationsRoutes(app: FastifyInstance, { services }: { services: Services }) {
  const n = services.notifications;

  app.get('/', async (req) => {
    const q = req.query as Q;
    return n.list(req.user.id, { unread: q.unread === 'true', limit: q.limit ? Number(q.limit) : undefined });
  });
  /** Endpoint leve para polling do sino de notificações */
  app.get('/count', async (req) => n.counts(req.user.id));
  app.post('/refresh', async (req) => {
    const [created, counts] = await Promise.all([n.generate(req.user.id), n.counts(req.user.id)]);
    return { created, ...counts };
  });
  app.post('/read-all', async (req) => ({ updated: await n.markAllRead(req.user.id) }));
  app.post('/:id/read', async (req) => n.markRead(req.user.id, (req.params as P).id, true));
  app.delete('/:id/read', async (req) => n.markRead(req.user.id, (req.params as P).id, false));
  app.delete('/:id', async (req, reply) => {
    await n.delete(req.user.id, (req.params as P).id);
    return reply.code(204).send();
  });
}
