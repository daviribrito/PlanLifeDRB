import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { pgConfigFromUrl } from '../src/db/pg.js';
import { PG_OID } from '../src/db/types.js';

describe('pgConfigFromUrl', () => {
  it('remove sslmode e liga SSL sem verificação de CA para host remoto', () => {
    const c = pgConfigFromUrl('postgres://u:p@aws-0-sa-east-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x');
    expect(c.connectionString).toBe('postgres://u:p@aws-0-sa-east-1.pooler.supabase.com:6543/postgres');
    expect(c.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('sem SSL em localhost', () => {
    expect(pgConfigFromUrl('postgres://u:p@localhost:5432/db').ssl).toBe(false);
  });
});


describe('parsers de tipo do pg (Postgres real)', () => {
  it('date volta como texto YYYY-MM-DD, igual ao PGlite dos testes', () => {
    const parse = pg.types.getTypeParser(PG_OID.date, 'text');
    expect(parse('2026-12-10')).toBe('2026-12-10');
  });

  it('time volta como HH:MM', () => {
    expect(pg.types.getTypeParser(PG_OID.time, 'text')('10:00:00')).toBe('10:00');
  });
});
