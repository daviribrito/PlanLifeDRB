import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from './client';
import { toast } from '../components/Toast';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: (n, e) => n < 1 && (e as { status?: number }).status === 0, refetchOnWindowFocus: true },
  },
});

/** GET com cache. `key` vira a chave do React Query; `path` é a rota sob /api. */
export function useApi<T>(path: string | null, opts: { vault?: boolean; refetchInterval?: number; enabled?: boolean } = {}) {
  return useQuery<T>({
    queryKey: [path, opts.vault ? 'vault' : 'app'],
    queryFn: () => api<T>(path!, { vault: opts.vault }),
    enabled: !!path && opts.enabled !== false,
    refetchInterval: opts.refetchInterval,
  });
}

/**
 * Mutação que, ao concluir, invalida todo o cache: dados são pequenos e o mesmo evento aparece
 * em Início, Rotina, Hábitos e notificações — melhor reler tudo do que ficar inconsistente.
 */
export function useAction<TVars, TRes = unknown>(
  fn: (vars: TVars) => Promise<TRes>,
  opts: { success?: string | ((r: TRes) => string); silentError?: boolean; onSuccess?: (r: TRes) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation<TRes, Error, TVars>({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.invalidateQueries();
      if (opts.success) toast(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      if (!opts.silentError) toast(errorMessage(e), 'error');
    },
  });
}

export { api };
