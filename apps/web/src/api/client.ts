/** Cliente HTTP fino: injeta o token de sessão e o token do cofre; normaliza erros da API. */
import { isLoginSessionError } from '../lib/session-error';

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
const TOKEN_KEY = 'plan.token';

let sessionToken: string | null = localStorage.getItem(TOKEN_KEY);
/** Token do cofre fica só em memória: recarregar a página tranca o cofre. */
let vaultToken: string | null = null;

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
    sessionToken = token;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    vaultToken = null;
    listeners.forEach((l) => l());
  },
};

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

export async function api<T>(path: string, init: { method?: string; body?: unknown; vault?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (sessionToken) headers.authorization = `Bearer ${sessionToken}`;
  if (init.vault && vaultToken) headers['x-vault-token'] = vaultToken;

  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Sem conexão com a API. Ela está rodando?');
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
