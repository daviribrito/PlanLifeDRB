import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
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

/** Edição de um plano: nome e descrição (as sessões se editam na agenda). */
export const updatePlanSchema = z
  .object({
    title: z.string().trim().min(1, 'Dê um nome ao plano').max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
  })
  .strict()
  .refine((o) => o.title !== undefined || o.description !== undefined, 'Nada para alterar');
export type CreateEventInput = z.input<typeof createEventSchema>;

export const scopeSchema = z.object({
  scope: z.enum(['all', 'this', 'following']).default('all'),
  occurrence: date.optional(),
});

/** Passar uma sessão para outro dia; sem `to`, vai para o dia seguinte (a partir de hoje, se já passou). */
export const postponeSchema = z.object({ to: date.optional() }).strict();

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
  recurrence: Recurrence | null;
  important: boolean;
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
  meta: Record<string, unknown>;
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
type HabitLink = (userId: string, habitId: string, date: string, done: boolean) => Promise<void> | void;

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

  async createEvent(userId: string, input: unknown, links: { planId?: string; habitId?: string } = {}): Promise<EventDefinition> {
    const d = parse(createEventSchema, input);
    validateEventData(d);
    const id = randomUUID();
    const now = nowIso(this.ctx);
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.events (id, user_id, title, description, kind, category, color, date, start_time, end_time,
           recurrence, important, reminder_minutes, plan_id, habit_id, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16)`,
        [
          id,
          userId,
          d.title,
          d.description ?? null,
          d.kind,
          d.category ?? null,
          d.color ?? null,
          d.date,
          d.startTime ?? null,
          d.startTime ? (d.endTime ?? null) : null,
          d.recurrence ?? null,
          d.important,
          d.reminderMinutes ?? null,
          links.planId ?? null,
          links.habitId ?? null,
          now,
        ],
      ),
    );
    return this.getEvent(userId, id);
  }

  async getEvent(userId: string, id: string): Promise<EventDefinition> {
    const row = await this.ctx.adb.asService((db) =>
      db.get<EventRow>('SELECT * FROM planlifedrb.events WHERE id = $1 AND user_id = $2', [id, userId]),
    );
    if (!row) throw notFound('Evento');
    return this.toDefinition(row, (await this.exceptionsOf([row.id])).get(row.id) ?? []);
  }

  async listEvents(userId: string, filter: { planId?: string; habitId?: string } = {}): Promise<EventDefinition[]> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<EventRow>(
        `SELECT * FROM planlifedrb.events WHERE user_id = $1
           AND ($2::text IS NULL OR plan_id = $2::uuid) AND ($3::text IS NULL OR habit_id = $3::uuid)
         ORDER BY date, start_time`,
        [userId, filter.planId ?? null, filter.habitId ?? null],
      ),
    );
    const ex = await this.exceptionsOf(rows.map((r) => r.id));
    return rows.map((r) => this.toDefinition(r, ex.get(r.id) ?? []));
  }

  async updateEvent(userId: string, id: string, input: unknown, scopeInput: unknown = {}): Promise<EventDefinition> {
    const patch = parse(updateEventSchema, input);
    const { scope, occurrence } = parse(scopeSchema, scopeInput);
    const current = await this.getEvent(userId, id);
    const merged = this.merge(current, patch);

    if (scope === 'all' || !current.recurrence) {
      validateEventData(merged);
      await this.ctx.adb.asService((db) =>
        db.run(
          `UPDATE planlifedrb.events SET title=$1, description=$2, kind=$3, category=$4, color=$5,
             date=$6, start_time=$7, end_time=$8, recurrence=$9, important=$10,
             reminder_minutes=$11, updated_at=$12 WHERE id=$13`,
          [
            merged.title,
            merged.description ?? null,
            merged.kind,
            merged.category ?? null,
            merged.color ?? null,
            merged.date,
            merged.startTime ?? null,
            merged.startTime ? (merged.endTime ?? null) : null,
            merged.recurrence ?? null,
            merged.important,
            merged.reminderMinutes ?? null,
            nowIso(this.ctx),
            id,
          ],
        ),
      );
      return this.getEvent(userId, id);
    }

    if (!occurrence) throw badRequest('Informe "occurrence" para editar uma ocorrência');
    this.assertOccurrence(current, occurrence);

    return this.ctx.adb.asService(async (_db) => {
      if (scope === 'this') {
        await this.ctx.adb.asService((db) =>
          db.run('INSERT INTO planlifedrb.event_exceptions (event_id, user_id, date) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, userId, occurrence]),
        );
        const single = await this.createEvent(
          userId,
          { ...merged, date: patch.date ?? occurrence, recurrence: null },
          { planId: current.planId ?? undefined, habitId: current.habitId ?? undefined },
        );
        await this.moveCompletions(userId, id, single.id, occurrence, occurrence, patch.date ?? occurrence);
        return single;
      }
      // following
      if (occurrence === current.date) return this.updateEvent(userId, id, input, { scope: 'all' });
      const newRecurrence = patch.recurrence !== undefined ? patch.recurrence : this.remainingRecurrence(current, occurrence);
      await this.truncateBefore(current, occurrence);
      const next = await this.createEvent(
        userId,
        { ...merged, date: patch.date ?? occurrence, recurrence: newRecurrence },
        { planId: current.planId ?? undefined, habitId: current.habitId ?? undefined },
      );
      await this.ctx.adb.asService((db) =>
        db.run('UPDATE planlifedrb.event_completions SET event_id = $1 WHERE event_id = $2 AND date >= $3', [next.id, id, occurrence]),
      );
      await this.ctx.adb.asService((db) =>
        db.run('UPDATE planlifedrb.event_exceptions SET event_id = $1 WHERE event_id = $2 AND date >= $3', [next.id, id, occurrence]),
      );
      return this.getEvent(userId, next.id);
    });
  }

  async deleteEvent(userId: string, id: string, scopeInput: unknown = {}): Promise<void> {
    const { scope, occurrence } = parse(scopeSchema, scopeInput);
    const current = await this.getEvent(userId, id);
    if (scope === 'all' || !current.recurrence) {
      await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.events WHERE id = $1', [id]));
      return;
    }
    if (!occurrence) throw badRequest('Informe "occurrence" para excluir uma ocorrência');
    this.assertOccurrence(current, occurrence);
    await this.ctx.adb.asService(async (_db) => {
      if (scope === 'this') {
        await this.ctx.adb.asService((db) =>
          db.run('INSERT INTO planlifedrb.event_exceptions (event_id, user_id, date) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, userId, occurrence]),
        );
        await this.ctx.adb.asService((db) =>
          db.run('DELETE FROM planlifedrb.event_completions WHERE event_id = $1 AND date = $2', [id, occurrence]),
        );
      } else if (occurrence <= current.date) {
        await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.events WHERE id = $1', [id]));
      } else {
        await this.truncateBefore(current, occurrence);
        await this.ctx.adb.asService((db) =>
          db.run('DELETE FROM planlifedrb.event_completions WHERE event_id = $1 AND date >= $2', [id, occurrence]),
        );
      }
    });
  }

  // ---------------------------------------------------------------- visões

  async range(userId: string, input: unknown, filter: { planId?: string } = {}): Promise<Occurrence[]> {
    const { from, to } = parse(rangeSchema, input);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<EventRow>(
        `SELECT * FROM planlifedrb.events WHERE user_id = $1 AND date <= $2
           AND (recurrence IS NOT NULL OR date >= $3)
           AND ($4::text IS NULL OR plan_id = $4::uuid)`,
        [userId, to, from, filter.planId ?? null],
      ),
    );
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [exceptions, completions] = await Promise.all([this.exceptionsOf(ids), this.completionsOf(ids, from, to)]);
    const out: Occurrence[] = [];
    for (const row of rows) {
      const def = this.toDefinition(row, exceptions.get(row.id) ?? []);
      for (const d of expandOccurrences(def, from, to)) {
        out.push(this.toOccurrence(def, d, completions.has(`${row.id}|${d}`)));
      }
    }
    return out.sort(compareOccurrences);
  }

  async day(userId: string, dateInput?: string) {
    const d = dateInput ?? (await userNow(this.ctx, userId)).date;
    parse(date, d);
    const occurrences = await this.range(userId, { from: d, to: d });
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

  async week(userId: string, dateInput?: string) {
    const today = (await userNow(this.ctx, userId)).date;
    const ref = dateInput ?? today;
    parse(date, ref);
    const weekStart = startOfWeek(ref);
    const weekEnd = addDays(weekStart, 6);
    const all = await this.range(userId, { from: weekStart, to: weekEnd });
    const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(weekStart, i), weekday: (i + 1) % 7, occurrences: [] as Occurrence[] }));
    const byDate = new Map(days.map((d) => [d.date, d.occurrences]));
    for (const o of all) byDate.get(o.date)?.push(o);
    return { weekStart, weekEnd, today, days };
  }

  /** Ocorrências que se sobrepõem a um intervalo de horário num dia. */
  async conflicts(userId: string, d: string, startTime: string, endTime: string, ignoreEventId?: string): Promise<Occurrence[]> {
    const s = timeToMinutes(startTime);
    const e = timeToMinutes(endTime);
    return (await this.range(userId, { from: d, to: d })).filter(
      (o) =>
        o.eventId !== ignoreEventId &&
        o.startTime &&
        o.endTime &&
        timeToMinutes(o.startTime) < e &&
        timeToMinutes(o.endTime) > s,
    );
  }

  // ---------------------------------------------------------------- conclusão

  async setCompleted(userId: string, eventId: string, occurrenceDate: string, completed: boolean): Promise<Occurrence> {
    parse(date, occurrenceDate);
    const def = await this.getEvent(userId, eventId);
    this.assertOccurrence(def, occurrenceDate);
    await this.ctx.adb.asService(async (_db) => {
      if (completed) {
        await this.ctx.adb.asService((db) =>
          db.run(
            'INSERT INTO planlifedrb.event_completions (event_id, user_id, date, completed_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
            [eventId, userId, occurrenceDate, nowIso(this.ctx)],
          ),
        );
      } else {
        await this.ctx.adb.asService((db) =>
          db.run('DELETE FROM planlifedrb.event_completions WHERE event_id = $1 AND date = $2', [eventId, occurrenceDate]),
        );
      }
      if (def.habitId && this.habitLink) await this.habitLink(userId, def.habitId, occurrenceDate, completed);
    });
    return this.toOccurrence(def, occurrenceDate, completed);
  }

  /**
   * Passa uma ocorrência para outro dia (padrão: amanhã) sem mexer no resto da série ou do plano.
   * Usado no quiz de estudo: "deixar em aberto hoje e fazer amanhã". Em série, vira um evento avulso
   * (mesmo caminho de editar "só esta"); evento avulso só troca a data.
   */
  async postponeOccurrence(userId: string, eventId: string, occurrenceDate: string, input: unknown = {}): Promise<Occurrence> {
    parse(date, occurrenceDate);
    const { to } = parse(postponeSchema, input ?? {});
    const def = await this.getEvent(userId, eventId);
    this.assertOccurrence(def, occurrenceDate);
    const done = await this.ctx.adb.asService((db) =>
      db.get('SELECT 1 FROM planlifedrb.event_completions WHERE event_id = $1 AND date = $2', [eventId, occurrenceDate]),
    );
    if (done) throw badRequest('Esta sessão já foi concluída. Desmarque a conclusão antes de passar para outro dia.');
    const today = (await userNow(this.ctx, userId)).date;
    const target = to ?? addDays(occurrenceDate >= today ? occurrenceDate : today, 1);
    if (target === occurrenceDate) throw badRequest('Escolha um dia diferente do atual.');
    const moved = def.recurrence
      ? await this.updateEvent(userId, eventId, { date: target }, { scope: 'this', occurrence: occurrenceDate })
      : await this.updateEvent(userId, eventId, { date: target });
    return this.toOccurrence(moved, target, false);
  }

  // ---------------------------------------------------------------- planos

  async previewStudyPlan(userId: string, input: unknown): Promise<StudyPlanResult & { conflicts: { date: string; with: string[] }[] }> {
    const data = parse(studyPlanSchema, input);
    let result: StudyPlanResult;
    try {
      result = buildStudyPlan(data, (await userNow(this.ctx, userId)).date);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
    const conflicts: { date: string; with: string[] }[] = [];
    if (result.sessions.length) {
      const existing = await this.range(userId, { from: result.startDate, to: result.endDate });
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

  async createStudyPlan(userId: string, input: unknown, source: 'manual' | 'ai' = 'manual'): Promise<{ plan: Plan; preview: Awaited<ReturnType<RoutineService['previewStudyPlan']>> }> {
    const data = parse(studyPlanSchema, input);
    const preview = await this.previewStudyPlan(userId, data);
    if (preview.sessions.length === 0) throw badRequest(preview.warnings[0] ?? 'Nenhuma sessão gerada');

    const planId = randomUUID();
    await this.ctx.adb.asService(async (_db) => {
      await this.ctx.adb.asService((db) =>
        db.run(
          `INSERT INTO planlifedrb.plans (id, user_id, title, description, kind, start_date, end_date, source, meta, created_at)
           VALUES ($1, $2, $3, $4, 'study', $5, $6, $7, $8, $9)`,
          [
            planId,
            userId,
            data.title,
            data.description ?? null,
            preview.startDate,
            preview.endDate,
            source,
            { weekdays: data.weekdays, startTime: data.startTime, endTime: data.endTime, topics: data.topics.length, reviewEvery: data.reviewEvery ?? null },
            nowIso(this.ctx),
          ],
        ),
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
        const ev = await this.createEvent(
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
          await this.ctx.adb.asService((db) =>
            db.run('INSERT INTO planlifedrb.event_exceptions (event_id, user_id, date) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [ev.id, userId, skipped]),
          );
        }
      } else {
        for (const s of preview.sessions) {
          await this.createEvent(userId, { ...common, title: s.title, description: s.description || null, date: s.date }, { planId });
        }
      }
    });
    return { plan: await this.getPlan(userId, planId), preview };
  }

  /** Cria um plano genérico (usado por hábitos/IA para agrupar eventos). */
  async createPlanRecord(userId: string, p: { title: string; description?: string | null; kind: string; startDate: string; endDate: string; source: 'manual' | 'ai'; meta?: unknown }): Promise<string> {
    const id = randomUUID();
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.plans (id, user_id, title, description, kind, start_date, end_date, source, meta, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [id, userId, p.title, p.description ?? null, p.kind, p.startDate, p.endDate, p.source, p.meta ?? {}, nowIso(this.ctx)],
      ),
    );
    return id;
  }

  async listPlans(userId: string): Promise<Plan[]> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<PlanRow>('SELECT * FROM planlifedrb.plans WHERE user_id = $1 ORDER BY start_date DESC', [userId]),
    );
    if (rows.length === 0) return [];
    const today = (await userNow(this.ctx, userId)).date;
    return Promise.all(rows.map((r) => this.toPlan(userId, r, today)));
  }

  async getPlan(userId: string, id: string): Promise<Plan> {
    const row = await this.ctx.adb.asService((db) =>
      db.get<PlanRow>('SELECT * FROM planlifedrb.plans WHERE id = $1 AND user_id = $2', [id, userId]),
    );
    if (!row) throw notFound('Plano');
    return this.toPlan(userId, row, (await userNow(this.ctx, userId)).date);
  }

  async planSessions(userId: string, id: string): Promise<Occurrence[]> {
    const plan = await this.getPlan(userId, id);
    // mesmo teto das estatísticas: plano com mais de 366 dias daria 400 no range
    return this.range(userId, { from: plan.startDate, to: clampRangeEnd(plan.startDate, plan.endDate) }, { planId: id });
  }

  /** Renomeia ou troca a descrição do plano. Sessões com o nome antigo do plano acompanham o novo nome. */
  async updatePlan(userId: string, id: string, input: unknown): Promise<Plan> {
    const patch = parse(updatePlanSchema, input ?? {});
    const current = await this.getPlan(userId, id);
    const title = patch.title ?? current.title;
    const description = patch.description !== undefined ? patch.description || null : current.description;
    await this.ctx.adb.asService(async (db) => {
      await db.run('UPDATE planlifedrb.plans SET title = $1, description = $2 WHERE id = $3 AND user_id = $4', [title, description, id, userId]);
      if (title !== current.title) {
        await db.run('UPDATE planlifedrb.events SET title = $1, updated_at = $2 WHERE plan_id = $3 AND user_id = $4 AND title = $5', [title, nowIso(this.ctx), id, userId, current.title]);
      }
    });
    return this.getPlan(userId, id);
  }

  async deletePlan(userId: string, id: string): Promise<void> {
    await this.getPlan(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.plans WHERE id = $1', [id]));
  }

  // ---------------------------------------------------------------- internos

  private async toPlan(userId: string, r: PlanRow, today: string): Promise<Plan> {
    const sessions = await this.range(userId, { from: r.start_date, to: clampRangeEnd(r.start_date, r.end_date) }, { planId: r.id });
    const completed = sessions.filter((s) => s.completed).length;
    return {
      id: r.id,
      title: r.title,
      description: r.description,
      kind: r.kind,
      startDate: r.start_date,
      endDate: r.end_date,
      source: r.source as Plan['source'],
      meta: r.meta ?? {},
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
  private async truncateBefore(def: EventDefinition, occurrence: string): Promise<void> {
    const { count: _count, ...rest } = def.recurrence!;
    const recurrence = { ...rest, until: addDays(occurrence, -1) };
    await this.ctx.adb.asService((db) =>
      db.run('UPDATE planlifedrb.events SET recurrence = $1, updated_at = $2 WHERE id = $3', [recurrence, nowIso(this.ctx), def.id]),
    );
  }

  private remainingRecurrence(def: EventDefinition, occurrence: string): Recurrence | null {
    const r = def.recurrence;
    if (!r) return null;
    if (r.count === undefined) return r;
    const before = expandOccurrences({ date: def.date, recurrence: r }, def.date, addDays(occurrence, -1)).length;
    return { ...r, count: Math.max(1, r.count - before) };
  }

  private async moveCompletions(userId: string, fromId: string, toId: string, fromDate: string, toDate: string, newDate: string): Promise<void> {
    const had = await this.ctx.adb.asService((db) =>
      db.get('SELECT 1 FROM planlifedrb.event_completions WHERE event_id = $1 AND date >= $2 AND date <= $3', [fromId, fromDate, toDate]),
    );
    await this.ctx.adb.asService((db) =>
      db.run('DELETE FROM planlifedrb.event_completions WHERE event_id = $1 AND date >= $2 AND date <= $3', [fromId, fromDate, toDate]),
    );
    if (had) {
      await this.ctx.adb.asService((db) =>
        db.run(
          'INSERT INTO planlifedrb.event_completions (event_id, user_id, date, completed_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
          [toId, userId, newDate, nowIso(this.ctx)],
        ),
      );
    }
  }

  private async exceptionsOf(ids: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (!ids.length) return map;
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ event_id: string; date: string }>(
        `SELECT event_id, date FROM planlifedrb.event_exceptions WHERE event_id = ANY($1::uuid[])`,
        [ids],
      ),
    );
    for (const r of rows) {
      const list = map.get(r.event_id);
      if (list) list.push(r.date);
      else map.set(r.event_id, [r.date]);
    }
    return map;
  }

  private async completionsOf(ids: string[], from: string, to: string): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ event_id: string; date: string }>(
        `SELECT event_id, date FROM planlifedrb.event_completions WHERE date >= $1 AND date <= $2 AND event_id = ANY($3::uuid[])`,
        [from, to, ids],
      ),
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
      recurrence: r.recurrence ?? null,
      important: r.important,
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
