import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { parseJson } from '../../db/database.js';
import { DATE_RE, TIME_RE, addDays, diffDays, isValidDate, startOfWeek, timeToMinutes } from '../../lib/dates.js';
import { badRequest, notFound, parse } from '../../lib/errors.js';
import { userNow } from '../../lib/user-time.js';
import { buildStudyPlan, type StudyPlanResult, studyPlanSchema } from './planner.js';
import { type Recurrence, expandOccurrences, isOccurrence, recurrenceSchema } from './recurrence.js';

const date = z.string().regex(DATE_RE, 'Formato YYYY-MM-DD').refine(isValidDate, 'Data inválida');
const time = z.string().regex(TIME_RE, 'Formato HH:mm');

export const EVENT_KINDS = ['event', 'task', 'study', 'workout', 'habit', 'reminder'] as const;

const eventFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).nullish(),
  kind: z.enum(EVENT_KINDS),
  category: z.string().max(60).nullish(),
  color: z.string().max(30).nullish(),
  date,
  /** null/ausente = dia inteiro */
  startTime: time.nullish(),
  endTime: time.nullish(),
  recurrence: recurrenceSchema.nullish(),
  important: z.boolean(),
  reminderMinutes: z.number().int().min(0).max(10080).nullish(),
};

export const createEventSchema = z.object({
  ...eventFields,
  kind: eventFields.kind.default('event'),
  important: eventFields.important.default(false),
});
export const updateEventSchema = z.object(eventFields).partial();
export type CreateEventInput = z.input<typeof createEventSchema>;

export const scopeSchema = z.object({
  scope: z.enum(['all', 'this', 'following']).default('all'),
  occurrence: date.optional(),
});

export const rangeSchema = z.object({ from: date, to: date }).refine((r) => r.to >= r.from && diffDays(r.from, r.to) <= 366, {
  message: 'Intervalo inválido (máximo 366 dias)',
});

export interface EventDefinition {
  id: string;
  title: string;
  description: string | null;
  kind: (typeof EVENT_KINDS)[number];
  category: string | null;
  color: string | null;
  date: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  recurrence: Recurrence | null;
  important: boolean;
  reminderMinutes: number | null;
  planId: string | null;
  habitId: string | null;
  exceptions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Occurrence {
  eventId: string;
  date: string;
  title: string;
  description: string | null;
  kind: EventDefinition['kind'];
  category: string | null;
  color: string | null;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  important: boolean;
  reminderMinutes: number | null;
  recurring: boolean;
  planId: string | null;
  habitId: string | null;
  completed: boolean;
}

interface EventRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  kind: EventDefinition['kind'];
  category: string | null;
  color: string | null;
  date: string;
  start_time: string | null;
  end_time: string | null;
  recurrence: string | null;
  important: number;
  reminder_minutes: number | null;
  plan_id: string | null;
  habit_id: string | null;
  created_at: string;
  updated_at: string;
}

interface PlanRow {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  start_date: string;
  end_date: string;
  source: string;
  meta: string | null;
  created_at: string;
}

export interface Plan {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  startDate: string;
  endDate: string;
  source: 'manual' | 'ai';
  meta: Record<string, unknown>;
  createdAt: string;
  stats: { totalSessions: number; completedSessions: number; progress: number; nextSession: Occurrence | null };
}

type EventData = z.infer<typeof createEventSchema>;
type HabitLink = (userId: string, habitId: string, date: string, done: boolean) => void;

function validateEventData(d: Partial<EventData> & { date: string }) {
  if (d.endTime && !d.startTime) throw badRequest('endTime exige startTime');
  if (d.startTime && d.endTime && timeToMinutes(d.endTime) <= timeToMinutes(d.startTime)) {
    throw badRequest('endTime deve ser depois de startTime');
  }
  if (d.recurrence?.until && d.recurrence.until < d.date) throw badRequest('recurrence.until é anterior à data do evento');
}

export class RoutineService {
  private habitLink: HabitLink | null = null;

  constructor(private readonly ctx: AppContext) {}

  /** Liga a conclusão de eventos de hábito ao check-in do hábito (configurado na composição). */
  setHabitLink(fn: HabitLink): void {
    this.habitLink = fn;
  }

