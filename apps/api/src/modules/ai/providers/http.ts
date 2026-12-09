import type { FetchFn } from '../../../context.js';
import { AppError } from '../../../lib/errors.js';

/**
 * Limite de espera por chamada ao provedor de IA. Fica abaixo do maxDuration da função na Vercel
 * (vercel.json), para o usuário receber um erro legível em vez de um 504 genérico da plataforma.
 */
export const PROVIDER_TIMEOUT_MS = 25_000;

/** fetch ao provedor com limite de tempo; falha de rede vira 502 e demora vira 504, sempre com mensagem legível. */
export async function providerFetch(
  fetchFn: FetchFn,
  url: string,
  init: RequestInit,
  label: string,
  timeoutMs: number = PROVIDER_TIMEOUT_MS,
): Promise<Response> {
  try {
    return await fetchFn(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const name = (err as Error).name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new AppError(
        504,
        'AI_PROVIDER_TIMEOUT',
        `${label} não respondeu em ${Math.round(timeoutMs / 1000)} s. Tente de novo ou escolha um modelo mais rápido.`,
      );
    }
    throw new AppError(502, 'AI_PROVIDER_UNREACHABLE', `Não foi possível contatar ${label}: ${(err as Error).message}`);
  }
}

/** Lê o corpo JSON respeitando o mesmo limite (o corpo também pode demorar). */
export async function readJson<T>(res: Response, label: string, timeoutMs: number = PROVIDER_TIMEOUT_MS): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch (err) {
    const name = (err as Error).name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new AppError(504, 'AI_PROVIDER_TIMEOUT', `${label} não respondeu em ${Math.round(timeoutMs / 1000)} s. Tente de novo ou escolha um modelo mais rápido.`);
    }
    return {} as T;
  }
}
