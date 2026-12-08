import type { AppContext } from '../context.js';
import { type LocalNow, localNow } from './dates.js';

export function userTimezone(ctx: AppContext, userId: string): string {
  return ctx.db.get<{ timezone: string }>('SELECT timezone FROM users WHERE id = ?', [userId])?.timezone ?? 'America/Sao_Paulo';
}

/** "Agora" no fuso do usuário. */
export function userNow(ctx: AppContext, userId: string): LocalNow {
  return localNow(ctx.clock.now(), userTimezone(ctx, userId));
}
