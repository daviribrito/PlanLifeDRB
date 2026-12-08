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

export class NotificationsService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly ctx: AppContext,
    private readonly deps: { routine: RoutineService; habits: HabitsService; finance: FinanceService; vault: VaultService },
  ) {}

  /** Calcula o que deveria ser notificado agora (puro em relação ao banco de notificações). */
  candidates(userId: string): NotificationCandidate[] {
    const now = userNow(this.ctx, userId);
    const tomorrow = addDays(now.date, 1);
    const out: NotificationCandidate[] = [];

    // 1) Agenda: próximos eventos, importantes (hoje/amanhã) e tarefas atrasadas
    for (const o of this.deps.routine.range(userId, { from: now.date, to: tomorrow })) {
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
    for (const h of this.deps.habits.list(userId)) {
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
    const vault = this.deps.vault.expiryCounts(userId);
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
    for (const c of this.deps.finance.monthReport(userId, month).categories) {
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
    for (const g of this.deps.finance.listGoals(userId)) {
      if (g.progress.status === 'completed' || !g.deadline) continue;
      const daysLeft = diffDays(now.date, g.deadline);
      if (daysLeft >= 0 && daysLeft <= 30) {
        out.push({
          type: 'goal_deadline',
          title: `Meta "${g.name}" vence em ${daysLeft} dia(s)`,
          body: `${g.progress.percent}% concluída`,
          link: `/financas/metas/${g.id}`,
          severity: 'warning',
          dedupeKey: `goal-deadline:${g.id}:${g.deadline}`,
        });
      } else if (g.progress.status === 'behind' || g.progress.status === 'overdue') {
        out.push({
          type: 'goal_behind',
          title: `Meta "${g.name}" está atrasada`,
          body: g.progress.requiredMonthlyCents ? `Aporte necessário: ${formatBRL(g.progress.requiredMonthlyCents)}/mês` : undefined,
          link: `/financas/metas/${g.id}`,
          severity: 'info',
          dedupeKey: `goal-behind:${g.id}:${month}`,
        });
      }
    }
    return out;
  }

  /** Gera e persiste notificações novas (idempotente via dedupe_key). */
  generate(userId: string): number {
    let created = 0;
    const now = nowIso(this.ctx);
    this.ctx.db.transaction(() => {
      for (const c of this.candidates(userId)) {
        const r = this.ctx.db.run(
          `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link, severity, dedupe_key, due_at, read_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
          [randomUUID(), userId, c.type, c.title, c.body ?? null, c.link ?? null, c.severity, c.dedupeKey, c.dueAt ?? null, now],
        );
        created += r.changes;
      }
    });
    return created;
  }

  generateForAll(): number {
    const users = this.ctx.db.all<{ id: string }>('SELECT id FROM users');
    return users.reduce((acc, u) => acc + this.generate(u.id), 0);
  }

  list(userId: string, opts: { unread?: boolean; limit?: number } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
    return this.ctx.db
      .all<NotificationRow>(
        `SELECT * FROM notifications WHERE user_id = ? ${opts.unread ? 'AND read_at IS NULL' : ''}
         ORDER BY read_at IS NOT NULL, created_at DESC, rowid DESC LIMIT ?`,
        [userId, limit],
      )
      .map(toNotification);
  }

  counts(userId: string) {
    const r = this.ctx.db.get<{ unread: number; critical: number }>(
      `SELECT COUNT(*) AS unread, SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critical
       FROM notifications WHERE user_id = ? AND read_at IS NULL`,
      [userId],
    )!;
    return { unread: r.unread, critical: r.critical ?? 0 };
  }

  markRead(userId: string, id: string, read = true) {
    const r = this.ctx.db.run(`UPDATE notifications SET read_at = ${read ? '?' : 'NULL'} WHERE id = ? AND user_id = ?`, read ? [nowIso(this.ctx), id, userId] : [id, userId]);
    if (!r.changes) throw notFound('Notificação');
    return toNotification(this.ctx.db.get<NotificationRow>('SELECT * FROM notifications WHERE id = ?', [id])!);
  }

  markAllRead(userId: string) {
    return this.ctx.db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [nowIso(this.ctx), userId]).changes;
  }

  delete(userId: string, id: string) {
    if (!this.ctx.db.run('DELETE FROM notifications WHERE id = ? AND user_id = ?', [id, userId]).changes) throw notFound('Notificação');
  }

  /** Remove lidas com mais de 30 dias. */
  prune(): number {
    const cutoff = new Date(this.ctx.clock.now().getTime() - 30 * 86_400_000).toISOString();
    return this.ctx.db.run('DELETE FROM notifications WHERE read_at IS NOT NULL AND read_at < ?', [cutoff]).changes;
  }

  startScheduler(onError: (err: unknown) => void = () => {}) {
    if (this.timer) return;
    const tick = () => {
      try {
        this.generateForAll();
        this.prune();
      } catch (err) {
        onError(err);
      }
    };
    tick();
    this.timer = setInterval(tick, this.ctx.config.notificationIntervalSeconds * 1000);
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
