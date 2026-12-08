/**
 * Copia o `version` do package.json da raiz para os workspaces (ADR 0005 §1).
 * Os workspaces nunca são editados à mão.
 * Uso: tsx scripts/sync-version.ts           (grava)
 *      tsx scripts/sync-version.ts --check   (só confere; sai com erro se divergir)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const WORKSPACES = ['apps/api', 'apps/web', 'supabase'];
const check = process.argv.includes('--check');

const read = (dir: string) => JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')) as Record<string, unknown>;
const version = read('.').version as string;
const diverging: string[] = [];

for (const ws of WORKSPACES) {
  const pkg = read(ws);
  if (pkg.version === version) continue;
  diverging.push(`${ws}: ${String(pkg.version)}`);
  if (!check) {
    pkg.version = version;
    writeFileSync(join(ROOT, ws, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  }
}

// package-lock.json: raiz e entradas dos workspaces (o resto do lock não é tocado).
const lockFile = join(ROOT, 'package-lock.json');
try {
  const lock = JSON.parse(readFileSync(lockFile, 'utf8')) as { version?: string; packages?: Record<string, { version?: string }> };
  let changed = false;
  if (lock.version !== version) {
    diverging.push(`package-lock: ${String(lock.version)}`);
    lock.version = version;
    changed = true;
  }
  for (const key of ['', ...WORKSPACES]) {
    const entry = lock.packages?.[key];
    if (entry && entry.version !== version) {
      diverging.push(`package-lock[${key || 'raiz'}]: ${String(entry.version)}`);
      entry.version = version;
      changed = true;
    }
  }
  if (changed && !check) writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
} catch {
  /* sem lock: nada a sincronizar */
}

if (check && diverging.length) {
  console.error(`Versão divergente da raiz (${version}): ${diverging.join(', ')}. Rode: tsx scripts/sync-version.ts`);
  process.exit(1);
}
console.log(diverging.length ? `Versão ${version} copiada para: ${diverging.join(', ')}` : `Workspaces já em ${version}`);
