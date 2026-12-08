import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { type Ambiente, type FlagKey, type FlagState, defaultFlags } from './flags';

export interface AppInfo {
  version: string;
  build: string;
  channel: 'dev' | 'preview' | 'beta' | 'estável' | string;
  builtAt: string;
}
export interface VersionResponse extends AppInfo {
  flags: FlagState;
}

/** Fatos do build deste front (constantes do Vite). */
export const FRONT_INFO: AppInfo = {
  version: __APP_VERSION__,
  build: __APP_BUILD__,
  channel: __APP_CHANNEL__,
  builtAt: __APP_BUILT_AT__,
};

const ambiente: Ambiente = FRONT_INFO.channel === 'dev' ? 'dev' : FRONT_INFO.channel === 'preview' ? 'preview' : 'producao';

/**
 * Hook único de versão e flags (ADR 0005 §4–§5): busca `GET /api/version` no boot e ao voltar o
 * foco para a aba (sem polling). `outdated` = build da API ≠ build deste front (aba aberta antes de
 * um deploy). Em dev o build é "dev" e o aviso nunca aparece.
 */
export function useAppInfo() {
  const q = useQuery<VersionResponse>({
    queryKey: ['/version', 'app'],
    queryFn: () => api<VersionResponse>('/version'),
    staleTime: 60_000,
    refetchOnWindowFocus: 'always',
    retry: false,
  });
  const server = q.data;
  const outdated = !!server && FRONT_INFO.build !== 'dev' && server.build !== 'dev' && server.build !== FRONT_INFO.build;
  return { server, front: FRONT_INFO, flags: server?.flags, isLoading: q.isLoading, isError: q.isError, outdated };
}

/**
 * Estado de uma flag decidido pelo servidor. `undefined` enquanto carrega (para a tela esperar em vez
 * de piscar). Se a API não responder, usa o padrão do código para o canal deste build — só afeta a UI;
 * a API continua barrando o que estiver desligado.
 */
export function useFlag(key: FlagKey): boolean | undefined {
  return useFlags()?.[key];
}

/** Todas as flags com a mesma regra de `useFlag`: `undefined` enquanto carrega; sem API, padrão do canal. */
export function useFlags(): FlagState | undefined {
  const { flags, isLoading } = useAppInfo();
  if (flags) return flags;
  return isLoading ? undefined : DEFAULT_FLAGS;
}

/** Objeto estável (mesma referência a cada render) para não invalidar `useMemo` de quem consome. */
const DEFAULT_FLAGS: FlagState = defaultFlags(ambiente);
