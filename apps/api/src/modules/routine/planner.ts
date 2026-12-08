import { z } from 'zod';
import { DATE_RE, TIME_RE, fromDayNumber, isValidDate, periodEnd, timeToMinutes, toDayNumber, weekdayOfDayNumber } from '../../lib/dates.js';

/**
 * Planejador de estudos/rotinas: transforma "quero estudar X por N meses, nestes dias e horários,
 * seguindo este roadmap" em sessões concretas na agenda. Função pura — a IA e a UI usam a mesma.
 */

const date = z.string().regex(DATE_RE, 'Formato YYYY-MM-DD').refine(isValidDate, 'Data inválida');
const time = z.string().regex(TIME_RE, 'Formato HH:mm');

export const topicSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  /** Número de sessões desejado para o tópico */
  sessions: z.number().int().min(1).max(500).optional(),
  /** Alternativa: estimativa de horas (vira peso proporcional) */
  hours: z.number().positive().max(2000).optional(),
});

export const studyPlanSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(5000).optional(),
    startDate: date.optional(),
    duration: z.object({ value: z.number().int().min(1).max(730), unit: z.enum(['days', 'weeks', 'months']) }).optional(),
    endDate: date.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([1, 2, 3, 4, 5]),
    startTime: time,
    endTime: time,
    topics: z.array(topicSchema).max(300).default([]),
    /** Insere uma sessão de revisão a cada N sessões de conteúdo */
    reviewEvery: z.number().int().min(2).max(50).optional(),
    skipDates: z.array(date).max(400).default([]),
    category: z.string().max(60).default('Estudos'),
    color: z.string().max(30).optional(),
    reminderMinutes: z.number().int().min(0).max(1440).optional(),
    important: z.boolean().default(false),
  })
  .refine((p) => p.duration || p.endDate, { message: 'Informe "duration" ou "endDate"', path: ['duration'] })
  .refine((p) => timeToMinutes(p.endTime) > timeToMinutes(p.startTime), {
    message: 'endTime deve ser depois de startTime',
    path: ['endTime'],
  });

export type StudyPlanInput = z.infer<typeof studyPlanSchema>;
export type TopicInput = z.infer<typeof topicSchema>;

export interface PlannedSession {
  date: string;
  title: string;
  description: string;
  type: 'content' | 'review' | 'practice';
  topicIndex: number | null;
}

export interface StudyPlanResult {
  startDate: string;
  endDate: string;
  slots: number;
  sessions: PlannedSession[];
  /** Quando não há tópicos o plano vira um único evento recorrente */
  recurring: boolean;
  warnings: string[];
  minutesPerSession: number;
  totalHours: number;
}

/** Distribui `total` unidades proporcionalmente a `weights` (método do maior resto), mínimo 1 cada. */
export function apportion(weights: number[], total: number): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (total < n) throw new Error('total menor que a quantidade de itens');
  const base = Array<number>(n).fill(1);
  const remaining = total - n;
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (w / sum) * remaining);
  const floors = exact.map(Math.floor);
  let left = remaining - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => ({ i, frac: e - Math.floor(e) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]!++;
    left--;
  }
  return base.map((b, i) => b + floors[i]!);
}

