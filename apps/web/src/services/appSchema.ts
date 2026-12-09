/**
 * Schema do app no Supabase por ambiente (ADR 0007): `planlifedrb` em produção e
 * `planlifedrb_dev` na homologação (preview da branch dev). O slug do app no ecossistema
 * (origin_app, allowed_apps) é o mesmo nome do schema.
 */
export const DEFAULT_SCHEMA = 'planlifedrb';

const SCHEMA_RE = /^planlifedrb(_[a-z0-9]{1,20})?$/;

/** Valor inválido cai no padrão: o build nunca aponta o app para um schema qualquer por engano. */
export function resolveAppSchema(value: string | undefined): string {
  const schema = (value ?? '').trim();
  return SCHEMA_RE.test(schema) ? schema : DEFAULT_SCHEMA;
}

export const APP_SCHEMA = resolveAppSchema(import.meta.env.VITE_DB_SCHEMA as string | undefined);
