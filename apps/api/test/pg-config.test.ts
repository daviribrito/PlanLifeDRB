import { describe, expect, it } from 'vitest';
import { pgConfigFromUrl } from '../src/db/pg.js';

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
