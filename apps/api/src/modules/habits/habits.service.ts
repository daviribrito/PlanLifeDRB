import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { DATE_RE, TIME_RE, addDays, diffDays, isValidDate, localNow, startOfWeek, timeToMinutes, weekday } from '../../lib/dates.js';
import { badRequest, notFound, parse } from '../../lib/errors.js';
import { userNow, userTimezone } from '../../lib/user-time.js';
import { expandOccurrences } from '../routine/recurrence.js';
import type { RoutineService } from '../routine/routine.service.js';
import { type HabitStats, computeStats, isScheduled, weekExpected, weekProgress } from './habit-stats.js';
import { type FrequencyType, HABIT_TEMPLATES, findTemplate } from './habit-templates.js';

const date = z.string().regex(DATE_RE, 'Formato YYYY-MM-DD').refine(isValidDate, 'Data inválida');
const time = z.string().regex(TIME_RE, 'Formato HH:mm');
const weekdays = z.array(z.number().int().min(0).max(6)).min(1).max(7);

const scheduleSchema = z
  .object({
    startTime: time,
    endTime: time,
    /** obrigatório para times_per_week: em quais dias reservar na agenda */
    weekdays: weekdays.optional(),
    reminderMinutes: z.number().int().min(0).max(1440).optional(),
  })
  .refine((s) => timeToMinutes(s.endTime) > timeToMinutes(s.startTime), { message: 'endTime deve ser depois de startTime' });

const habitFields = {
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).nullish(),
  icon: z.string().max(40).nullish(),
  color: z.string().max(30).nullish(),
  category: z.string().max(60).nullish(),
  frequencyType: z.enum(['daily', 'weekdays', 'times_per_week']),
  weekdays: weekdays.nullish(),
  timesPerWeek: z.number().int().min(1).max(7).nullish(),
  targetMinutes: z.number().int().min(1).max(1440).nullish(),
  reminderTime: time.nullish(),
  startDate: date,
};

export const createHabitSchema = z.object({
  templateKey: z.string().optional(),
  ...habitFields,
  name: habitFields.name.optional(),
  frequencyType: habitFields.frequencyType.optional(),
  startDate: date.optional(),
  /** Se informado, cria um bloco recorrente na Rotina ligado ao hábito */
  schedule: scheduleSchema.optional(),
});

export const updateHabitSchema = z.object({ ...habitFields, archived: z.boolean() }).partial();

/** `GET /habits/weekly`: últimas `weeks` semanas (segunda a domingo) até a semana de `to` (padrão: hoje). */
export const weeklyQuerySchema = z
  .object({
    weeks: z.coerce.number().int().min(1).max(53).default(12),
    to: date.optional(),
  })
  .strict();

/** `GET /habits/checkin-times`: até 366 dias; `habitId` opcional restringe a um hábito. */
export const checkinTimesQuerySchema = z
  .object({ from: date.optional(), to: date.optional(), habitId: z.string().min(1).max(64).optional() })
  .strict();

const weekCount = z.object({ done: z.number().int().min(0), target: z.number().int().min(0), percent: z.number().int().min(0).max(100) }).strict();
const weekRef = z.object({ weekStart: z.string().regex(DATE_RE), weekEnd: z.string().regex(DATE_RE) }).strict();

export const weeklyResponseSchema = z
  .object({
    weeks: z.array(weekRef),
    habits: z.array(
      z
        .object({
          habitId: z.string(),
          name: z.string(),
          icon: z.string().nullable(),
          color: z.string().nullable(),
          frequencyType: z.enum(['daily', 'weekdays', 'times_per_week']),
          startDate: z.string(),
          weeks: z.array(weekRef.merge(weekCount)),
        })
        .strict(),
    ),
    totals: z.array(weekRef.merge(weekCount)),
  })
  .strict();

export const checkinTimesResponseSchema = z
  .object({
    from: z.string().regex(DATE_RE),
    to: z.string().regex(DATE_RE),
    timezone: z.string(),
    total: z.number().int().min(0),
    withTime: z.number().int().min(0),
    /** [diaDaSemana 0=domingo … 6=sábado][hora 0…23] = check-ins registrados nessa hora local */
    grid: z.array(z.array(z.number().int().min(0)).length(24)).length(7),
  })
  .strict();

