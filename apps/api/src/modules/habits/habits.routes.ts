import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';

type P = { id: string; date: string };
type Q = Record<string, string | undefined>;

/** Prefixo: /api/habits */
export async function habitsRoutes(app: FastifyInstance, { services }: { services: Services }) {
  const h = services.habits;

  app.get('/templates', async () => h.templates());
  app.get('/today', async (req) => h.today(req.user.id));
  app.get('/weekly', async (req) => h.weekly(req.user.id, req.query));
  app.get('/checkin-times', async (req) => h.checkinTimes(req.user.id, req.query));
  app.get('/', async (req) => h.list(req.user.id, { includeArchived: (req.query as Q).archived === 'true' }));
  app.post('/', async (req, reply) => reply.code(201).send(await h.create(req.user.id, req.body)));
  app.get('/:id', async (req) => h.get(req.user.id, (req.params as P).id));
  app.patch('/:id', async (req) => h.update(req.user.id, (req.params as P).id, req.body));
  app.delete('/:id', async (req, reply) => {
    await h.delete(req.user.id, (req.params as P).id);
    return reply.code(204).send();
  });
  app.get('/:id/history', async (req) => {
    const q = req.query as Q;
    return h.history(req.user.id, (req.params as P).id, q.from, q.to);
  });
  app.put('/:id/checkins/:date', async (req) => {
    const { id, date } = req.params as P;
    return h.checkin(req.user.id, id, date, req.body ?? {});
  });
  app.delete('/:id/checkins/:date', async (req) => {
    const { id, date } = req.params as P;
    return h.uncheck(req.user.id, id, date);
  });
}
