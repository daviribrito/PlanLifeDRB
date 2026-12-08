import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, vault } from '../../api/client';
import type { VaultStatus } from '../../api/types';

/** Estado de navegação para /cofre (em memória; nunca na URL). A página lê uma vez e limpa. */
export interface VaultNavState {
  justReset?: boolean;
  next?: 'recovery-codes';
}

/** Mesma chave de `useApi('/vault/status', { vault: true })`. */
const STATUS_KEY = ['/vault/status', 'vault'];

/** Relê o status no servidor e grava no cache (a tela acompanha). */
export async function refreshVaultStatus(qc: QueryClient): Promise<VaultStatus> {
  const status = await api<VaultStatus>('/vault/status', { vault: true });
  qc.setQueryData(STATUS_KEY, status);
  return status;
}

/** Esquece as senhas (e os erros) em cache, menos o status. */
export function forgetVaultQueries(qc: QueryClient) {
  qc.removeQueries({ predicate: (q) => q.queryKey[1] === 'vault' && q.queryKey[0] !== STATUS_KEY[0] });
}

/** O Cofre não existe mais: esquece o token e as senhas em cache, grava o novo status e relê o resto. */
export function applyVaultDeleted(qc: QueryClient, status: VaultStatus) {
  vault.set(null);
  qc.setQueryData(STATUS_KEY, status);
  forgetVaultQueries(qc);
  void qc.invalidateQueries();
}

/**
 * Bloqueio temporário vigente (ISO) ou null. Parte do status e pode ser adiantado por um erro da API;
 * quando o horário passa, confere com o servidor e libera sozinho.
 */
export function useVaultLock(fromStatus: string | null) {
  const qc = useQueryClient();
  const [until, setUntil] = useState(fromStatus);
  useEffect(() => setUntil(fromStatus), [fromStatus]);
  useEffect(() => {
    if (!until) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const check = async () => {
      const status = await refreshVaultStatus(qc).catch(() => null);
      if (!alive) return;
      // Relógio do aparelho adiantado em relação ao servidor: tenta de novo em instantes.
      if (status?.lockedUntil) timer = setTimeout(check, 5000);
      else setUntil(null);
    };
    timer = setTimeout(check, Math.max(0, Date.parse(until) - Date.now()) + 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [until, qc]);
  return [until, setUntil] as const;
}
