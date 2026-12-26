import { createHmac } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { tooMany } from './errors.js';

/**
 * Limite de requisições por janela fixa de 1 minuto (ADR 0009).
 *
 * Serverless: cada instância tem memória própria, então o contador fica no Postgres
 * (`planlifedrb.rate_limits`), uma linha por balde, atualizada num único upsert atômico.
 * Baldes: `u:<usuário>` (rotas logadas), `ai:<usuário>` (chamadas que gastam o provedor de IA)
 * e `ip:<hmac>` (rotas públicas; o IP nunca é gravado em claro).
 *
 * Falha aberta: se o banco não responder ou a tabela ainda não existir (deploy antes da
 * migration), a requisição segue. O limite protege custo, não é controle de acesso.
 */

const WINDOW_MS = 60_000;
/** Limpa baldes parados há mais de 10 min em ~1% das chamadas (sem cron). */
const CLEANUP_CHANCE = 0.01;
const STALE_MS = 10 * WINDOW_MS;

/** Rotas que chamam o provedor de IA (custo por chamada): limite próprio, mais baixo. */
export const AI_ROUTES = new Set(['POST /api/ai/chat', 'POST /api/ai/settings/test', 'POST /api/ai/study-quiz', 'POST /api/ai/study-quiz/grade']);

export interface RateResult {
  ok: boolean;
  hits: number;
  limit: number;
  /** Segundos até a janela virar. */
  retryAfter: number;
}

export class RateLimiter {
  constructor(
    private readonly ctx: AppContext,
    private readonly random: () => number = Math.random,
  ) {}

  /** Conta uma chamada no balde. `limit <= 0` desliga. */
  async hit(bucket: string, limit: number): Promise<RateResult> {
    const now = this.ctx.clock.now().getTime();
    const windowStart = Math.floor(now / WINDOW_MS) * WINDOW_MS;
    const retryAfter = Math.max(1, Math.ceil((windowStart + WINDOW_MS - now) / 1000));
    if (!(limit > 0)) return { ok: true, hits: 0, limit, retryAfter };
    try {
      const row = await this.ctx.adb.asService((db) =>
        db.get<{ hits: number }>(
          `INSERT INTO planlifedrb.rate_limits AS r (bucket, window_start, hits) VALUES ($1, $2, 1)
           ON CONFLICT (bucket) DO UPDATE SET
             hits = CASE WHEN r.window_start = EXCLUDED.window_start THEN r.hits + 1 ELSE 1 END,
             window_start = EXCLUDED.window_start
           RETURNING hits`,
          [bucket, new Date(windowStart).toISOString()],
        ),
      );
      if (this.random() < CLEANUP_CHANCE) void this.cleanup().catch(() => undefined);
      const hits = Number(row?.hits ?? 0);
      return { ok: hits <= limit, hits, limit, retryAfter };
    } catch {
      return { ok: true, hits: 0, limit, retryAfter };
    }
  }

  /** Apaga baldes cuja janela acabou há mais de 10 minutos. */
  async cleanup(): Promise<number> {
    const cutoff = new Date(this.ctx.clock.now().getTime() - STALE_MS).toISOString();
    const r = await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.rate_limits WHERE window_start < $1', [cutoff]));
    return r.changes;
  }
}

/**
 * IP do cliente. Na Vercel, `x-real-ip` e o 1º item de `x-forwarded-for` vêm da borda (o cliente não consegue
 * forjar); fora dela cai no IP da conexão.
 */
export function clientIp(req: FastifyRequest): string {
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || req.ip;
}

/** Balde do IP: HMAC com o segredo do app, para não guardar IP em claro. */
export function ipBucket(ip: string, secret: string): string {
  return `ip:${createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32)}`;
}

function reject(reply: FastifyReply, r: RateResult, message: string): never {
  reply.header('Retry-After', String(r.retryAfter));
  throw tooMany(message.replace('{s}', String(r.retryAfter)));
}

/** onRequest para rotas públicas: limite por IP. */
export function limitByIp(ctx: AppContext, limiter: RateLimiter) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const r = await limiter.hit(ipBucket(clientIp(req), ctx.config.appSecret), ctx.config.rateLimitIpPerMin);
    if (!r.ok) reject(reply, r, 'Muitas requisições deste endereço. Aguarde {s} s e tente de novo.');
  };
}

/** onRequest para rotas logadas (depois do requireAuth): limite por usuário e, nas rotas de IA, limite da IA. */
export function limitByUser(ctx: AppContext, limiter: RateLimiter) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const userId = req.user?.id;
    if (!userId) return;
    const r = await limiter.hit(`u:${userId}`, ctx.config.rateLimitUserPerMin);
    if (!r.ok) reject(reply, r, 'Muitas requisições em pouco tempo. Aguarde {s} s e tente de novo.');
    if (AI_ROUTES.has(`${req.method} ${req.routeOptions.url}`)) {
      const ai = await limiter.hit(`ai:${userId}`, ctx.config.rateLimitAiPerMin);
      if (!ai.ok) reject(reply, ai, 'Limite de mensagens para o assistente atingido. Aguarde {s} s e tente de novo.');
    }
  };
}