export const checkinSchema = z.object({
  value: z.number().int().min(0).max(1440).nullish(),
  note: z.string().max(500).nullish(),
});

interface HabitRow {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  category: string | null;
  template_key: string | null;
  frequency_type: FrequencyType;
  weekdays: number[] | null;
  times_per_week: number | null;
  target_minutes: number | null;
  reminder_time: string | null;
  start_date: string;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface Habit {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  color: string | null;
  category: string | null;
  templateKey: string | null;
  frequencyType: FrequencyType;
  weekdays: number[] | null;
  timesPerWeek: number | null;
  targetMinutes: number | null;
  reminderTime: string | null;
  startDate: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HabitWithStatus extends Habit {
  today: { date: string; scheduled: boolean; done: boolean };
  stats: HabitStats;
  /** Quanto da meta desta semana já era esperado até hoje (dias programados que já chegaram); base do ritmo. */
  weekExpected: number;
  linkedEventId: string | null;
}

function validateFrequency(h: { frequencyType: FrequencyType; weekdays?: number[] | null; timesPerWeek?: number | null }) {
  if (h.frequencyType === 'weekdays' && !h.weekdays?.length) throw badRequest('Informe "weekdays" para a frequência por dias da semana');
  if (h.frequencyType === 'times_per_week' && !h.timesPerWeek) throw badRequest('Informe "timesPerWeek"');
}

export class HabitsService {
  constructor(
    private readonly ctx: AppContext,
    private readonly routine: RoutineService,
  ) {
    // Concluir na agenda um evento ligado a hábito = fazer check-in (sem eco de volta para a agenda)
    routine.setHabitLink(async (userId, habitId, d, done) => {
      if (done) await this.writeCheckin(userId, habitId, d, null, null);
      else
        await this.ctx.adb.asService((db) =>
          db.run('DELETE FROM planlifedrb.habit_checkins WHERE habit_id = $1 AND date = $2', [habitId, d]),
        );
    });
  }

  templates() {
    return HABIT_TEMPLATES;
  }

  async create(userId: string, input: unknown): Promise<HabitWithStatus> {
    const data = parse(createHabitSchema, input);
    const tpl = data.templateKey ? findTemplate(data.templateKey) : undefined;
    if (data.templateKey && !tpl) throw badRequest(`Modelo de hábito desconhecido: ${data.templateKey}`);

    const h = {
      name: data.name ?? tpl?.name,
      description: data.description ?? tpl?.description ?? null,
      icon: data.icon ?? tpl?.icon ?? null,
      color: data.color ?? tpl?.color ?? null,
      category: data.category ?? tpl?.category ?? null,
      frequencyType: data.frequencyType ?? tpl?.frequencyType ?? 'daily',
      weekdays: data.weekdays ?? tpl?.weekdays ?? null,
      timesPerWeek: data.timesPerWeek ?? tpl?.timesPerWeek ?? null,
      targetMinutes: data.targetMinutes ?? tpl?.targetMinutes ?? null,
      reminderTime: data.reminderTime ?? null,
      startDate: data.startDate ?? (await userNow(this.ctx, userId)).date,
    };
    if (!h.name) throw badRequest('Informe "name" ou "templateKey"');
    validateFrequency(h);
    if (data.schedule && h.frequencyType === 'times_per_week' && !data.schedule.weekdays?.length) {
      throw badRequest('Para agendar um hábito "x vezes por semana" informe schedule.weekdays');
    }

    const id = randomUUID();
    const now = nowIso(this.ctx);
    await this.ctx.adb.asService(async (_db) => {
      await this.ctx.adb.asService((db) =>
        db.run(
          `INSERT INTO planlifedrb.habits (id, user_id, name, description, icon, color, category, template_key, frequency_type,
             weekdays, times_per_week, target_minutes, reminder_time, start_date, archived, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, false, $15, $15)`,
          [
            id,
            userId,
            h.name,
            h.description,
            h.icon,
            h.color,
            h.category,
            tpl?.key ?? null,
            h.frequencyType,
            h.frequencyType === 'weekdays' ? h.weekdays : null,
            h.frequencyType === 'times_per_week' ? h.timesPerWeek : null,
            h.targetMinutes,
            h.reminderTime,
            h.startDate,
            now,
          ],
        ),
      );
      if (data.schedule) {
        const s = data.schedule;
        const byWeekday = h.frequencyType === 'daily' ? undefined : (s.weekdays ?? h.weekdays ?? undefined);
        await this.routine.createEvent(
          userId,
          {
            title: h.name,
            description: h.description,
            kind: 'habit',
            category: h.category,
            color: h.color,
            date: h.startDate,
            startTime: s.startTime,
            endTime: s.endTime,
            recurrence: byWeekday ? { freq: 'weekly', interval: 1, byWeekday } : { freq: 'daily', interval: 1 },
            reminderMinutes: s.reminderMinutes ?? 10,
          },
          { habitId: id },
        );
      }
    });
    return this.get(userId, id);
  }

  async list(userId: string, opts: { includeArchived?: boolean } = {}): Promise<HabitWithStatus[]> {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<HabitRow>(
        `SELECT * FROM planlifedrb.habits WHERE user_id = $1 ${opts.includeArchived ? '' : 'AND archived = false'} ORDER BY created_at`,
        [userId],
      ),
    );
    const today = (await userNow(this.ctx, userId)).date;
    return Promise.all(rows.map((r) => this.withStatus(r, today)));
  }

  async get(userId: string, id: string): Promise<HabitWithStatus> {
    return this.withStatus(await this.row(userId, id), (await userNow(this.ctx, userId)).date);
  }

  async update(userId: string, id: string, input: unknown): Promise<HabitWithStatus> {
    const patch = parse(updateHabitSchema, input);
    const cur = toHabit(await this.row(userId, id));
    const merged = { ...cur, ...stripUndefined(patch) };
    validateFrequency(merged);
    await this.ctx.adb.asService((db) =>
      db.run(
        `UPDATE planlifedrb.habits SET name=$1, description=$2, icon=$3, color=$4, category=$5,
           frequency_type=$6, weekdays=$7, times_per_week=$8, target_minutes=$9,
           reminder_time=$10, start_date=$11, archived=$12, updated_at=$13 WHERE id=$14`,
        [
          merged.name,
          merged.description,
          merged.icon,
          merged.color,
          merged.category,
          merged.frequencyType,
          merged.frequencyType === 'weekdays' ? merged.weekdays : null,
          merged.frequencyType === 'times_per_week' ? merged.timesPerWeek : null,
          merged.targetMinutes,
          merged.reminderTime,
          merged.startDate,
          merged.archived,
          nowIso(this.ctx),
          id,
        ],
      ),
    );
    return this.get(userId, id);
  }

  async delete(userId: string, id: string): Promise<void> {
    await this.row(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.habits WHERE id = $1', [id]));
  }

  async checkin(userId: string, id: string, d: string, input: unknown = {}): Promise<HabitWithStatus> {
    parse(date, d);
    const data = parse(checkinSchema, input ?? {});
    const h = toHabit(await this.row(userId, id));
    const today = (await userNow(this.ctx, userId)).date;
    if (d > today) throw badRequest('Não é possível registrar check-in no futuro');
    if (d < h.startDate) throw badRequest('Data anterior ao início do hábito');
    await this.ctx.adb.asService(async (_db) => {
      await this.writeCheckin(userId, id, d, data.value ?? null, data.note ?? null);
      await this.syncLinkedEvent(userId, id, d, true);
    });
    return this.get(userId, id);
  }

  async uncheck(userId: string, id: string, d: string): Promise<HabitWithStatus> {
    parse(date, d);
    await this.row(userId, id);
    await this.ctx.adb.asService(async (_db) => {
      await this.ctx.adb.asService((db) =>
        db.run('DELETE FROM planlifedrb.habit_checkins WHERE habit_id = $1 AND date = $2', [id, d]),
      );
      await this.syncLinkedEvent(userId, id, d, false);
    });
    return this.get(userId, id);
  }

  /** Histórico para heatmap: cada dia com programado/feito/valor. */
  async history(userId: string, id: string, fromInput?: string, toInput?: string) {
    const h = toHabit(await this.row(userId, id));
    const to = toInput ?? (await userNow(this.ctx, userId)).date;
    const from = fromInput ?? addDays(to, -89);
    parse(date, from);
    parse(date, to);
    if (to < from || diffDays(from, to) > 366) throw badRequest('Intervalo inválido (máximo 366 dias)');
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ date: string; value: number | null; note: string | null; created_at: string }>(
        'SELECT date, value, note, created_at FROM planlifedrb.habit_checkins WHERE habit_id = $1 AND date >= $2 AND date <= $3 ORDER BY date',
        [id, from, to],
      ),
    );
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const tz = await userTimezone(this.ctx, userId);
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const c = byDate.get(d);
      days.push({
        date: d,
        scheduled: isScheduled(h, d),
        done: !!c,
        value: c?.value ?? null,
        note: c?.note ?? null,
        time: c ? checkinLocalTime(c.date, c.created_at, tz) : null,
      });
    }
    return { habitId: id, from, to, days };
  }

  async weekly(userId: string, query: unknown) {
    const q = parse(weeklyQuerySchema, query ?? {});
    const lastMonday = startOfWeek(q.to ?? (await userNow(this.ctx, userId)).date);
    const weeks = Array.from({ length: q.weeks }, (_, i) => {
      const weekStart = addDays(lastMonday, -7 * (q.weeks - 1 - i));
      return { weekStart, weekEnd: addDays(weekStart, 6) };
    });
    const from = weeks[0]!.weekStart;
    const to = weeks.at(-1)!.weekEnd;
    const habitRows = await this.ctx.adb.asService((db) =>
      db.all<HabitRow>('SELECT * FROM planlifedrb.habits WHERE user_id = $1 AND archived = false ORDER BY created_at', [userId]),
    );
    const habits = habitRows.map(toHabit);
    const done = new Map<string, Set<string>>(habits.map((h) => [h.id, new Set()]));
    const checkins = await this.ctx.adb.asService((db) =>
      db.all<{ habit_id: string; date: string }>(
        `SELECT c.habit_id, c.date FROM planlifedrb.habit_checkins c JOIN planlifedrb.habits h ON h.id = c.habit_id
         WHERE h.user_id = $1 AND h.archived = false AND c.date >= $2 AND c.date <= $3`,
        [userId, from, to],
      ),
    );
    for (const c of checkins) {
      done.get(c.habit_id)?.add(c.date);
    }
    const perHabit = habits.map((h) => ({
      habitId: h.id,
      name: h.name,
      icon: h.icon,
      color: h.color,
      frequencyType: h.frequencyType,
      startDate: h.startDate,
      weeks: weeks.map((w) => ({ ...w, ...weekProgress(h, done.get(h.id)!, w.weekStart) })),
    }));
    const totals = weeks.map((w, i) => {
      let doneSum = 0;
      let target = 0;
      for (const h of perHabit) {
        const x = h.weeks[i]!;
        doneSum += Math.min(x.done, x.target);
        target += x.target;
      }
      return { ...w, done: doneSum, target, percent: target ? Math.round((doneSum / target) * 100) : 0 };
    });
    return weeklyResponseSchema.parse({ weeks, habits: perHabit, totals });
  }

  async checkinTimes(userId: string, query: unknown) {
    const q = parse(checkinTimesQuerySchema, query ?? {});
    const to = q.to ?? (await userNow(this.ctx, userId)).date;
    const from = q.from ?? addDays(to, -89);
    if (to < from || diffDays(from, to) > 366) throw badRequest('Intervalo inválido (máximo 366 dias)');
    if (q.habitId) await this.row(userId, q.habitId);
    const tz = await userTimezone(this.ctx, userId);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ date: string; created_at: string }>(
        `SELECT c.date, c.created_at FROM planlifedrb.habit_checkins c JOIN planlifedrb.habits h ON h.id = c.habit_id
         WHERE h.user_id = $1 AND c.date >= $2 AND c.date <= $3${q.habitId ? ' AND h.id = $4' : ''}`,
        q.habitId ? [userId, from, to, q.habitId] : [userId, from, to],
      ),
    );
    const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    let withTime = 0;
    for (const r of rows) {
      const time = checkinLocalTime(r.date, r.created_at, tz);
      if (!time) continue;
      withTime++;
      grid[weekday(r.date)]![Number(time.slice(0, 2))]!++;
    }
    return checkinTimesResponseSchema.parse({ from, to, timezone: tz, total: rows.length, withTime, grid });
  }

  async today(userId: string) {
    const now = await userNow(this.ctx, userId);
    const items = (await this.list(userId)).filter((h) => h.today.scheduled);
    return {
      date: now.date,
      habits: items,
      done: items.filter((h) => h.today.done).length,
      total: items.length,
    };
  }

  // ------------------------------------------------------------- internos

  private async writeCheckin(userId: string, habitId: string, d: string, value: number | null, note: string | null): Promise<void> {
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.habit_checkins (habit_id, user_id, date, value, note, created_at) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (habit_id, date) DO UPDATE SET value = COALESCE(excluded.value, habit_checkins.value), note = COALESCE(excluded.note, habit_checkins.note)`,
        [habitId, userId, d, value, note, nowIso(this.ctx)],
      ),
    );
  }

  private async syncLinkedEvent(userId: string, habitId: string, d: string, done: boolean): Promise<void> {
    const events = await this.routine.listEvents(userId, { habitId });
    const ev = events[0];
    if (!ev) return;
    const occurs = expandOccurrences(ev, d, d).length > 0;
    if (!occurs) return;
    if (done) {
      await this.ctx.adb.asService((db) =>
        db.run(
          'INSERT INTO planlifedrb.event_completions (event_id, user_id, date, completed_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
          [ev.id, userId, d, nowIso(this.ctx)],
        ),
      );
    } else {
      await this.ctx.adb.asService((db) =>
        db.run('DELETE FROM planlifedrb.event_completions WHERE event_id = $1 AND date = $2', [ev.id, d]),
      );
    }
  }

  private async row(userId: string, id: string): Promise<HabitRow> {
    try {
      const row = await this.ctx.adb.asService((db) =>
        db.get<HabitRow>('SELECT * FROM planlifedrb.habits WHERE id = $1 AND user_id = $2', [id, userId]),
      );
      if (!row) throw notFound('Hábito');
      return row;
    } catch (err: unknown) {
      if (err instanceof Error && err.message.includes('invalid input syntax for type uuid')) throw notFound('Hábito');
      throw err;
    }
  }

  private async withStatus(r: HabitRow, today: string): Promise<HabitWithStatus> {
    const h = toHabit(r);
    const [checkinRows, linked] = await Promise.all([
      this.ctx.adb.asService((db) =>
        db.all<{ date: string }>('SELECT date FROM planlifedrb.habit_checkins WHERE habit_id = $1', [r.id]),
      ),
      this.ctx.adb.asService((db) =>
        db.get<{ id: string }>('SELECT id FROM planlifedrb.events WHERE habit_id = $1 LIMIT 1', [r.id]),
      ),
    ]);
    const done = new Set(checkinRows.map((x) => x.date));
    return {
      ...h,
      today: { date: today, scheduled: isScheduled(h, today), done: done.has(today) },
      stats: computeStats(h, done, today),
      weekExpected: weekExpected(h, today),
      linkedEventId: linked?.id ?? null,
    };
  }
}

function toHabit(r: HabitRow): Habit {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    icon: r.icon,
    color: r.color,
    category: r.category,
    templateKey: r.template_key,
    frequencyType: r.frequency_type,
    weekdays: (r.weekdays ?? null) as number[] | null,
    timesPerWeek: r.times_per_week,
    targetMinutes: r.target_minutes,
    reminderTime: r.reminder_time,
    startDate: r.start_date,
    archived: r.archived,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/**
 * Hora local (HH:mm) em que o check-in foi registrado, a partir de `created_at` (já existe; nenhuma coluna nova).
 * Nula quando o registro não foi feito no próprio dia do check-in (marcação retroativa): ali a hora não diz em que
 * período o hábito foi feito. Usa o fuso atual do usuário; `created_at` inválido também dá nula.
 */
export function checkinLocalTime(checkinDate: string, createdAt: string, timeZone: string): string | null {
  const instant = new Date(createdAt);
  if (Number.isNaN(instant.getTime())) return null;
  const local = localNow(instant, timeZone);
  return local.date === checkinDate ? local.time : null;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
