import { describe, expect, it } from 'vitest';
import { VaultSessionStore } from '../src/modules/vault/vault-session.js';
import { FakeClock } from './helpers.js';

const TTL = 60_000;
const dek = () => Buffer.alloc(32, 7);

describe('VaultSessionStore', () => {
  it('touch renova a expiração; token de outro usuário ou expirado não serve', () => {
    const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const store = new VaultSessionStore(clock, TTL);
    const { token, expiresAt } = store.create('u1', dek());
    expect(expiresAt).toBe('2026-12-01T12:01:00.000Z');
    expect(store.touch('u2', token)).toBeNull();
    clock.advance(30_000);
    expect(store.touch('u1', token)).not.toBeNull();
    expect(store.expiresAt(token)).toBe('2026-12-01T12:01:30.000Z');
    expect(store.isUnlocked('u1')).toBe(true);
    clock.advance(TTL);
    expect(store.isUnlocked('u1')).toBe(false);
    expect(store.touch('u1', token)).toBeNull();
    expect(store.expiresAt(token)).toBeNull();
    expect(store.touch('u1', undefined)).toBeNull();
  });

  it('uma sessão por usuário: criar de novo revoga a anterior e zera a DEK antiga', () => {
    const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const store = new VaultSessionStore(clock, TTL);
    const first = dek();
    const a = store.create('u1', first);
    const b = store.create('u1', dek());
    expect(store.touch('u1', a.token)).toBeNull();
    expect(first.every((x) => x === 0)).toBe(true);
    expect(store.touch('u1', b.token)).not.toBeNull();
    store.revoke(b.token);
    expect(store.touch('u1', b.token)).toBeNull();
  });

  it('sessões expiradas de usuários que nunca voltaram são removidas da memória (e a DEK zerada)', () => {
    const clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const store = new VaultSessionStore(clock, TTL);
    const abandoned = dek();
    store.create('ausente', abandoned);
    const live = store.create('ativo', dek());
    clock.advance(TTL + 1);
    store.create('outro', dek()); // qualquer nova sessão varre as expiradas
    expect(abandoned.every((x) => x === 0)).toBe(true);
    expect(store.size).toBe(1);
    expect(store.touch('ativo', live.token)).toBeNull();
  });
});
