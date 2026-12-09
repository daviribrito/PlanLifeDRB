/**
 * Gera supabase/migrations-dev/ a partir de supabase/migrations/ para o schema de homologação
 * `planlifedrb_dev` (ADR 0007). Cada migration que cita `planlifedrb` vira uma cópia com o
 * schema e o slug do app trocados; a do ecossistema (compartilhada) fica de fora.
 *
 *   npm run render:dev -w supabase            # regrava os arquivos
 *   npm run render:dev -w supabase -- --check # só confere (falha se estiver desatualizado)
 *
 * Nunca edite migrations-dev/ à mão: edite a migration original e rode o gerador.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrationForSchema } from '../../apps/api/src/db/schema.js';

export const DEV_SCHEMA = 'planlifedrb_dev';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MIGRATIONS_DIR = join(ROOT, 'migrations');
export const DEV_DIR = join(ROOT, 'migrations-dev');

const HEADER = (file: string) =>
  `-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/${file} — NÃO EDITE.\n` +
  `-- Schema de homologação ${DEV_SCHEMA} (ADR 0007). Aplique no Supabase depois da migration original.\n\n`;

/** Arquivos esperados em migrations-dev/ (nome → conteúdo). */
export function renderDevMigrations(): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf-8');
    if (!/\bplanlifedrb\b/.test(sql)) continue;
    out.set(file, HEADER(file) + migrationForSchema(sql, DEV_SCHEMA));
  }
  return out;
}

/** Diferenças entre o gerado e o que está no disco (vazio = em dia). */
export function staleDevMigrations(): string[] {
  const expected = renderDevMigrations();
  const onDisk = existsSync(DEV_DIR) ? readdirSync(DEV_DIR).filter((f) => f.endsWith('.sql')) : [];
  const problems: string[] = [];
  for (const [file, content] of expected) {
    const path = join(DEV_DIR, file);
    if (!existsSync(path)) problems.push(`faltando: ${file}`);
    else if (readFileSync(path, 'utf-8') !== content) problems.push(`desatualizado: ${file}`);
  }
  for (const file of onDisk) if (!expected.has(file)) problems.push(`sobrando: ${file}`);
  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.argv.includes('--check')) {
    const problems = staleDevMigrations();
    if (problems.length) {
      console.error(`migrations-dev/ desatualizado:\n  ${problems.join('\n  ')}\nRode: npm run render:dev -w supabase`);
      process.exit(1);
    }
    console.log('migrations-dev/ em dia.');
  } else {
    mkdirSync(DEV_DIR, { recursive: true });
    for (const [file, content] of renderDevMigrations()) writeFileSync(join(DEV_DIR, file), content);
    console.log(`migrations-dev/ gerado (${renderDevMigrations().size} arquivos).`);
  }
}
