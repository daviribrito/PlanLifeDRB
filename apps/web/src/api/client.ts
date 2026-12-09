/** Cliente HTTP fino: injeta o token de sessão e o token do cofre; normaliza erros da API. */
import { isLoginSessionError } from '../lib/session-error';

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/** Token de sessão sincronizado com a sessão do Supabase via onAuthStateChange em main.tsx. */
let sessionToken: string | null = null;
/** Token do cofre fica só em memória: recarregar a página tranca o cofre. */
let vaultToken: string | null = null;
/** Função chamada em 401 para renovar o token; injetada em main.tsx. */
let tokenRefresher: (() => Promise<string | null>) | null = null;

const listeners = new Set<() => void>();
export const onAuthChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const auth = {
  get token() {
    return sessionToken;
  },
  set(token: string | null) {
    if (sessionToken === token) return;
    sessionToken = token;
    vaultToken = null;
    listeners.forEach((l) => l());
  },
};

/** Injeta o refresher de token (chamado de main.tsx após inicializar o Supabase). */
export function setTokenRefresher(fn: () => Promise<string | null>): void {
  tokenRefresher = fn;
}

export const vault = {
  get token() {
    return vaultToken;
  },
  set(token: string | null) {
    vaultToken = token;
  },
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
  /** Primeira mensagem de validação legível, se houver. */
  get detailMessage(): string {
    if (Array.isArray(this.details) && this.details.length) {
      const d = this.details[0] as { path?: string; message?: string };
      return d.message ? `${this.message}: ${d.message}` : this.message;
    }
    return this.message;
  }
}

async function doRequest(path: string, init: { method?: string; body?: unknown; vault?: boolean }, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (init.vault && vaultToken) headers['x-vault-token'] = vaultToken;
  return fetch(`${BASE}/api${path}`, {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; vault?: boolean } = {}): Promise<T> {
  let res: Response;
  try {
    res = await doRequest(path, init, sessionToken);
  } catch {
    throw new ApiError(0, 'NETWORK', 'Sem conexão com a API. Ela está rodando?');
  }

  // Em 401, tenta renovar a sessão uma vez antes de deslogar.
  if (res.status === 401 && tokenRefresher) {
    try {
      const fresh = await tokenRefresher();
      if (fresh) {
        auth.set(fresh);
        try {
          res = await doRequest(path, init, fresh);
        } catch {
          throw new ApiError(0, 'NETWORK', 'Sem conexão com a API. Ela está rodando?');
        }
      }
    } catch {
      // se o refresher falhar, continua com a resposta 401 original
    }
  }

  if (res.status === 204) return undefined as T;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = (json as { error?: { code?: string; message?: string; details?: unknown } }).error ?? {};
    const err = new ApiError(res.status, e.code ?? 'ERROR', e.message ?? `Erro ${res.status}`, e.details);
    if (isLoginSessionError(path, res.status, err.code)) auth.set(null);
    if (res.status === 423 && init.vault) vaultToken = null;
    throw err;
  }
  return json as T;
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.detailMessage : 'Algo deu errado. Tente novamente.');
