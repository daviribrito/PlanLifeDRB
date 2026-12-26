import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';

type Q = Record<string, string | undefined>;
type P = { id: string; date: string };

/** Prefixo: /api/routine */
export async function routineRoutes(app: FastifyInstance, { services }: { services: Services }) {
  const r = services.routine;

  // Eventos (definições)
  app.get('/events', async (req) => {
    const q = req.query as Q;
    return r.listEvents(req.user.id, { planId: q.planId, habitId: q.habitId });
  });
  app.post('/events', async (req, reply) => reply.code(201).send(await r.createEvent(req.user.id, req.body)));
  app.get('/events/:id', async (req) => r.getEvent(req.user.id, (req.params as P).id));
  // ?scope=all|this|following&occurrence=YYYY-MM-DD (estilo Google Agenda)
  app.patch('/events/:id', async (req) => r.updateEvent(req.user.id, (req.params as P).id, req.body, req.query));
  app.delete('/events/:id', async (req, reply) => {
    await r.deleteEvent(req.user.id, (req.params as P).id, req.query);
    return reply.code(204).send();
  });

  // Conclusão de uma ocorrência
  app.post('/events/:id/occurrences/:date/complete', async (req) => {
    const { id, date } = req.params as P;
    return r.setCompleted(req.user.id, id, date, true);
  });
  app.delete('/events/:id/occurrences/:date/complete', async (req) => {
    const { id, date } = req.params as P;
    return r.setCompleted(req.user.id, id, date, false);
  });

  // Passar a sessão para outro dia (padrão: amanhã), ex.: quiz de estudo deixado em aberto
  app.post('/events/:id/occurrences/:date/postpone', async (req) => {
    const { id, date } = req.params as P;
    return r.postponeOccurrence(req.user.id, id, date, req.body ?? {});
  });

  // Visões de calendário
  app.get('/range', async (req) => r.range(req.user.id, req.query));
  app.get('/week', async (req) => r.week(req.user.id, (req.query as Q).date));
  app.get('/day', async (req) => r.day(req.user.id, (req.query as Q).date));
  app.get('/conflicts', async (req) => {
    const q = req.query as Q;
    return r.conflicts(req.user.id, q.date ?? '', q.startTime ?? '', q.endTime ?? '', q.ignore);
  });

  // Planos (agrupam sessões, ex.: plano de estudos de 3 meses)
  app.get('/plans', async (req) => r.listPlans(req.user.id));
  app.get('/plans/:id', async (req) => {
    const { id } = req.params as P;
    const [plan, sessions] = await Promise.all([r.getPlan(req.user.id, id), r.planSessions(req.user.id, id)]);
    return { ...plan, sessions };
  });
  app.patch('/plans/:id', async (req) => r.updatePlan(req.user.id, (req.params as P).id, req.body));
  app.delete('/plans/:id', async (req, reply) => {
    await r.deletePlan(req.user.id, (req.params as P).id);
    return reply.code(204).send();
  });
  app.post('/plans/study/preview', async (req) => r.previewStudyPlan(req.user.id, req.body));
  app.post('/plans/study', async (req, reply) => reply.code(201).send(await r.createStudyPlan(req.user.id, req.body, 'manual')));
}
