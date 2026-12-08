/**
 * Ponto de entrada serverless (Vercel).
 *
 * A instância do Fastify é criada uma vez por módulo (warm instance) e reutilizada
 * entre invocações, reduzindo o custo de cold start.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from '../apps/api/src/app.js';
import { loadEnvFile } from '../apps/api/src/config.js';

loadEnvFile();

// Singleton: o módulo é reutilizado entre invocações serverless.
const appPromise = buildApp({ config: { startScheduler: false } });

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { app } = await appPromise;
  await app.ready();
  app.server.emit('request', req, res);
}
