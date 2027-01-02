import { randomUUID } from 'node:crypto';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { addDays, diffDays, monthKey, startOfWeek, timeToMinutes } from '../../lib/dates.js';
import { notFound } from '../../lib/errors.js';
import { userNow } from '../../lib/user-time.js';
import type { FinanceService } from '../finance/finance.service.js';
import type { HabitsService } from '../habits/habits.service.js';
import type { RoutineService } from '../routine/routine.service.js';
import type { VaultService } from '../vault/vault.service.js';

export type Severity = 'info' | 'warning' | 'critical';
export type NotificationType =
  | 'event_upcoming'
  | 'event_important'
  | 'task_overdue'
  | 'habit_pending'
  | 'vault_expired'
  | 'vault_expiring'
  /** Auditoria do Cofre (reset, novos códigos) — gravado pelo VaultService, não pelo gerador (ADR 0006). */
  | 'vault_security'
  | 'budget_over'
  | 'goal_deadline'
  | 'goal_behind';

export interface NotificationCandidate {
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
  severity: Severity;
  dedupeKey: string;
  dueAt?: string;
}

interface NotificationRow {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  severity: Severity;
  due_at: string | null;
  read_at: string | null;
  created_at: string;
}

const toNotification = (r: NotificationRow) => ({
  id: r.id,
  type: r.type,
  title: r.title,
  body: r.body,
  link: r.link,
  severity: r.severity,
  dueAt: r.due_at,
  read: r.read_at !== null,
  readAt: r.read_at,
  createdAt: r.created_at,
});

/** Horário padrão para lembrar hábitos sem horário definido. */
const DEFAULT_HABIT_REMINDER = '20:00';
/** Antecedência padrão para avisar de eventos sem lembrete definido. */
const DEFAULT_EVENT_REMINDER = 15;
/** Avisos de meta abrem Finanças na seção de metas (o front não tem tela por meta; BUG-005). */
export const GOALS_LINK = '/financas#metas';

