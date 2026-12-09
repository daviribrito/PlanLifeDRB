/**
 * Ponto de entrada serverless (Vercel).
 *
 * A instância do Fastify é criada uma vez por módulo (warm instance) e reutilizada
 * entre invocações, reduzindo o custo de cold start.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from '../apps/api/src/app.js';
import { loadEnvFile } from '../apps/api/src/config.js';
import { stripRewritePathParam } from '../apps/api/src/lib/vercel-url.js';

loadEnvFile();

// Singleton: o módulo é reutilizado entre invocações serverless.
const appPromise = buildApp({ config: { startScheduler: false } });

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { app } = await appPromise;
  await app.ready();
  // Sem o `path` que o rewrite da Vercel injeta: query estrita daria 400 (ver lib/vercel-url.ts).
  req.url = stripRewritePathParam(req.url);
  app.server.emit('request', req, res);
}
