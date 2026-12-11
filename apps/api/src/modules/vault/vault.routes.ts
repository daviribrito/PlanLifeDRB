import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Services } from '../../services.js';

type P = { id: string };
type Q = Record<string, string | undefined>;

const vt = (req: FastifyRequest) => {
  const h = req.headers['x-vault-token'];
  return typeof h === 'string' && h ? h : undefined;
};

/**
 * Prefixo: /api/vault
 * Rotas de entradas exigem o header `X-Vault-Token` obtido em /unlock (palavra mestre + 2FA).
 */
export async function vaultRoutes(app: FastifyInstance, { services }: { services: Services }) {
  const v = services.vault;

  app.get('/status', async (req) => v.status(req.user.id, vt(req)));
  app.post('/setup', async (req) => v.setup(req.user.id, req.body));
  app.post('/setup/confirm', async (req) => v.confirmSetup(req.user.id, req.body));
  app.post('/unlock', async (req) => v.unlock(req.user.id, req.body));
  app.post('/lock', async (req, reply) => {
    await v.lock(req.user.id);
    return reply.code(204).send();
  });
  app.post('/master', async (req) => v.changeMaster(req.user.id, vt(req), req.body));
  app.patch('/settings', async (req) => v.updateSettings(req.user.id, req.body));

  // ADR 0006. Corpo nunca vai ao log; só o evento com user_id. Sem Idempotency-Key (ADR 0004 §1).
  app.post('/reset', async (req) => {
    const { status, wiped } = await v.reset(req.user.id, req.user.email, req.body);
    req.log.info({ event: 'vault.reset', user_id: req.user.id, wiped }, 'vault.reset');
    return status;
  });
  app.post('/recovery-codes', async (req) => {
    const out = await v.regenerateRecoveryCodes(req.user.id, vt(req), req.body);
    req.log.info({ event: 'vault.recovery_codes_regenerated', user_id: req.user.id }, 'vault.recovery_codes_regenerated');
    return out;
  });

  app.post('/generate', async (req) => v.generatePassword(req.body));
  app.post('/strength', async (req) => v.strength((req.body as { password?: unknown } | undefined)?.password));

  app.get('/entries', async (req) => {
    const q = req.query as Q;
    return v.listEntries(req.user.id, vt(req), { status: q.status, q: q.q });
  });
  app.post('/entries', async (req, reply) => reply.code(201).send(await v.createEntry(req.user.id, vt(req), req.body)));
  app.get('/entries/:id', async (req) => v.getEntry(req.user.id, vt(req), (req.params as P).id));
  app.patch('/entries/:id', async (req) => v.updateEntry(req.user.id, vt(req), (req.params as P).id, req.body));
  app.delete('/entries/:id', async (req, reply) => {
    await v.deleteEntry(req.user.id, vt(req), (req.params as P).id);
    return reply.code(204).send();
  });
  app.post('/entries/:id/reveal', async (req) => v.revealPassword(req.user.id, vt(req), (req.params as P).id));
  app.get('/entries/:id/history', async (req) => v.passwordHistory(req.user.id, vt(req), (req.params as P).id));
}
