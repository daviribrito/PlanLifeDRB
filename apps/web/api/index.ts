/**
 * Ponto de entrada serverless (Vercel).
 * Vercel usa apps/web como rootDirectory, portanto esta função fica em
 * apps/web/api/. Os imports sobem três níveis para alcançar apps/api/src/.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from '../../../apps/api/src/app.js';
import { loadEnvFile } from '../../../apps/api/src/config.js';

loadEnvFile();

const appPromise = buildApp({ config: { startScheduler: false } });

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { app } = await appPromise;
  await app.ready();
  app.server.emit('request', req, res);
}
