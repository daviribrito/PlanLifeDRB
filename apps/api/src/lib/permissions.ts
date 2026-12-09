import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { forbidden } from './errors.js';

/** Permissões conhecidas (ADR 0008). A mesma lista está no CHECK da tabela planlifedrb.permissoes. */
export const PERMISSIONS = ['docs_codigo'] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Permissões do usuário. Concedidas só pelo SQL Editor do Supabase: o app nunca grava nesta tabela. */
export async function userPermissions(ctx: AppContext, userId: string): Promise<Permission[]> {
  try {
    const rows = await ctx.adb.asService((db) =>
      db.all<{ permissao: Permission }>('SELECT permissao FROM planlifedrb.permissoes WHERE user_id = $1 ORDER BY permissao', [userId]),
    );
    return rows.map((r) => r.permissao);
  } catch (err) {
    // Deploy antes da migration (tabela ainda não existe): ninguém tem permissão extra, mas o app segue.
    if ((err as { code?: string }).code === UNDEFINED_TABLE) return [];
    throw err;
  }
}

/** SQLSTATE do Postgres para "relation does not exist". */
const UNDEFINED_TABLE = '42P01';

/** preHandler: 403 FORBIDDEN se o usuário logado não tiver a permissão. */
export function requirePermission(ctx: AppContext, permission: Permission) {
  return async (req: FastifyRequest) => {
    const perms = await userPermissions(ctx, req.user.id);
    if (!perms.includes(permission)) throw forbidden('Você não tem permissão para ver a documentação de código.');
  };
}
