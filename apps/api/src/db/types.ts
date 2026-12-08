/** Interface assíncrona e tipos centrais da camada de banco de dados (PL-006). */

export type Params = Record<string, unknown> | unknown[];

export interface JwtClaims {
  sub: string;
  email?: string;
  app_metadata?: { allowed_apps?: string[] };
  [key: string]: unknown;
}

/**
 * Interface assíncrona para acesso ao banco de dados.
 * Implementações: PgDatabase (produção) e PGliteDatabase (testes).
 */
export interface Database {
  get<T>(sql: string, params?: Params): Promise<T | undefined>;
  all<T>(sql: string, params?: Params): Promise<T[]>;
  run(sql: string, params?: Params): Promise<{ changes: number }>;
  /**
   * Executa fn dentro de uma transação.
   * Chamadas aninhadas reutilizam a mesma conexão via AsyncLocalStorage (sem savepoint).
   */
  transaction<T>(fn: (db: Database) => Promise<T>): Promise<T>;
  /**
   * Executa fn como role `authenticated` com as claims do JWT configuradas.
   * O RLS é exercitado normalmente. Chamadas aninhadas reutilizam a conexão.
   */
  asUser<T>(claims: JwtClaims, fn: (db: Database) => Promise<T>): Promise<T>;
  /**
   * Executa fn sem troca de role (assume que a conexão já é service_role em produção).
   * Chamadas aninhadas reutilizam a conexão.
   */
  asService<T>(fn: (db: Database) => Promise<T>): Promise<T>;
  /** Encerra a conexão. Opcional: implementações em teste podem omitir. */
  close?(): Promise<void>;
}

/**
 * Parsea jsonb aceitando tanto objeto já desserializado (pg/PGlite) quanto string JSON.
 * Use no lugar do parseJson original para código que rode com Postgres.
 */
export const parseJson = <T>(value: unknown, fallback: T): T => {
  if (typeof value === 'object' && value !== null) return value as T;
  if (typeof value !== 'string' || value === '') return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

/** OIDs dos tipos Postgres que requerem parser customizado. */
export const PG_OID = {
  date: 1082,
  time: 1083,
  timestamptz: 1184,
  int8: 20,
  numeric: 1700,
  jsonb: 3802,
} as const;

export type PgOidKey = keyof typeof PG_OID;

/** Normaliza params para SQL posicional ($1, $2…). Record → array de valores. */
export function normalizeParams(params?: Params): unknown[] {
  if (!params) return [];
  if (Array.isArray(params)) return params;
  return Object.values(params);
}
