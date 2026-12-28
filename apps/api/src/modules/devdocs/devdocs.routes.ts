import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context.js';
import { requirePermission } from '../../lib/permissions.js';
import type { DevDocsService } from './devdocs.service.js';

/** Prefixo: /api/devdocs — só para quem tem a permissão `docs_codigo` (ADR 0008). */
export async function devdocsRoutes(app: FastifyInstance, { ctx, devdocs }: { ctx: AppContext; devdocs: DevDocsService }) {
  app.addHook('preHandler', requirePermission(ctx, 'docs_codigo'));
  app.get('/screens', async () => devdocs.listScreens());
  app.get('/screens/:id', async (req) => devdocs.getScreen(req.params));
  app.get('/tables', async () => devdocs.listTables());
  app.get('/file', async (req) => devdocs.getFile(req.query));
}
