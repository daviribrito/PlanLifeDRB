import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type BuildInfo, CHANNELS } from '../../lib/build-info.js';
import { featureDisabled } from '../../lib/errors.js';
import { FLAG_KEYS, type FlagKey, type FlagState } from '../../lib/flags.js';

/** Versão/build em execução + estado das flags, decididos uma vez no boot (ADR 0005). */
export interface Release {
  info: BuildInfo;
  flags: Readonly<FlagState>;
}

const flagsSchema = z.object(Object.fromEntries(FLAG_KEYS.map((k) => [k, z.boolean()])) as Record<FlagKey, z.ZodBoolean>).strict();

export const versionResponseSchema = z
  .object({
    version: z.string().min(1),
    build: z.string().min(1),
    channel: z.enum(CHANNELS as [string, ...string[]]),
    builtAt: z.string().datetime(),
    flags: flagsSchema,
  })
  .strict();

export type VersionResponse = z.infer<typeof versionResponseSchema>;

/** Prefixo: /api (dentro do escopo autenticado). */
export async function versionRoutes(app: FastifyInstance, { release }: { release: Release }) {
  // A resposta é validada: nada além do contrato sai por aqui.
  app.get('/version', async () => versionResponseSchema.parse({ ...release.info, flags: release.flags }));
}

/** preHandler que responde 404 FEATURE_DISABLED quando a flag está desligada. */
export const requireFlag = (release: Release, key: FlagKey) => async () => {
  if (!release.flags[key]) throw featureDisabled();
};
