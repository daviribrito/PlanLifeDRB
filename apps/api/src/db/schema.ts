/**
 * Schema do app por ambiente (ADR 0007).
 *
 * Produção usa o schema `planlifedrb`; homologação (deploy de preview da branch `dev`) usa
 * `planlifedrb_dev` no MESMO projeto Supabase. O slug do app no ecossistema é igual ao nome do
 * schema, então `allowed_apps`, `perfis` e o RLS de cada ambiente ficam separados.
 *
 * O código e as migrations são escritos sempre com `planlifedrb`; a troca para o schema do
 * ambiente acontece num ponto só: na camada de banco (consultas) e no gerador de migrations.
 */

export const DEFAULT_SCHEMA = 'planlifedrb';

/** Só `planlifedrb` ou `planlifedrb_<sufixo>`: evita apontar o app para um schema qualquer por engano. */
const SCHEMA_RE = /^planlifedrb(_[a-z0-9]{1,20})?$/;

export function resolveSchema(value: string | undefined): string {
  const schema = (value ?? '').trim() || DEFAULT_SCHEMA;
  if (!SCHEMA_RE.test(schema)) {
    throw new Error(`DB_SCHEMA inválido: "${schema}" (use planlifedrb ou planlifedrb_<sufixo>)`);
  }
  return schema;
}

/** Reescreve as referências `planlifedrb.<objeto>` de uma consulta para o schema do ambiente. */
export function sqlForSchema(sql: string, schema: string): string {
  if (schema === DEFAULT_SCHEMA) return sql;
  return sql.replace(/\bplanlifedrb\./g, `${schema}.`);
}

/**
 * Gera a versão de uma migration para outro schema: troca toda ocorrência da palavra `planlifedrb`
 * (nome do schema, slug do app em `ecossistema.apps`, `allowed_apps` e RPC de vínculo).
 * `planlifedrb_dev` não casa (`\b` não separa `b` de `_`), então reaplicar é seguro.
 */
export function migrationForSchema(sql: string, schema: string): string {
  if (schema === DEFAULT_SCHEMA) return sql;
  return sql.replace(/\bplanlifedrb\b/g, schema);
}