  // ---------------------------------------------------------------- eventos

  createEvent(userId: string, input: unknown, links: { planId?: string; habitId?: string } = {}): EventDefinition {
    const d = parse(createEventSchema, input);
    validateEventData(d);
    const id = randomUUID();
    const now = nowIso(this.ctx);
    this.ctx.db.run(
      `INSERT INTO events (id, user_id, title, description, kind, category, color, date, start_time, end_time,
         recurrence, important, reminder_minutes, plan_id, habit_id, created_at, updated_at)
       VALUES (@id, @userId, @title, @description, @kind, @category, @color, @date, @startTime, @endTime,
         @recurrence, @important, @reminderMinutes, @planId, @habitId, @now, @now)`,
      {
        id,
        userId,
        title: d.title,
        description: d.description,
        kind: d.kind,
        category: d.category,
        color: d.color,
        date: d.date,
        startTime: d.startTime,
        endTime: d.startTime ? d.endTime : null,
        recurrence: d.recurrence ?? null,
        important: d.important,
        reminderMinutes: d.reminderMinutes,
        planId: links.planId,
        habitId: links.habitId,
        now,
      },
    );
    return this.getEvent(userId, id);
  }

  getEvent(userId: string, id: string): EventDefinition {
    const row = this.ctx.db.get<EventRow>('SELECT * FROM events WHERE id = ? AND user_id = ?', [id, userId]);
    if (!row) throw notFound('Evento');
    return this.toDefinition(row, this.exceptionsOf([row.id]).get(row.id) ?? []);
  }

  listEvents(userId: string, filter: { planId?: string; habitId?: string } = {}): EventDefinition[] {
    const rows = this.ctx.db.all<EventRow>(
      `SELECT * FROM events WHERE user_id = @userId
         AND (@planId IS NULL OR plan_id = @planId) AND (@habitId IS NULL OR habit_id = @habitId)
       ORDER BY date, start_time`,
      { userId, planId: filter.planId, habitId: filter.habitId },
    );
    const ex = this.exceptionsOf(rows.map((r) => r.id));
    return rows.map((r) => this.toDefinition(r, ex.get(r.id) ?? []));
  }

  updateEvent(userId: string, id: string, input: unknown, scopeInput: unknown = {}): EventDefinition {
    const patch = parse(updateEventSchema, input);
    const { scope, occurrence } = parse(scopeSchema, scopeInput);
    const current = this.getEvent(userId, id);
    const merged = this.merge(current, patch);

    if (scope === 'all' || !current.recurrence) {
      validateEventData(merged);
      this.ctx.db.run(
        `UPDATE events SET title=@title, description=@description, kind=@kind, category=@category, color=@color,
           date=@date, start_time=@startTime, end_time=@endTime, recurrence=@recurrence, important=@important,
           reminder_minutes=@reminderMinutes, updated_at=@now WHERE id=@id`,
        { ...merged, endTime: merged.startTime ? merged.endTime : null, recurrence: merged.recurrence ?? null, now: nowIso(this.ctx), id },
      );
      return this.getEvent(userId, id);
    }

    if (!occurrence) throw badRequest('Informe "occurrence" para editar uma ocorrência');
    this.assertOccurrence(current, occurrence);

    return this.ctx.db.transaction(() => {
      if (scope === 'this') {
        this.ctx.db.run('INSERT OR IGNORE INTO event_exceptions (event_id, date) VALUES (?, ?)', [id, occurrence]);
        const single = this.createEvent(
          userId,
          { ...merged, date: patch.date ?? occurrence, recurrence: null },
          { planId: current.planId ?? undefined, habitId: current.habitId ?? undefined },
        );
        this.moveCompletions(id, single.id, occurrence, occurrence, patch.date ?? occurrence);
        return single;
      }
      // following
      if (occurrence === current.date) return this.updateEvent(userId, id, input, { scope: 'all' });
      const newRecurrence = patch.recurrence !== undefined ? patch.recurrence : this.remainingRecurrence(current, occurrence);
      this.truncateBefore(current, occurrence);
      const next = this.createEvent(
        userId,
        { ...merged, date: patch.date ?? occurrence, recurrence: newRecurrence },
        { planId: current.planId ?? undefined, habitId: current.habitId ?? undefined },
      );
      this.ctx.db.run('UPDATE event_completions SET event_id = ? WHERE event_id = ? AND date >= ?', [next.id, id, occurrence]);
      this.ctx.db.run('UPDATE event_exceptions SET event_id = ? WHERE event_id = ? AND date >= ?', [next.id, id, occurrence]);
      return this.getEvent(userId, next.id);
    });
  }