export class NotificationsService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly deps: { routine: RoutineService; habits: HabitsService; finance: FinanceService; vault: VaultService },
  ) {}

  /** Calcula o que deveria ser notificado agora (puro em relação ao banco de notificações). */
  async candidates(userId: string): Promise<NotificationCandidate[]> {
    const now = await userNow(this.ctx, userId);
    const tomorrow = addDays(now.date, 1);
    const out: NotificationCandidate[] = [];

    // 1) Agenda: próximos eventos, importantes (hoje/amanhã) e tarefas atrasadas
    for (const o of await this.deps.routine.range(userId, { from: now.date, to: tomorrow })) {
      if (o.completed) continue;
      const isToday = o.date === now.date;
      const when = o.startTime ? ` às ${o.startTime}` : '';
      const link = `/rotina?date=${o.date}`;

      if (isToday && o.startTime) {
        const minutesTo = timeToMinutes(o.startTime) - now.minutes;
        const lead = o.reminderMinutes ?? DEFAULT_EVENT_REMINDER;
        if (minutesTo >= 0 && minutesTo <= lead) {
          out.push({
            type: 'event_upcoming',
            title: minutesTo === 0 ? `Agora: ${o.title}` : `Em ${minutesTo} min: ${o.title}`,
            body: o.endTime ? `${o.startTime}–${o.endTime}` : undefined,
            link,
            severity: o.important ? 'warning' : 'info',
            dedupeKey: `event:${o.eventId}:${o.date}`,
            dueAt: `${o.date}T${o.startTime}`,
          });
        }
      }
      if (o.important) {
        out.push({
          type: 'event_important',
          title: `${isToday ? 'Hoje' : 'Amanhã'}${when}: ${o.title}`,
          body: o.description ?? undefined,
          link,
          severity: 'warning',
          dedupeKey: `important:${o.eventId}:${o.date}`,
          dueAt: `${o.date}T${o.startTime ?? '00:00'}`,
        });
      }
      const deadline = o.endTime ?? o.startTime;
      if (isToday && o.kind === 'task' && deadline && timeToMinutes(deadline) < now.minutes) {
        out.push({
          type: 'task_overdue',
          title: `Tarefa pendente: ${o.title}`,
          body: `Prevista para ${deadline}`,
          link,
          severity: 'warning',
          dedupeKey: `task-overdue:${o.eventId}:${o.date}`,
        });
      }
    }

    // 2) Hábitos programados hoje e ainda não feitos, após o horário de lembrete
    for (const h of await this.deps.habits.list(userId)) {
      if (!h.today.scheduled || h.today.done || h.frequencyType === 'times_per_week') continue;
      if (now.minutes < timeToMinutes(h.reminderTime ?? DEFAULT_HABIT_REMINDER)) continue;
      out.push({
        type: 'habit_pending',
        title: `Hábito pendente: ${h.name}`,
        body: h.stats.currentStreak > 0 ? `Não perca sua sequência de ${h.stats.currentStreak} dia(s)!` : undefined,
        link: '/habitos',
        severity: 'info',
        dedupeKey: `habit:${h.id}:${now.date}`,
      });
    }

    // 3) Cofre: senhas vencidas (90+ dias) e vencendo — lembrete semanal
    const week = startOfWeek(now.date);
    const vault = await this.deps.vault.expiryCounts(userId);
    if (vault.expiredCount > 0) {
      out.push({
        type: 'vault_expired',
        title: `${vault.expiredCount} senha(s) vencida(s) no cofre`,
        body: 'Senhas criadas/alteradas há mais tempo que o prazo de rotação. Troque-as o quanto antes.',
        link: '/cofre?status=expired',
        severity: 'critical',
        dedupeKey: `vault-expired:${week}:${vault.expiredCount}`,
      });
    }
    if (vault.expiringCount > 0) {
      out.push({
        type: 'vault_expiring',
        title: `${vault.expiringCount} senha(s) vencendo em breve`,
        link: '/cofre?status=expiring',
        severity: 'warning',
        dedupeKey: `vault-expiring:${week}:${vault.expiringCount}`,
      });
    }

    // 4) Finanças: orçamento estourado, metas com prazo próximo ou atrasadas
    const month = monthKey(now.date);
    for (const c of (await this.deps.finance.monthReport(userId, month)).categories) {
      if (c.status !== 'over') continue;
      out.push({
        type: 'budget_over',
        title: `Orçamento de ${c.category} estourado`,
        body: `${c.percentUsed}% do limite usado em ${monthLabel(month)}`,
        link: `/financas?month=${month}`,
        severity: 'warning',
        dedupeKey: `budget-over:${month}:${c.category}`,
      });
    }
    for (const g of await this.deps.finance.listGoals(userId)) {
      if (g.progress.status === 'completed' || !g.deadline) continue;
      const daysLeft = diffDays(now.date, g.deadline);
      if (daysLeft >= 0 && daysLeft <= 30) {
        out.push({
          type: 'goal_deadline',
          title: `Meta "${g.name}" vence em ${daysLeft} dia(s)`,
          body: `${g.progress.percent}% concluída`,
          link: GOALS_LINK,
          severity: 'warning',
          dedupeKey: `goal-deadline:${g.id}:${g.deadline}`,
        });
      } else if (g.progress.status === 'behind' || g.progress.status === 'overdue') {
        out.push({
          type: 'goal_behind',
          title: `Meta "${g.name}" está atrasada`,
          body: g.progress.requiredMonthlyCents ? `Aporte necessário: ${formatBRL(g.progress.requiredMonthlyCents)}/mês` : undefined,
          link: GOALS_LINK,
          severity: 'info',
          dedupeKey: `goal-behind:${g.id}:${month}`,
        });
      }
    }
    return out;
  }

  /** Gera e persiste notificações novas (idempotente via dedupe_key). */
  async generate(userId: string): Promise<number> {
    let created = 0;
    const now = nowIso(this.ctx);
    const candidates = await this.candidates(userId);
    await this.ctx.adb.asService(async (_db) => {
      for (const c of candidates) {
        const rows = await this.ctx.adb.asService((db) =>
          db.all<{ id: string }>(
            `INSERT INTO planlifedrb.notifications (id, user_id, type, title, body, link, severity, dedupe_key, due_at, read_at, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10)
             ON CONFLICT DO NOTHING
             RETURNING id`,
            [randomUUID(), userId, c.type, c.title, c.body ?? null, c.link ?? null, c.severity, c.dedupeKey, c.dueAt ?? null, now],
          ),
        );
        created += rows.length;
      }
    });
    return created;
  }

  async generateForAll(): Promise<number> {
    const users = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>('SELECT user_id AS id FROM planlifedrb.perfis WHERE ativo = true'),
    );
    let total = 0;
    for (const u of users) total += await this.generate(u.id);
    return total;
  }

  async list(userId: string, opts: { unread?: boolean; limit?: number } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<NotificationRow>(
        `SELECT * FROM planlifedrb.notifications WHERE user_id = $1 ${opts.unread ? 'AND read_at IS NULL' : ''}
         ORDER BY read_at IS NOT NULL, created_at DESC, id DESC LIMIT $2`,
        [userId, limit],
      ),
    );
    return rows.map(toNotification);
  }

  async counts(userId: string) {
    const r = await this.ctx.adb.asService((db) =>
      db.get<{ unread: number; critical: number }>(
        `SELECT COUNT(*)::int AS unread, SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END)::int AS critical
         FROM planlifedrb.notifications WHERE user_id = $1 AND read_at IS NULL`,
        [userId],
      ),
    );
    return { unread: r?.unread ?? 0, critical: r?.critical ?? 0 };
  }

  async markRead(userId: string, id: string, read = true) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<NotificationRow>(
        `UPDATE planlifedrb.notifications SET read_at = ${read ? '$1' : 'NULL'} WHERE id = ${read ? '$2' : '$1'} AND user_id = ${read ? '$3' : '$2'} RETURNING *`,
        read ? [nowIso(this.ctx), id, userId] : [id, userId],
      ),
    );
    if (!rows.length) throw notFound('Notificação');
    return toNotification(rows[0]!);
  }

  async markAllRead(userId: string) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>(
        'UPDATE planlifedrb.notifications SET read_at = $1 WHERE user_id = $2 AND read_at IS NULL RETURNING id',
        [nowIso(this.ctx), userId],
      ),
    );
    return rows.length;
  }

  async delete(userId: string, id: string) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>('DELETE FROM planlifedrb.notifications WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]),
    );
    if (!rows.length) throw notFound('Notificação');
  }

  /** Remove lidas com mais de 30 dias. */
  async prune(): Promise<number> {
    const cutoff = new Date(this.ctx.clock.now().getTime() - 30 * 86_400_000).toISOString();
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>('DELETE FROM planlifedrb.notifications WHERE read_at IS NOT NULL AND read_at < $1 RETURNING id', [cutoff]),
    );
    return rows.length;
  }

  startScheduler(onError: (err: unknown) => void = () => {}) {
    if (this.timer) return;
    const tick = async () => {
      try {
        await this.generateForAll();
        await this.prune();
      } catch (err) {
        onError(err);
      }
    };
    void tick();
    this.timer = setInterval(() => void tick(), this.ctx.config.notificationIntervalSeconds * 1000);
    this.timer.unref();
  }

  stopScheduler() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
/** "2026-11" → "novembro" */
export const monthLabel = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;

// Formatter único: toLocaleString com opções cria um Intl.NumberFormat novo a cada chamada.
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatBRL = (cents: number) => brl.format(cents / 100);
