import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { createAuthService } from '../services/authService';
import { sair } from './logout';

/** BUG-002 — Ajustes → Sair precisa encerrar a sessão do Supabase, não só apagar o token em memória. */

describe('sair', () => {
  it('encerra a sessão do Supabase antes de limpar o token', async () => {
    const calls: string[] = [];
    await sair({
      signOut: async () => {
        calls.push('signOut');
      },
      clearToken: () => calls.push('clearToken'),
    });
    expect(calls).toEqual(['signOut', 'clearToken']);
  });

  it('limpa o token mesmo quando o Supabase falha ou não está configurado', async () => {
    let cleared = false;
    await expect(
      sair({
        signOut: () => Promise.reject(new Error('fetch failed')),
        clearToken: () => {
          cleared = true;
        },
      }),
    ).resolves.toBeUndefined();
    expect(cleared).toBe(true);
  });

  it('logoutPlanLife apaga a sessão salva neste aparelho (signOut com scope local) e não lança', async () => {
    const scopes: (string | undefined)[] = [];
    let session: object | null = { access_token: 'x' };
    const fake = {
      auth: {
        signOut: async (opts?: { scope?: string }) => {
          scopes.push(opts?.scope);
          session = null;
          return { error: null };
        },
      },
    };
    await createAuthService(fake as unknown as SupabaseClient).logoutPlanLife();
    expect(scopes).toEqual(['local']);
    expect(session).toBeNull();

    const quebrado = { auth: { signOut: () => Promise.reject(new Error('fetch failed')) } };
    await expect(createAuthService(quebrado as unknown as SupabaseClient).logoutPlanLife()).resolves.toBeUndefined();
  });
});
