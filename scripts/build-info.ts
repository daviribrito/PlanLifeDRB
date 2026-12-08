/**
 * Gera `build-info.json` na raiz: { version, build, channel, builtAt } (ADR 0005 §2).
 * Rodado antes do build do web (apps/web › build) e embutido na função da API.
 * Uso: tsx scripts/build-info.ts
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type BuildInfo,
  HASHED_SOURCES,
  commitShaFromEnv,
  deriveChannel,
  formatBuildId,
  hashSources,
} from '../apps/api/src/lib/build-info.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');

function collect(abs: string, out: { path: string; content: Uint8Array }[]) {
  let st;
  try {
    st = statSync(abs);
  } catch {
    return; // pasta opcional ausente
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(abs)) {
      if (name === 'node_modules' || name === 'dist') continue;
      collect(join(abs, name), out);
    }
  } else if (st.isFile()) {
    out.push({ path: relative(ROOT, abs).replace(/\\/g, '/'), content: readFileSync(abs) });
  }
}

const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
const now = new Date();
let hash = commitShaFromEnv(process.env);
if (!hash) {
  const files: { path: string; content: Uint8Array }[] = [];
  for (const src of HASHED_SOURCES) collect(join(ROOT, src), files);
  hash = hashSources(files);
}

const info: BuildInfo = {
  version,
  build: formatBuildId(now, hash),
  channel: deriveChannel(version, process.env.VERCEL_ENV),
  builtAt: now.toISOString(),
};
writeFileSync(join(ROOT, 'build-info.json'), `${JSON.stringify(info, null, 2)}\n`);
console.log(`build-info: ${info.version}+${info.build} (${info.channel})`);
