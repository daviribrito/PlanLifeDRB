import type { FastifyInstance } from 'fastify';
import type { Services } from '../../services.js';

type P = { id: string; cid: string; month: string; category: string };
type Q = Record<string, string | undefined>;

/** Prefixo: /api/finance */
export async function financeRoutes(app: FastifyInstance, { services }: { services: Services }) {
  const f = services.finance;
  const uid = (req: { user: { id: string } }) => req.user.id;

  app.get('/summary', async (req) => f.summary(uid(req)));
  app.get('/categories', async () => f.categories());
  app.get('/reports/month', async (req) => f.monthReport(uid(req), (req.query as Q).month));
  app.get('/reports/cashflow', async (req) => f.cashflow(uid(req), Number((req.query as Q).months ?? 6)));
  app.post('/simulate', async (req) => f.simulate(req.body));

  app.get('/accounts', async (req) => f.listAccounts(uid(req)));
  app.post('/accounts', async (req, reply) => reply.code(201).send(await f.createAccount(uid(req), req.body)));
  app.patch('/accounts/:id', async (req) => f.updateAccount(uid(req), (req.params as P).id, req.body));
  app.delete('/accounts/:id', async (req, reply) => {
    await f.deleteAccount(uid(req), (req.params as P).id);
    return reply.code(204).send();
  });

  app.get('/transactions', async (req) => f.listTransactions(uid(req), req.query));
  app.post('/transactions', async (req, reply) => reply.code(201).send(await f.createTransaction(uid(req), req.body)));
  app.patch('/transactions/:id', async (req) => f.updateTransaction(uid(req), (req.params as P).id, req.body));
  app.delete('/transactions/:id', async (req, reply) => {
    await f.deleteTransaction(uid(req), (req.params as P).id);
    return reply.code(204).send();
  });

  app.get('/goals', async (req) => f.listGoals(uid(req), { includeArchived: (req.query as Q).archived === 'true' }));
  app.post('/goals', async (req, reply) => reply.code(201).send(await f.createGoal(uid(req), req.body)));
  app.get('/goals/:id', async (req) => f.getGoal(uid(req), (req.params as P).id));
  app.patch('/goals/:id', async (req) => f.updateGoal(uid(req), (req.params as P).id, req.body));
  app.delete('/goals/:id', async (req, reply) => {
    await f.deleteGoal(uid(req), (req.params as P).id);
    return reply.code(204).send();
  });
  app.post('/goals/:id/contributions', async (req, reply) =>
    reply.code(201).send(await f.addContribution(uid(req), (req.params as P).id, req.body)),
  );
  app.delete('/goals/:id/contributions/:cid', async (req) => {
    const { id, cid } = req.params as P;
    return f.deleteContribution(uid(req), id, cid);
  });

  app.put('/budgets', async (req) => f.upsertBudget(uid(req), req.body));
  app.delete('/budgets/:month/:category', async (req, reply) => {
    const { month, category } = req.params as P;
    await f.deleteBudget(uid(req), month, decodeURIComponent(category));
    return reply.code(204).send();
  });
  app.post('/budgets/copy', async (req) => {
    const b = (req.body ?? {}) as { fromMonth?: string; toMonth?: string };
    return f.copyBudgets(uid(req), b.fromMonth ?? '', b.toMonth ?? '');
  });
}
