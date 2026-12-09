import type { AppContext } from '../context.js';
import { type LocalNow, localNow } from './dates.js';

export async function userTimezone(ctx: AppContext, userId: string): Promise<string> {
  const row = await ctx.adb.asService((db) =>
    db.get<{ fuso_horario: string }>(
      `SELECT fuso_horario FROM planlifedrb.perfis WHERE user_id = $1 AND ativo = true`,
      [userId],
    ),
  );
  return row?.fuso_horario ?? 'America/Sao_Paulo';
}

/** "Agora" no fuso do usuário. */
export async function userNow(ctx: AppContext, userId: string): Promise<LocalNow> {
  return localNow(ctx.clock.now(), await userTimezone(ctx, userId));
}