  deleteEvent(userId: string, id: string, scopeInput: unknown = {}): void {
    const { scope, occurrence } = parse(scopeSchema, scopeInput);
    const current = this.getEvent(userId, id);
    if (scope === 'all' || !current.recurrence) {
      this.ctx.db.run('DELETE FROM events WHERE id = ?', [id]);
      return;
    }
    if (!occurrence) throw badRequest('Informe "occurrence" para excluir uma ocorrência');
    this.assertOccurrence(current, occurrence);
    this.ctx.db.transaction(() => {
      if (scope === 'this') {
        this.ctx.db.run('INSERT OR IGNORE INTO event_exceptions (event_id, date) VALUES (?, ?)', [id, occurrence]);
        this.ctx.db.run('DELETE FROM event_completions WHERE event_id = ? AND date = ?', [id, occurrence]);
      } else if (occurrence <= current.date) {
        this.ctx.db.run('DELETE FROM events WHERE id = ?', [id]);
      } else {
        this.truncateBefore(current, occurrence);
        this.ctx.db.run('DELETE FROM event_completions WHERE event_id = ? AND date >= ?', [id, occurrence]);
      }
    });
  }

  // ---------------------------------------------------------------- visões

  range(userId: string, input: unknown, filter: { planId?: string } = {}): Occurrence[] {
    const { from, to } = parse(rangeSchema, input);
    const rows = this.ctx.db.all<EventRow>(
      `SELECT * FROM events WHERE user_id = @userId AND date <= @to
         AND (recurrence IS NOT NULL OR date >= @from)
         AND (@planId IS NULL OR plan_id = @planId)`,
      { userId, from, to, planId: filter.planId },
    );
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const exceptions = this.exceptionsOf(ids);
    const completions = this.completionsOf(ids, from, to);
    const out: Occurrence[] = [];
    for (const row of rows) {
      const def = this.toDefinition(row, exceptions.get(row.id) ?? []);
      for (const d of expandOccurrences(def, from, to)) {
        out.push(this.toOccurrence(def, d, completions.has(`${row.id}|${d}`)));
      }
    }
    return out.sort(compareOccurrences);
  }

  day(userId: string, dateInput?: string) {
    const d = dateInput ?? userNow(this.ctx, userId).date;
    parse(date, d);
    const occurrences = this.range(userId, { from: d, to: d });
    const actionable = occurrences.filter((o) => o.kind !== 'event');
    return {
      date: d,
      occurrences,
      summary: {
        total: occurrences.length,
        completed: occurrences.filter((o) => o.completed).length,
        pendingTasks: actionable.filter((o) => !o.completed).length,
        plannedMinutes: occurrences.reduce(
          (acc, o) => acc + (o.startTime && o.endTime ? timeToMinutes(o.endTime) - timeToMinutes(o.startTime) : 0),
          0,
        ),
      },
    };
  }