export function buildStudyPlan(input: StudyPlanInput, today: string): StudyPlanResult {
  const startDate = input.startDate ?? today;
  const endDate = input.endDate ?? periodEnd(startDate, input.duration!.value, input.duration!.unit);
  if (endDate < startDate) throw new Error('A data final é anterior à inicial');

  const weekdays = new Set(input.weekdays);
  const skip = new Set(input.skipDates);
  // Um passe com números de dia, sem materializar todos os dias do período (até ~22 mil para
  // 730 meses) só para filtrar; a string só é montada nos dias da semana escolhidos.
  const slots: string[] = [];
  const lastDay = toDayNumber(endDate);
  for (let n = toDayNumber(startDate); n <= lastDay; n++) {
    if (!weekdays.has(weekdayOfDayNumber(n))) continue;
    const d = fromDayNumber(n);
    if (!skip.has(d)) slots.push(d);
  }
  const minutesPerSession = timeToMinutes(input.endTime) - timeToMinutes(input.startTime);
  const warnings: string[] = [];

  const base = { startDate, endDate, slots: slots.length, minutesPerSession };
  if (slots.length === 0) {
    return { ...base, sessions: [], recurring: false, warnings: ['Nenhum dia disponível no período escolhido'], totalHours: 0 };
  }

  if (input.topics.length === 0) {
    return {
      ...base,
      recurring: true,
      warnings,
      totalHours: round1((slots.length * minutesPerSession) / 60),
      sessions: slots.map((d) => ({ date: d, title: input.title, description: input.description ?? '', type: 'content', topicIndex: null })),
    };
  }

  // Quantos slots ficam para conteúdo depois de reservar as revisões
  const reviewEvery = input.reviewEvery;
  const contentSlots = reviewEvery ? slots.length - Math.floor(slots.length / (reviewEvery + 1)) : slots.length;

  // Tópicos → grupos (quando há mais tópicos que sessões, juntamos tópicos vizinhos)
  let groups: { title: string; description: string; topicIndex: number; weight: number; requested?: number }[];
  if (input.topics.length > contentSlots) {
    warnings.push(
      `Há ${input.topics.length} tópicos e só ${contentSlots} sessões de conteúdo: tópicos foram agrupados. Considere aumentar o período ou os dias.`,
    );
    groups = [];
    const per = input.topics.length / contentSlots;
    for (let g = 0; g < contentSlots; g++) {
      const chunk = input.topics.slice(Math.round(g * per), Math.round((g + 1) * per));
      groups.push({
        title: chunk.map((t) => t.title).join(' + '),
        description: chunk.map((t) => t.description).filter(Boolean).join('\n'),
        topicIndex: Math.round(g * per),
        weight: 1,
      });
    }
  } else {
    groups = input.topics.map((t, i) => ({
      title: t.title,
      description: t.description ?? '',
      topicIndex: i,
      weight: t.sessions ?? t.hours ?? 1,
      requested: t.sessions,
    }));
  }

  // Alocação de sessões por grupo
  let allocation: number[];
  let practiceCount = 0;
  const allRequested = groups.every((g) => g.requested !== undefined);
  const requestedTotal = groups.reduce((a, g) => a + (g.requested ?? 0), 0);
  if (allRequested && requestedTotal <= contentSlots) {
    allocation = groups.map((g) => g.requested!);
    practiceCount = contentSlots - requestedTotal;
  } else {
    if (allRequested && requestedTotal > contentSlots) {
      warnings.push(`Foram pedidas ${requestedTotal} sessões, mas só cabem ${contentSlots}; a distribuição foi ajustada proporcionalmente.`);
    }
    allocation = apportion(
      groups.map((g) => g.weight),
      contentSlots,
    );
  }

  // Sequência de conteúdo
  const content: Omit<PlannedSession, 'date'>[] = [];
  groups.forEach((g, gi) => {
    const n = allocation[gi]!;
    for (let k = 1; k <= n; k++) {
      content.push({
        title: n > 1 ? `${g.title} (${k}/${n})` : g.title,
        description: g.description,
        type: 'content',
        topicIndex: g.topicIndex,
      });
    }
  });
  for (let k = 1; k <= practiceCount; k++) {
    content.push({ title: `Prática livre / projeto (${k}/${practiceCount})`, description: 'Aplicar o conteúdo estudado', type: 'practice', topicIndex: null });
  }

  // Intercala revisões
  const sessions: PlannedSession[] = [];
  let sinceReview: string[] = [];
  let ci = 0;
  for (const slot of slots) {
    const needReview = reviewEvery !== undefined && sinceReview.length >= reviewEvery;
    if (needReview || ci >= content.length) {
      const covered = [...new Set(sinceReview.map(stripPart))];
      sessions.push({
        date: slot,
        title: `Revisão: ${covered.length ? covered.join(', ') : 'geral'}`.slice(0, 200),
        description: 'Revisar, fazer exercícios e anotar dúvidas',
        type: 'review',
        topicIndex: null,
      });
      sinceReview = [];
      continue;
    }
    const s = content[ci++]!;
    sessions.push({ date: slot, ...s, description: [input.title, s.description].filter(Boolean).join(' — ') });
    if (s.type === 'content') sinceReview.push(s.title);
  }

  return { ...base, sessions, recurring: false, warnings, totalHours: round1((sessions.length * minutesPerSession) / 60) };
}

const stripPart = (title: string) => title.replace(/\s\(\d+\/\d+\)$/, '');
const round1 = (n: number) => Math.round(n * 10) / 10;
