import type { AppContext } from '../../context.js';
import { addDays, startOfWeek, timeToMinutes } from '../../lib/dates.js';
import { userNow } from '../../lib/user-time.js';
import type { AuthService } from '../auth/auth.service.js';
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
      auth: AuthService;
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
  weeklyProgress(userId: string) {
    const now = userNow(this.ctx, userId);
    const weekStart = startOfWeek(now.date);
    const weekEnd = addDays(weekStart, 6);

    const habits = this.s.habits.list(userId).map((h) => ({
      habitId: h.id,
      name: h.name,
      icon: h.icon,
      color: h.color,
      done: h.stats.thisWeek.done,
      target: h.stats.thisWeek.target,
      percent: h.stats.thisWeek.percent,
    }));

    const groups = new Map<string, { eventId: string; title: string; kind: string; color: string | null; done: number; total: number }>();
    for (const o of this.s.routine.range(userId, { from: weekStart, to: weekEnd })) {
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

  overview(userId: string) {
    const now = userNow(this.ctx, userId);
    const user = this.s.auth.getUser(userId);
    const today = this.s.routine.day(userId, now.date);
    const week = this.s.routine.range(userId, { from: now.date, to: addDays(now.date, 7) });

    const upcoming = week.filter(
      (o) => !o.completed && (o.date > now.date || (o.startTime !== null && timeToMinutes(o.startTime) >= now.minutes)),
    );
    const habits = this.s.habits.today(userId);
    const finance = this.s.finance.summary(userId);
    const vault = this.s.vault.status(userId);
    const activePlans = this.s.routine.listPlans(userId).filter((p) => p.startDate <= now.date && p.endDate >= now.date);

    return {
      user: { name: user.name, timezone: user.timezone },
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
      weekProgress: this.weeklyProgress(userId),
      plans: activePlans.map((p) => ({ id: p.id, title: p.title, endDate: p.endDate, progress: p.stats.progress, nextSession: p.stats.nextSession })),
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
        ...this.s.notifications.counts(userId),
        latest: this.s.notifications.list(userId, { unread: true, limit: 5 }),
      },
    };
  }
}
