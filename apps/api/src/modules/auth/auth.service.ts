import { z } from 'zod';
import type { AppContext } from '../../context.js';
import type { JwtClaims } from '../../db/types.js';
import { isValidTimeZone } from '../../lib/dates.js';
import { layoutError } from '../../lib/home-layout.js';
import { notFound, parse } from '../../lib/errors.js';
import { type Permission, userPermissions } from '../../lib/permissions.js';

export interface User {
  id: string;
  email: string;
  name: string;
  timezone: string;
  /** Layout da tela de Início no formato de `lib/home-layout.ts`; `null` = layout padrão. */
  homeLayout: string | null;
  createdAt: string;
  /** Permissões extras (ADR 0008), ex.: `docs_codigo` libera /docfilescode. */
  permissions: Permission[];
}

interface PerfilRow {
  nome: string;
  fuso_horario: string;
  layout_inicio: string | null;
  criado_em: string;
}

const timezone = z.string().refine(isValidTimeZone, 'Fuso horário inválido');

const homeLayout = z
  .string()
  .superRefine((value, ctx) => {
    const message = layoutError(value);
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  })
  .nullable();

export const updateProfileSchema = z
  .object({ name: z.string().trim().min(1).max(100), timezone, homeLayout })
  .partial();

export class AuthService {
  constructor(private readonly ctx: AppContext) {}

  async getProfile(userId: string, email: string): Promise<User> {
    const row = await this.ctx.adb.asService((db) =>
      db.get<PerfilRow & { created_at: string }>(
        `SELECT p.nome, p.fuso_horario, p.layout_inicio, p.criado_em,
                u.created_at
           FROM planlifedrb.perfis p
           JOIN auth.users u ON u.id = p.user_id
          WHERE p.user_id = $1 AND p.ativo = true`,
        [userId],
      ),
    );
    if (!row) throw notFound('Usuário');
    const permissions = await userPermissions(this.ctx, userId);
    return {
      id: userId,
      email,
      name: row.nome,
      timezone: row.fuso_horario,
      homeLayout: row.layout_inicio ?? null,
      createdAt: row.created_at ?? row.criado_em,
      permissions,
    };
  }

  async updateProfile(userId: string, email: string, claims: JwtClaims, input: unknown): Promise<User> {
    const data = parse(updateProfileSchema, input);
    await this.ctx.adb.asUser(claims, async (db) => {
      const sets: string[] = [];
      const values: unknown[] = [];
      let i = 1;
      if (data.name !== undefined) { sets.push(`nome = $${i++}`); values.push(data.name); }
      if (data.timezone !== undefined) { sets.push(`fuso_horario = $${i++}`); values.push(data.timezone); }
      if (data.homeLayout !== undefined) { sets.push(`layout_inicio = $${i++}`); values.push(data.homeLayout); }
      if (sets.length === 0) return;
      values.push(userId);
      await db.run(`UPDATE planlifedrb.perfis SET ${sets.join(', ')} WHERE user_id = $${i}`, values);
    });
    return this.getProfile(userId, email);
  }

  /** Nome e fuso do usuário lidos do Postgres (usado por buildSystemPrompt etc.). */
  async getUser(userId: string): Promise<{ name: string; timezone: string }> {
    const row = await this.ctx.adb.asService((db) =>
      db.get<{ nome: string; fuso_horario: string }>(
        `SELECT nome, fuso_horario FROM planlifedrb.perfis WHERE user_id = $1 AND ativo = true`,
        [userId],
      ),
    );
    return { name: row?.nome ?? 'usuário', timezone: row?.fuso_horario ?? 'America/Sao_Paulo' };
  }

  /** Lista user_ids ativos (usado internamente por notificações, dashboard etc.). */
  async listUsers(): Promise<{ id: string }[]> {
    return this.ctx.adb.asService((db) =>
      db.all<{ id: string }>(
        `SELECT user_id AS id FROM planlifedrb.perfis WHERE ativo = true`,
      ),
    );
  }

  /** Retorna o fuso do usuário (usado por serviços de agendamento). */
  async userTimezone(userId: string): Promise<string> {
    const row = await this.ctx.adb.asService((db) =>
      db.get<{ fuso_horario: string }>(
        `SELECT fuso_horario FROM planlifedrb.perfis WHERE user_id = $1 AND ativo = true`,
        [userId],
      ),
    );
    return row?.fuso_horario ?? 'America/Sao_Paulo';
  }
}
