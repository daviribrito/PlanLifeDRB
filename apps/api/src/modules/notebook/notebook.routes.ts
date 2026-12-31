import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';

type P = { id: string };

/** Prefixo: /api/notebook (Caderno Preto) */
export async function notebookRoutes(app: FastifyInstance, { services }: { services: Services }) {
  const nb = services.notebook;

  app.get('/notes', async (req) => nb.list(req.user.id, req.query));
  app.get('/counts', async (req) => nb.counts(req.user.id));
  app.post('/notes', async (req, reply) => reply.code(201).send(await nb.create(req.user.id, req.body)));
  app.get('/notes/:id', async (req) => nb.get(req.user.id, (req.params as P).id));
  app.patch('/notes/:id', async (req) => nb.update(req.user.id, (req.params as P).id, req.body));
  app.delete('/notes/:id', async (req, reply) => {
    await nb.delete(req.user.id, (req.params as P).id);
    return reply.code(204).send();
  });
}
