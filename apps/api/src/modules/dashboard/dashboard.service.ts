import type { AppContext } from '../../context.js';
import { addDays, startOfWeek, timeToMinutes } from '../../lib/dates.js';
import { userNow } from '../../lib/user-time.js';
import type { FinanceService } from '../finance/finance.service.js';
import type { HabitsService } from '../habits/habits.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { RoutineService } from '../routine/routine.service.js';
import type { VaultService } from '../vault/vault.service.js';

/** Aba "Início": agrega o essencial de todos os módulos numa única chamada. */
export class DashboardService {
  constructor(
    private readonly ctx: AppContext,
    private readonly s: {
      routine: RoutineService;
      habits: HabitsService;
      finance: FinanceService;
      vault: VaultService;
      notifications: NotificationsService;
    },
  ) {}

  /**
   * Meta da semana: hábitos (feitos/meta) e eventos recorrentes da agenda (concluídos/ocorrências),
   * ex.: "Academia 2/5 = 40%". Eventos ligados a hábitos contam só no hábito para não duplicar.
   */
  async weeklyProgress(userId: string) {
    const now = await userNow(this.ctx, userId);
    const weekStart = startOfWeek(now.date);
    const weekEnd = addDays(weekStart, 6);

    const habitList = await this.s.habits.list(userId);
    const habits = habitList.map((h) => ({
      habitId: h.id,
      name: h.name,
      icon: h.icon,
      color: h.color,
      done: h.stats.thisWeek.done,
      target: h.stats.thisWeek.target,
      percent: h.stats.thisWeek.percent,
      expected: h.weekExpected,
    }));

    const groups = new Map<string, { eventId: string; title: string; kind: string; color: string | null; done: number; total: number }>();
    for (const o of await this.s.routine.range(userId, { from: weekStart, to: weekEnd })) {
      if (!o.recurring || o.habitId) continue;
      const g = groups.get(o.eventId) ?? { eventId: o.eventId, title: o.title, kind: o.kind, color: o.color, done: 0, total: 0 };
      g.total++;
      if (o.completed) g.done++;
      groups.set(o.eventId, g);
    }
    const recurring = [...groups.values()].map((g) => ({ ...g, percent: Math.round((g.done / g.total) * 100) }));

    const done = habits.reduce((a, h) => a + Math.min(h.done, h.target), 0) + recurring.reduce((a, r) => a + r.done, 0);
    const target = habits.reduce((a, h) => a + h.target, 0) + recurring.reduce((a, r) => a + r.total, 0);
    return {
      weekStart,
      weekEnd,
      overall: { done, target, percent: target ? Math.round((done / target) * 100) : 0 },
      habits,
      recurring,
    };
  }

  async overview(userId: string) {
    const now = await userNow(this.ctx, userId);
    const userRow = await this.ctx.adb.asService((db) =>
      db.get<{ nome: string; fuso_horario: string }>('SELECT nome, fuso_horario FROM planlifedrb.perfis WHERE user_id = $1 AND ativo = true', [userId]),
    );
    const [today, week, habits, finance, vault, activePlans, notifications] = await Promise.all([
      this.s.routine.day(userId, now.date),
      this.s.routine.range(userId, { from: now.date, to: addDays(now.date, 7) }),
      this.s.habits.today(userId),
      this.s.finance.summary(userId),
      this.s.vault.status(userId),
      this.s.routine.listPlans(userId),
      Promise.all([this.s.notifications.counts(userId), this.s.notifications.list(userId, { unread: true, limit: 5 })]),
    ]);

    const upcoming = week.filter(
      (o) => !o.completed && (o.date > now.date || (o.startTime !== null && timeToMinutes(o.startTime) >= now.minutes)),
    );
    // Em andamento e os que ainda vão começar (1ª sessão no futuro): um plano criado hoje que começa amanhã
    // também aparece. Em andamento primeiro, depois pela data de início.
    const active = activePlans
      .filter((p) => p.endDate >= now.date)
      .sort((a, b) => Number(a.startDate > now.date) - Number(b.startDate > now.date) || a.startDate.localeCompare(b.startDate));

    return {
      user: { name: userRow?.nome ?? '', timezone: userRow?.fuso_horario ?? 'America/Sao_Paulo' },
      now: { date: now.date, time: now.time, weekday: now.weekday },
      greeting: now.minutes < 5 * 60 ? 'Boa noite' : now.minutes < 12 * 60 ? 'Bom dia' : now.minutes < 18 * 60 ? 'Boa tarde' : 'Boa noite',
      routine: {
        today: today.occurrences,
        summary: today.summary,
        next: upcoming[0] ?? null,
        importantThisWeek: week.filter((o) => o.important && !o.completed).slice(0, 5),
      },
      habits: {
        done: habits.done,
        total: habits.total,
        items: habits.habits.map((h) => ({
          id: h.id,
          name: h.name,
          icon: h.icon,
          color: h.color,
          done: h.today.done,
          scheduled: h.today.scheduled,
          streak: h.stats.currentStreak,
          streakUnit: h.stats.streakUnit,
        })),
      },
      weekProgress: await this.weeklyProgress(userId),
      plans: active.map((p) => ({
        id: p.id,
        title: p.title,
        startDate: p.startDate,
        endDate: p.endDate,
        status: p.startDate > now.date ? ('upcoming' as const) : ('active' as const),
        progress: p.stats.progress,
        completedSessions: p.stats.completedSessions,
        totalSessions: p.stats.totalSessions,
        nextSession: p.stats.nextSession,
      })),
      finance: {
        totalBalanceCents: finance.totalBalanceCents,
        month: { month: finance.month.month, incomeCents: finance.month.incomeCents, expenseCents: finance.month.expenseCents, netCents: finance.month.netCents, savingsRate: finance.month.savingsRate },
        reserve: finance.reserve,
        goals: finance.goals.slice(0, 3),
        alerts: finance.alerts,
      },
      vault: {
        configured: vault.configured,
        entryCount: vault.entryCount,
        expiredCount: vault.expiredCount,
        expiringCount: vault.expiringCount,
      },
      notifications: {
        ...notifications[0],
        latest: notifications[1],
      },
    };
  }
}