  week(userId: string, dateInput?: string) {
    const today = userNow(this.ctx, userId).date;
    const ref = dateInput ?? today;
    parse(date, ref);
    const weekStart = startOfWeek(ref);
    const weekEnd = addDays(weekStart, 6);
    const all = this.range(userId, { from: weekStart, to: weekEnd });
    const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(weekStart, i), weekday: (i + 1) % 7, occurrences: [] as Occurrence[] }));
    // Um passe agrupando por dia (antes: 7 filter() sobre a semana inteira). `all` já vem ordenado,
    // então a ordem dentro de cada dia é a mesma.
    const byDate = new Map(days.map((d) => [d.date, d.occurrences]));
    for (const o of all) byDate.get(o.date)?.push(o);
    return { weekStart, weekEnd, today, days };
  }

  /** Ocorrências que se sobrepõem a um intervalo de horário num dia. */
  conflicts(userId: string, d: string, startTime: string, endTime: string, ignoreEventId?: string): Occurrence[] {
    const s = timeToMinutes(startTime);
    const e = timeToMinutes(endTime);
    return this.range(userId, { from: d, to: d }).filter(
      (o) =>
        o.eventId !== ignoreEventId &&
        o.startTime &&
        o.endTime &&
        timeToMinutes(o.startTime) < e &&
        timeToMinutes(o.endTime) > s,
    );
  }

  // ---------------------------------------------------------------- conclusão

  setCompleted(userId: string, eventId: string, occurrenceDate: string, completed: boolean): Occurrence {
    parse(date, occurrenceDate);
    const def = this.getEvent(userId, eventId);
    this.assertOccurrence(def, occurrenceDate);
    this.ctx.db.transaction(() => {
      if (completed) {
        this.ctx.db.run('INSERT OR IGNORE INTO event_completions (event_id, date, completed_at) VALUES (?, ?, ?)', [
          eventId,
          occurrenceDate,
          nowIso(this.ctx),
        ]);
      } else {
        this.ctx.db.run('DELETE FROM event_completions WHERE event_id = ? AND date = ?', [eventId, occurrenceDate]);
      }
      if (def.habitId && this.habitLink) this.habitLink(userId, def.habitId, occurrenceDate, completed);
    });
    return this.toOccurrence(def, occurrenceDate, completed);
  }

  // ---------------------------------------------------------------- planos

  previewStudyPlan(userId: string, input: unknown): StudyPlanResult & { conflicts: { date: string; with: string[] }[] } {
    const data = parse(studyPlanSchema, input);
    let result: StudyPlanResult;
    try {
      result = buildStudyPlan(data, userNow(this.ctx, userId).date);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
    const conflicts: { date: string; with: string[] }[] = [];
    if (result.sessions.length) {
      const existing = this.range(userId, { from: result.startDate, to: result.endDate });
      const s = timeToMinutes(data.startTime);
      const e = timeToMinutes(data.endTime);
      const byDate = new Map<string, Occurrence[]>();
      for (const o of existing) {
        const list = byDate.get(o.date);
        if (list) list.push(o);
        else byDate.set(o.date, [o]);
      }
      for (const session of result.sessions) {
        const clash = (byDate.get(session.date) ?? []).filter(
          (o) => o.startTime && o.endTime && timeToMinutes(o.startTime) < e && timeToMinutes(o.endTime) > s,
        );
        if (clash.length) conflicts.push({ date: session.date, with: clash.map((c) => c.title) });
      }
    }
    return { ...result, conflicts };
  }

  createStudyPlan(userId: string, input: unknown, source: 'manual' | 'ai' = 'manual'): { plan: Plan; preview: ReturnType<RoutineService['previewStudyPlan']> } {
    const data = parse(studyPlanSchema, input);
    const preview = this.previewStudyPlan(userId, data);
    if (preview.sessions.length === 0) throw badRequest(preview.warnings[0] ?? 'Nenhuma sessão gerada');

    const planId = randomUUID();
    this.ctx.db.transaction(() => {
      this.ctx.db.run(
        `INSERT INTO plans (id, user_id, title, description, kind, start_date, end_date, source, meta, created_at)
         VALUES (?, ?, ?, ?, 'study', ?, ?, ?, ?, ?)`,
        [
          planId,
          userId,
          data.title,
          data.description ?? null,
          preview.startDate,
          preview.endDate,
          source,
          JSON.stringify({ weekdays: data.weekdays, startTime: data.startTime, endTime: data.endTime, topics: data.topics.length, reviewEvery: data.reviewEvery ?? null }),
          nowIso(this.ctx),
        ],
      );
      const common = {
        kind: 'study' as const,
        category: data.category,
        color: data.color,
        startTime: data.startTime,
        endTime: data.endTime,
        important: data.important,
        reminderMinutes: data.reminderMinutes ?? 15,
      };
      if (preview.recurring) {
        const ev = this.createEvent(
          userId,
          {
            ...common,
            title: data.title,
            description: data.description,
            date: preview.sessions[0]!.date,
            recurrence: { freq: 'weekly', interval: 1, byWeekday: data.weekdays, until: preview.endDate },
          },
          { planId },
        );
        for (const skipped of data.skipDates) {
          this.ctx.db.run('INSERT OR IGNORE INTO event_exceptions (event_id, date) VALUES (?, ?)', [ev.id, skipped]);
        }
      } else {
        for (const s of preview.sessions) {
          this.createEvent(userId, { ...common, title: s.title, description: s.description || null, date: s.date }, { planId });
        }
      }
    });
    return { plan: this.getPlan(userId, planId), preview };
  }

  /** Cria um plano genérico (usado por hábitos/IA para agrupar eventos). */
  createPlanRecord(userId: string, p: { title: string; description?: string | null; kind: string; startDate: string; endDate: string; source: 'manual' | 'ai'; meta?: unknown }): string {
    const id = randomUUID();
    this.ctx.db.run(
      `INSERT INTO plans (id, user_id, title, description, kind, start_date, end_date, source, meta, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, p.title, p.description ?? null, p.kind, p.startDate, p.endDate, p.source, JSON.stringify(p.meta ?? {}), nowIso(this.ctx)],
    );
    return id;
  }

  listPlans(userId: string): Plan[] {
    const rows = this.ctx.db.all<PlanRow>('SELECT * FROM plans WHERE user_id = ? ORDER BY start_date DESC', [userId]);
    if (rows.length === 0) return [];
    const today = userNow(this.ctx, userId).date; // uma vez por listagem, não uma por plano
    return rows.map((r) => this.toPlan(userId, r, today));
  }

  getPlan(userId: string, id: string): Plan {
    const row = this.ctx.db.get<PlanRow>('SELECT * FROM plans WHERE id = ? AND user_id = ?', [id, userId]);
    if (!row) throw notFound('Plano');
    return this.toPlan(userId, row, userNow(this.ctx, userId).date);
  }

  planSessions(userId: string, id: string): Occurrence[] {
    const plan = this.getPlan(userId, id);
    return this.range(userId, { from: plan.startDate, to: plan.endDate }, { planId: id });
  }

  deletePlan(userId: string, id: string): void {
    this.getPlan(userId, id);
    this.ctx.db.run('DELETE FROM plans WHERE id = ?', [id]); // eventos caem em cascata
  }

  // ---------------------------------------------------------------- internos

  private toPlan(userId: string, r: PlanRow, today: string): Plan {
    const sessions = this.range(userId, { from: r.start_date, to: clampRangeEnd(r.start_date, r.end_date) }, { planId: r.id });
    const completed = sessions.filter((s) => s.completed).length;
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      kind: r.kind,
      startDate: r.start_date,
      endDate: r.end_date,
      source: r.source as Plan['source'],
      meta: parseJson(r.meta, {}),
      createdAt: r.created_at,
      stats: {
        totalSessions: sessions.length,
        completedSessions: completed,
        progress: sessions.length ? Math.round((completed / sessions.length) * 100) : 0,
        nextSession: sessions.find((s) => s.date >= today && !s.completed) ?? null,
      },
    };
  }

  private merge(current: EventDefinition, patch: z.infer<typeof updateEventSchema>): EventData {
    return {
      title: patch.title ?? current.title,
      description: patch.description !== undefined ? patch.description : current.description,
      kind: patch.kind ?? current.kind,
      category: patch.category !== undefined ? patch.category : current.category,
      color: patch.color !== undefined ? patch.color : current.color,
      date: patch.date ?? current.date,
      startTime: patch.startTime !== undefined ? patch.startTime : current.startTime,
      endTime: patch.endTime !== undefined ? patch.endTime : current.endTime,
      recurrence: patch.recurrence !== undefined ? patch.recurrence : current.recurrence,
      important: patch.important ?? current.important,
      reminderMinutes: patch.reminderMinutes !== undefined ? patch.reminderMinutes : current.reminderMinutes,
    };
  }

  private assertOccurrence(def: EventDefinition, d: string): void {
    if (!isOccurrence({ date: def.date, recurrence: def.recurrence, exceptions: [] }, d) || def.exceptions.includes(d)) {
      throw badRequest(`${d} não é uma ocorrência deste evento`);
    }
  }

  /** Encerra a série no dia anterior a `occurrence`. */
  private truncateBefore(def: EventDefinition, occurrence: string): void {
    const { count: _count, ...rest } = def.recurrence!;
    const recurrence = { ...rest, until: addDays(occurrence, -1) };
    this.ctx.db.run('UPDATE events SET recurrence = ?, updated_at = ? WHERE id = ?', [JSON.stringify(recurrence), nowIso(this.ctx), def.id]);
  }

  private remainingRecurrence(def: EventDefinition, occurrence: string): Recurrence | null {
    const r = def.recurrence;
    if (!r) return null;
    if (r.count === undefined) return r;
    const before = expandOccurrences({ date: def.date, recurrence: r }, def.date, addDays(occurrence, -1)).length;
    return { ...r, count: Math.max(1, r.count - before) };
  }

  private moveCompletions(fromId: string, toId: string, fromDate: string, toDate: string, newDate: string): void {
    const had = this.ctx.db.get('SELECT 1 FROM event_completions WHERE event_id = ? AND date >= ? AND date <= ?', [fromId, fromDate, toDate]);
    this.ctx.db.run('DELETE FROM event_completions WHERE event_id = ? AND date >= ? AND date <= ?', [fromId, fromDate, toDate]);
    if (had) {
      this.ctx.db.run('INSERT OR IGNORE INTO event_completions (event_id, date, completed_at) VALUES (?, ?, ?)', [toId, newDate, nowIso(this.ctx)]);
    }
  }

  private exceptionsOf(ids: string[]): Map<string, string[]> {
    const map = new Map<string, string[]>();
    if (!ids.length) return map;
    const rows = this.ctx.db.all<{ event_id: string; date: string }>(
      `SELECT event_id, date FROM event_exceptions WHERE event_id IN (${ids.map(() => '?').join(',')})`,
      ids,
    );
    for (const r of rows) {
      const list = map.get(r.event_id);
      if (list) list.push(r.date); // push em vez de [...lista, x]: O(k) em vez de O(k²) cópias
      else map.set(r.event_id, [r.date]);
    }
    return map;
  }

  private completionsOf(ids: string[], from: string, to: string): Set<string> {
    if (!ids.length) return new Set();
    const rows = this.ctx.db.all<{ event_id: string; date: string }>(
      `SELECT event_id, date FROM event_completions WHERE date >= ? AND date <= ? AND event_id IN (${ids.map(() => '?').join(',')})`,
      [from, to, ...ids],
    );
    return new Set(rows.map((r) => `${r.event_id}|${r.date}`));
  }

  private toDefinition(r: EventRow, exceptions: string[]): EventDefinition {
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      kind: r.kind,
      category: r.category,
      color: r.color,
      date: r.date,
      startTime: r.start_time,
      endTime: r.end_time,
      allDay: !r.start_time,
      recurrence: parseJson<Recurrence | null>(r.recurrence, null),
      important: r.important === 1,
      reminderMinutes: r.reminder_minutes,
      planId: r.plan_id,
      habitId: r.habit_id,
      exceptions: exceptions.sort(),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private toOccurrence(def: EventDefinition, d: string, completed: boolean): Occurrence {
    return {
      eventId: def.id,
      date: d,
      title: def.title,
      description: def.description,
      kind: def.kind,
      category: def.category,
      color: def.color,
      startTime: def.startTime,
      endTime: def.endTime,
      allDay: def.allDay,
      important: def.important,
      reminderMinutes: def.reminderMinutes,
      recurring: def.recurrence !== null,
      planId: def.planId,
      habitId: def.habitId,
      completed,
    };
  }
}

export function compareOccurrences(a: Occurrence, b: Occurrence): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  if ((a.startTime ?? '') !== (b.startTime ?? '')) return (a.startTime ?? '') < (b.startTime ?? '') ? -1 : 1;
  return a.title.localeCompare(b.title);
}

/** Planos muito longos são consultados em no máximo 366 dias para estatísticas. */
function clampRangeEnd(start: string, end: string): string {
  return diffDays(start, end) > 366 ? addDays(start, 366) : end;
}
