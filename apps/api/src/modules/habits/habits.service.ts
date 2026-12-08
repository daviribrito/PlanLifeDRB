import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { parseJson } from '../../db/database.js';
import { DATE_RE, TIME_RE, addDays, diffDays, isValidDate, localNow, startOfWeek, timeToMinutes, weekday } from '../../lib/dates.js';
import { badRequest, notFound, parse } from '../../lib/errors.js';
import { userNow, userTimezone } from '../../lib/user-time.js';
import { expandOccurrences } from '../routine/recurrence.js';
import type { RoutineService } from '../routine/routine.service.js';
import { type HabitStats, computeStats, isScheduled, weekProgress } from './habit-stats.js';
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
  weekdays: string | null;
  times_per_week: number | null;
  target_minutes: number | null;
  reminder_time: string | null;
  start_date: string;
  archived: number;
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
    routine.setHabitLink((userId, habitId, d, done) => {
      if (done) this.writeCheckin(habitId, d, null, null);
      else this.ctx.db.run('DELETE FROM habit_checkins WHERE habit_id = ? AND date = ?', [habitId, d]);
    });
  }

  templates() {
    return HABIT_TEMPLATES;
  }

  create(userId: string, input: unknown): HabitWithStatus {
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
      startDate: data.startDate ?? userNow(this.ctx, userId).date,
    };
    if (!h.name) throw badRequest('Informe "name" ou "templateKey"');
    validateFrequency(h);
    if (data.schedule && h.frequencyType === 'times_per_week' && !data.schedule.weekdays?.length) {
      throw badRequest('Para agendar um hábito "x vezes por semana" informe schedule.weekdays');
    }

    const id = randomUUID();
    const now = nowIso(this.ctx);
    this.ctx.db.transaction(() => {
      this.ctx.db.run(
        `INSERT INTO habits (id, user_id, name, description, icon, color, category, template_key, frequency_type,
           weekdays, times_per_week, target_minutes, reminder_time, start_date, archived, created_at, updated_at)
         VALUES (@id, @userId, @name, @description, @icon, @color, @category, @templateKey, @frequencyType,
           @weekdays, @timesPerWeek, @targetMinutes, @reminderTime, @startDate, 0, @now, @now)`,
        {
          id,
          userId,
          ...h,
          weekdays: h.frequencyType === 'weekdays' ? h.weekdays : null,
          timesPerWeek: h.frequencyType === 'times_per_week' ? h.timesPerWeek : null,
          templateKey: tpl?.key ?? null,
          now,
        },
      );
      if (data.schedule) {
        const s = data.schedule;
        const byWeekday = h.frequencyType === 'daily' ? undefined : (s.weekdays ?? h.weekdays ?? undefined);
        this.routine.createEvent(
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

  list(userId: string, opts: { includeArchived?: boolean } = {}): HabitWithStatus[] {
    const rows = this.ctx.db.all<HabitRow>(
      `SELECT * FROM habits WHERE user_id = ? ${opts.includeArchived ? '' : 'AND archived = 0'} ORDER BY created_at`,
      [userId],
    );
    const today = userNow(this.ctx, userId).date;
    return rows.map((r) => this.withStatus(r, today));
  }

  get(userId: string, id: string): HabitWithStatus {
    return this.withStatus(this.row(userId, id), userNow(this.ctx, userId).date);
  }

  update(userId: string, id: string, input: unknown): HabitWithStatus {
    const patch = parse(updateHabitSchema, input);
    const cur = toHabit(this.row(userId, id));
    const merged = { ...cur, ...stripUndefined(patch) };
    validateFrequency(merged);
    this.ctx.db.run(
      `UPDATE habits SET name=@name, description=@description, icon=@icon, color=@color, category=@category,
         frequency_type=@frequencyType, weekdays=@weekdays, times_per_week=@timesPerWeek, target_minutes=@targetMinutes,
         reminder_time=@reminderTime, start_date=@startDate, archived=@archived, updated_at=@now WHERE id=@id`,
      {
        id,
        name: merged.name,
        description: merged.description,
        icon: merged.icon,
        color: merged.color,
        category: merged.category,
        frequencyType: merged.frequencyType,
        weekdays: merged.frequencyType === 'weekdays' ? merged.weekdays : null,
        timesPerWeek: merged.frequencyType === 'times_per_week' ? merged.timesPerWeek : null,
        targetMinutes: merged.targetMinutes,
        reminderTime: merged.reminderTime,
        startDate: merged.startDate,
        archived: merged.archived,
        now: nowIso(this.ctx),
      },
    );
    return this.get(userId, id);
  }

  delete(userId: string, id: string): void {
    this.row(userId, id);
    this.ctx.db.run('DELETE FROM habits WHERE id = ?', [id]); // check-ins e eventos ligados em cascata
  }

  checkin(userId: string, id: string, d: string, input: unknown = {}): HabitWithStatus {
    parse(date, d);
    const data = parse(checkinSchema, input ?? {});
    const h = toHabit(this.row(userId, id));
    const today = userNow(this.ctx, userId).date;
    if (d > today) throw badRequest('Não é possível registrar check-in no futuro');
    if (d < h.startDate) throw badRequest('Data anterior ao início do hábito');
    this.ctx.db.transaction(() => {
      this.writeCheckin(id, d, data.value ?? null, data.note ?? null);
      this.syncLinkedEvent(userId, id, d, true);
    });
    return this.get(userId, id);
  }

  uncheck(userId: string, id: string, d: string): HabitWithStatus {
    parse(date, d);
    this.row(userId, id);
    this.ctx.db.transaction(() => {
      this.ctx.db.run('DELETE FROM habit_checkins WHERE habit_id = ? AND date = ?', [id, d]);
      this.syncLinkedEvent(userId, id, d, false);
    });
    return this.get(userId, id);
  }

  /** Histórico para heatmap: cada dia com programado/feito/valor. */
  history(userId: string, id: string, fromInput?: string, toInput?: string) {
    const h = toHabit(this.row(userId, id));
    const to = toInput ?? userNow(this.ctx, userId).date;
    const from = fromInput ?? addDays(to, -89);
    parse(date, from);
    parse(date, to);
    if (to < from || diffDays(from, to) > 366) throw badRequest('Intervalo inválido (máximo 366 dias)');
    const rows = this.ctx.db.all<{ date: string; value: number | null; note: string | null; created_at: string }>(
      'SELECT date, value, note, created_at FROM habit_checkins WHERE habit_id = ? AND date >= ? AND date <= ? ORDER BY date',
      [id, from, to],
    );
    const byDate = new Map(rows.map((r) => [r.date, r]));
    const tz = userTimezone(this.ctx, userId);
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

  /**
   * Comparação semana a semana (etapa 3 da reformulação): por hábito ativo e no total, `done`/`target`/`percent`
   * de cada semana, com a mesma regra do `stats.thisWeek` (`weekCount` em habit-stats). Total = Σ min(feitos, meta) ÷ Σ metas, como no
   * `weekProgress.habits` do Início. Semanas em ordem cronológica; a última é a semana de `to`.
   */
  weekly(userId: string, query: unknown) {
    const q = parse(weeklyQuerySchema, query ?? {});
    const lastMonday = startOfWeek(q.to ?? userNow(this.ctx, userId).date);
    const weeks = Array.from({ length: q.weeks }, (_, i) => {
      const weekStart = addDays(lastMonday, -7 * (q.weeks - 1 - i));
      return { weekStart, weekEnd: addDays(weekStart, 6) };
    });
    const from = weeks[0]!.weekStart;
    const to = weeks.at(-1)!.weekEnd;
    const habits = this.ctx.db.all<HabitRow>('SELECT * FROM habits WHERE user_id = ? AND archived = 0 ORDER BY created_at', [userId]).map(toHabit);
    const done = new Map<string, Set<string>>(habits.map((h) => [h.id, new Set()]));
    for (const c of this.ctx.db.all<{ habit_id: string; date: string }>(
      `SELECT c.habit_id, c.date FROM habit_checkins c JOIN habits h ON h.id = c.habit_id
       WHERE h.user_id = ? AND h.archived = 0 AND c.date >= ? AND c.date <= ?`,
      [userId, from, to],
    )) {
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

  /**
   * Mapa de calor por período do dia: check-ins por dia da semana × hora local do registro (fuso atual do usuário).
   * Só entra quem foi registrado no próprio dia do check-in; marcações retroativas ou de dias passados ficam fora do
   * mapa e contam só em `total` (`withTime` ≤ `total`). Inclui hábitos arquivados (o histórico continua sendo do usuário).
   */
  checkinTimes(userId: string, query: unknown) {
    const q = parse(checkinTimesQuerySchema, query ?? {});
    const to = q.to ?? userNow(this.ctx, userId).date;
    const from = q.from ?? addDays(to, -89);
    if (to < from || diffDays(from, to) > 366) throw badRequest('Intervalo inválido (máximo 366 dias)');
    if (q.habitId) this.row(userId, q.habitId);
    const tz = userTimezone(this.ctx, userId);
    const rows = this.ctx.db.all<{ date: string; created_at: string }>(
      `SELECT c.date, c.created_at FROM habit_checkins c JOIN habits h ON h.id = c.habit_id
       WHERE h.user_id = ? AND c.date >= ? AND c.date <= ? ${q.habitId ? 'AND h.id = ?' : ''}`,
      q.habitId ? [userId, from, to, q.habitId] : [userId, from, to],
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

  /**
   * Hábitos de hoje (para Início e notificações). "x vezes por semana" vale para qualquer dia a partir do início
   * (`isScheduled`); antes do início fica fora, como diário e dias específicos (BUG-QA-N1).
   */
  today(userId: string) {
    const now = userNow(this.ctx, userId);
    const items = this.list(userId).filter((h) => h.today.scheduled);
    return {
      date: now.date,
      habits: items,
      done: items.filter((h) => h.today.done).length,
      total: items.length,
    };
  }

  // ------------------------------------------------------------- internos

  private writeCheckin(habitId: string, d: string, value: number | null, note: string | null) {
    this.ctx.db.run(
      `INSERT INTO habit_checkins (habit_id, date, value, note, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (habit_id, date) DO UPDATE SET value = COALESCE(excluded.value, value), note = COALESCE(excluded.note, note)`,
      [habitId, d, value, note, nowIso(this.ctx)],
    );
  }

  private syncLinkedEvent(userId: string, habitId: string, d: string, done: boolean) {
    const ev = this.routine.listEvents(userId, { habitId })[0];
    if (!ev) return;
    // Basta expandir o próprio evento (com suas exceções) no dia. Antes: range() carregava e
    // expandia TODOS os eventos do usuário no dia só para procurar este.
    const occurs = expandOccurrences(ev, d, d).length > 0;
    if (!occurs) return;
    if (done) {
      this.ctx.db.run('INSERT OR IGNORE INTO event_completions (event_id, date, completed_at) VALUES (?, ?, ?)', [ev.id, d, nowIso(this.ctx)]);
    } else {
      this.ctx.db.run('DELETE FROM event_completions WHERE event_id = ? AND date = ?', [ev.id, d]);
    }
  }

  private row(userId: string, id: string): HabitRow {
    const row = this.ctx.db.get<HabitRow>('SELECT * FROM habits WHERE id = ? AND user_id = ?', [id, userId]);
    if (!row) throw notFound('Hábito');
    return row;
  }

  private withStatus(r: HabitRow, today: string): HabitWithStatus {
    const h = toHabit(r);
    const done = new Set(
      this.ctx.db.all<{ date: string }>('SELECT date FROM habit_checkins WHERE habit_id = ?', [r.id]).map((x) => x.date),
    );
    const linked = this.ctx.db.get<{ id: string }>('SELECT id FROM events WHERE habit_id = ? LIMIT 1', [r.id]);
    return {
      ...h,
      today: { date: today, scheduled: isScheduled(h, today), done: done.has(today) },
      stats: computeStats(h, done, today),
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
    weekdays: parseJson<number[] | null>(r.weekdays, null),
    timesPerWeek: r.times_per_week,
    targetMinutes: r.target_minutes,
    reminderTime: r.reminder_time,
    startDate: r.start_date,
    archived: r.archived === 1,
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
