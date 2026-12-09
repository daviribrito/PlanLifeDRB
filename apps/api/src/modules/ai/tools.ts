import type { Services } from '../../services.js';
import { AppError } from '../../lib/errors.js';
import { userNow } from '../../lib/user-time.js';
import { addDays } from '../../lib/dates.js';
import type { Occurrence } from '../routine/routine.service.js';
import type { JsonSchema, ToolDef } from './providers/types.js';

/**
 * Ferramentas expostas ao modelo. Cada uma delega para o mesmo serviço usado pelas rotas HTTP,
 * então valem as mesmas validações e regras. O cofre de senhas fica FORA de propósito.
 */

// --- construtores de schema (subconjunto aceito por Gemini e OpenAI) ---------------------------
const str = (description: string, e?: string[]): JsonSchema => ({ type: 'string', description, ...(e ? { enum: e } : {}) });
const int = (description: string): JsonSchema => ({ type: 'integer', description });
const num = (description: string): JsonSchema => ({ type: 'number', description });
const bool = (description: string): JsonSchema => ({ type: 'boolean', description });
const arr = (items: JsonSchema, description: string): JsonSchema => ({ type: 'array', items, description });
const obj = (properties: Record<string, JsonSchema>, required: string[] = [], description?: string): JsonSchema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  ...(description ? { description } : {}),
});

const DATE = 'Data no formato YYYY-MM-DD';
const TIME = 'Horário HH:mm (24h)';
const WEEKDAYS = arr(int('0=domingo, 1=segunda ... 6=sábado'), 'Dias da semana');
const recurrence = obj(
  {
    freq: str('Frequência', ['daily', 'weekly', 'monthly']),
    interval: int('A cada N períodos (padrão 1)'),
    byWeekday: WEEKDAYS,
    until: str(`Última data (inclusiva). ${DATE}`),
    count: int('Número total de ocorrências (alternativa a until)'),
  },
  ['freq'],
  'Recorrência do evento',
);

const studyPlanParams = obj(
  {
    title: str('Título do plano, ex.: "Estudar Programação"'),
    description: str('Objetivo/descrição'),
    startDate: str(`Início. ${DATE}. Padrão: hoje`),
    durationValue: int('Quantidade do período (ex.: 3)'),
    durationUnit: str('Unidade do período', ['days', 'weeks', 'months']),
    endDate: str(`Alternativa à duração: data final. ${DATE}`),
    weekdays: WEEKDAYS,
    startTime: str(`Início de cada sessão. ${TIME}`),
    endTime: str(`Fim de cada sessão. ${TIME}`),
    topics: arr(
      obj(
        {
          title: str('Tópico do roadmap'),
          description: str('Detalhes/subtópicos'),
          sessions: int('Número de sessões desejado para o tópico'),
          hours: num('Estimativa de horas (vira peso na distribuição)'),
        },
        ['title'],
      ),
      'Tópicos do roadmap NA ORDEM de estudo',
    ),
    reviewEvery: int('Inserir uma sessão de revisão a cada N sessões (ex.: 5)'),
    skipDates: arr(str(DATE), 'Datas a pular (feriados, viagens)'),
    color: str('Cor (hex) opcional'),
    important: bool('Marcar sessões como importantes'),
  },
  ['title', 'startTime', 'endTime'],
);

// --- utilitários --------------------------------------------------------------------------------
const reaisToCents = (v: unknown) => (typeof v === 'number' ? Math.round(v * 100) : v);
const centsToReais = (c: number) => Math.round(c) / 100;

const compactOcc = (o: Occurrence) => ({
  eventId: o.eventId,
  date: o.date,
  start: o.startTime,
  end: o.endTime,
  title: o.title,
  kind: o.kind,
  done: o.completed,
  important: o.important || undefined,
  recurring: o.recurring || undefined,
});

function toStudyInput(a: Record<string, unknown>) {
  const { durationValue, durationUnit, ...rest } = a;
  return {
    ...rest,
    ...(durationValue !== undefined ? { duration: { value: durationValue, unit: durationUnit ?? 'months' } } : {}),
  };
}

export interface AiTool {
  def: ToolDef;
  /** true quando a ferramenta altera dados (a UI pode destacar essas ações) */
  mutates: boolean;
  run(userId: string, args: Record<string, unknown>): Promise<unknown> | unknown;
}

export function buildTools(s: Services): AiTool[] {
  return [
    {
      mutates: false,
      def: { name: 'get_overview', description: 'Resumo atual do usuário: agenda de hoje, hábitos, finanças, planos ativos e notificações.', parameters: obj({}) },
      run: async (userId) => {
        const d = await s.dashboard.overview(userId);
        return {
          now: d.now,
          today: d.routine.today.map(compactOcc),
          habits: d.habits,
          plans: d.plans.map((p) => ({ id: p.id, title: p.title, endDate: p.endDate, progress: p.progress })),
          finance: { totalBalance: centsToReais(d.finance.totalBalanceCents), alerts: d.finance.alerts },
          unreadNotifications: d.notifications.unread,
        };
      },
    },

    // ----------------------------------------------------------------- agenda
    {
      mutates: false,
      def: {
        name: 'list_agenda',
        description: 'Lista as ocorrências da agenda num intervalo (máx. 366 dias). Use para verificar horários livres e obter eventId.',
        parameters: obj({ from: str(DATE), to: str(DATE) }, ['from', 'to']),
      },
      run: async (userId, a) => (await s.routine.range(userId, a)).map(compactOcc),
    },
    {
      mutates: true,
      def: {
        name: 'create_event',
        description: 'Cria um evento/tarefa na agenda. Sem startTime = dia inteiro. Use recurrence para repetir.',
        parameters: obj(
          {
            title: str('Título'),
            date: str(`Data (da primeira ocorrência). ${DATE}`),
            startTime: str(TIME),
            endTime: str(TIME),
            kind: str('Tipo', ['event', 'task', 'study', 'workout', 'habit', 'reminder']),
            description: str('Descrição'),
            category: str('Categoria livre'),
            important: bool('Evento importante (gera alerta na véspera)'),
            reminderMinutes: int('Minutos de antecedência do lembrete'),
            recurrence,
          },
          ['title', 'date'],
        ),
      },
      run: async (userId, a) => {
        const e = await s.routine.createEvent(userId, a);
        return { eventId: e.id, title: e.title, date: e.date, startTime: e.startTime, endTime: e.endTime, recurrence: e.recurrence };
      },
    },
    {
      mutates: true,
      def: {
        name: 'update_event',
        description: 'Altera um evento. Para séries: scope "this" (só a ocorrência), "following" (desta em diante) ou "all".',
        parameters: obj(
          {
            eventId: str('ID do evento'),
            scope: str('Escopo', ['all', 'this', 'following']),
            occurrence: str(`Data da ocorrência (obrigatória para this/following). ${DATE}`),
            title: str('Título'),
            date: str(DATE),
            startTime: str(TIME),
            endTime: str(TIME),
            description: str('Descrição'),
            important: bool('Importante'),
            recurrence,
          },
          ['eventId'],
        ),
      },
      run: async (userId, a) => {
        const { eventId, scope, occurrence, ...patch } = a;
        const e = await s.routine.updateEvent(userId, String(eventId), patch, { scope, occurrence });
        return { eventId: e.id, title: e.title, date: e.date, startTime: e.startTime, endTime: e.endTime };
      },
    },
    {
      mutates: true,
      def: {
        name: 'delete_event',
        description: 'Exclui um evento (ou só uma ocorrência / desta em diante).',
        parameters: obj(
          { eventId: str('ID do evento'), scope: str('Escopo', ['all', 'this', 'following']), occurrence: str(DATE) },
          ['eventId'],
        ),
      },
      run: async (userId, a) => {
        await s.routine.deleteEvent(userId, String(a.eventId), { scope: a.scope, occurrence: a.occurrence });
        return { deleted: true };
      },
    },

    // ----------------------------------------------------------------- planos de estudo / rotina
    {
      mutates: false,
      def: {
        name: 'preview_study_plan',
        description:
          'Simula um plano de estudos/rotina por um período (dias, semanas ou meses) SEM gravar. Retorna nº de sessões, data final, conflitos com a agenda e avisos. Use antes de create_study_plan.',
        parameters: studyPlanParams,
      },
      run: async (userId, a) => {
        const p = await s.routine.previewStudyPlan(userId, toStudyInput(a));
        return {
          startDate: p.startDate,
          endDate: p.endDate,
          sessions: p.sessions.length,
          totalHours: p.totalHours,
          recurring: p.recurring,
          warnings: p.warnings,
          conflicts: p.conflicts.length,
          conflictSamples: p.conflicts.slice(0, 5),
          firstSessions: p.sessions.slice(0, 6).map((x) => ({ date: x.date, title: x.title })),
          lastSession: p.sessions.at(-1) ? { date: p.sessions.at(-1)!.date, title: p.sessions.at(-1)!.title } : null,
        };
      },
    },
    {
      mutates: true,
      def: {
        name: 'create_study_plan',
        description:
          'Cria na agenda um plano de estudos/rotina com foco por um período: distribui os tópicos do roadmap em sessões nos dias e horários escolhidos, com revisões opcionais.',
        parameters: studyPlanParams,
      },
      run: async (userId, a) => {
        const { plan, preview } = await s.routine.createStudyPlan(userId, toStudyInput(a), 'ai');
        return {
          planId: plan.id,
          title: plan.title,
          startDate: plan.startDate,
          endDate: plan.endDate,
          sessions: plan.stats.totalSessions,
          totalHours: preview.totalHours,
          conflicts: preview.conflicts.length,
          warnings: preview.warnings,
        };
      },
    },
    {
      mutates: false,
      def: { name: 'list_plans', description: 'Lista os planos (estudo/rotina) com progresso.', parameters: obj({}) },
      run: async (userId) =>
        (await s.routine.listPlans(userId)).map((p) => ({ planId: p.id, title: p.title, startDate: p.startDate, endDate: p.endDate, progress: p.stats.progress, sessions: p.stats.totalSessions, source: p.source })),
    },
    {
      mutates: true,
      def: { name: 'delete_plan', description: 'Exclui um plano e todas as suas sessões da agenda.', parameters: obj({ planId: str('ID do plano') }, ['planId']) },
      run: async (userId, a) => {
        await s.routine.deletePlan(userId, String(a.planId));
        return { deleted: true };
      },
    },

    // ----------------------------------------------------------------- hábitos
    {
      mutates: false,
      def: { name: 'list_habit_templates', description: 'Catálogo de hábitos pré-definidos (inglês, academia, programação, leitura...).', parameters: obj({}) },
      run: () => s.habits.templates().map((t) => ({ key: t.key, name: t.name, frequencyType: t.frequencyType, weekdays: t.weekdays, timesPerWeek: t.timesPerWeek, targetMinutes: t.targetMinutes })),
    },
    {
      mutates: false,
      def: { name: 'list_habits', description: 'Hábitos do usuário com status de hoje e sequência.', parameters: obj({}) },
      run: async (userId) =>
        (await s.habits.list(userId)).map((h) => ({ habitId: h.id, name: h.name, frequencyType: h.frequencyType, weekdays: h.weekdays, todayDone: h.today.done, streak: h.stats.currentStreak })),
    },
    {
      mutates: true,
      def: {
        name: 'create_habit',
        description: 'Cria um hábito (a partir de templateKey ou personalizado). Com schedule, também reserva o horário na agenda.',
        parameters: obj({
          templateKey: str('Chave do modelo (ver list_habit_templates)'),
          name: str('Nome (obrigatório se não usar modelo)'),
          frequencyType: str('Frequência', ['daily', 'weekdays', 'times_per_week']),
          weekdays: WEEKDAYS,
          timesPerWeek: int('Vezes por semana (para times_per_week)'),
          targetMinutes: int('Meta de minutos por dia'),
          reminderTime: str(`Horário do lembrete. ${TIME}`),
          startDate: str(DATE),
          schedule: obj({ startTime: str(TIME), endTime: str(TIME), weekdays: WEEKDAYS }, ['startTime', 'endTime'], 'Bloco na agenda'),
        }),
      },
      run: async (userId, a) => {
        const h = await s.habits.create(userId, a);
        return { habitId: h.id, name: h.name, frequencyType: h.frequencyType, weekdays: h.weekdays, scheduledInAgenda: !!h.linkedEventId };
      },
    },
    {
      mutates: true,
      def: {
        name: 'checkin_habit',
        description: 'Marca um hábito como feito numa data (padrão hoje).',
        parameters: obj({ habitId: str('ID do hábito'), date: str(DATE), minutes: int('Minutos dedicados') }, ['habitId']),
      },
      run: async (userId, a) => {
        const date = typeof a.date === 'string' ? a.date : (await userNow(s.ctx, userId)).date;
        const h = await s.habits.checkin(userId, String(a.habitId), date, { value: a.minutes });
        return { habitId: h.id, date, streak: h.stats.currentStreak };
      },
    },

    // ----------------------------------------------------------------- finanças (valores em REAIS)
    {
      mutates: false,
      def: { name: 'get_finance_summary', description: 'Resumo financeiro: saldo, mês atual, reserva de emergência, metas e alertas. Valores em reais.', parameters: obj({}) },
      run: async (userId) => {
        const f = await s.finance.summary(userId);
        return {
          totalBalance: centsToReais(f.totalBalanceCents),
          month: { month: f.month.month, income: centsToReais(f.month.incomeCents), expense: centsToReais(f.month.expenseCents), savingsRate: f.month.savingsRate },
          reserve: { amount: centsToReais(f.reserve.reserveCents), coverageMonths: f.reserve.coverageMonths, recommended: centsToReais(f.reserve.recommendedCents) },
          goals: f.goals.map((g) => ({ goalId: g.id, name: g.name, target: centsToReais(g.targetCents), saved: centsToReais(g.progress.savedCents), deadline: g.deadline, status: g.progress.status, requiredMonthly: g.progress.requiredMonthlyCents !== null ? centsToReais(g.progress.requiredMonthlyCents) : null })),
          alerts: f.alerts,
        };
      },
    },
    {
      mutates: true,
      def: {
        name: 'add_transaction',
        description: 'Lança uma receita ou despesa. Valor em reais.',
        parameters: obj(
          { type: str('Tipo', ['income', 'expense']), amount: num('Valor em reais (ex.: 49.90)'), category: str('Categoria, ex.: Alimentação, Moradia, Salário'), description: str('Descrição'), date: str(`${DATE}. Padrão: hoje`) },
          ['type', 'amount', 'category'],
        ),
      },
      run: async (userId, a) => {
        const tx = await s.finance.createTransaction(userId, { ...a, amount: undefined, amountCents: reaisToCents(a.amount), date: a.date ?? (await userNow(s.ctx, userId)).date });
        return { transactionId: tx.id, type: tx.type, amount: centsToReais(tx.amountCents), category: tx.category, date: tx.date };
      },
    },
    {
      mutates: true,
      def: {
        name: 'create_goal',
        description: 'Cria um objetivo financeiro (reserva de emergência, compra, viagem, investimento...). Valores em reais.',
        parameters: obj(
          {
            name: str('Nome'),
            kind: str('Tipo', ['emergency_reserve', 'purchase', 'investment', 'travel', 'debt', 'education', 'other']),
            target: num('Valor alvo em reais'),
            deadline: str(`Prazo. ${DATE}`),
            initial: num('Valor já guardado em reais'),
            description: str('Descrição'),
          },
          ['name', 'target'],
        ),
      },
      run: async (userId, a) => {
        const g = await s.finance.createGoal(userId, {
          name: a.name,
          kind: a.kind,
          targetCents: reaisToCents(a.target),
          deadline: a.deadline,
          initialCents: a.initial !== undefined ? reaisToCents(a.initial) : undefined,
          description: a.description,
        });
        return { goalId: g.id, name: g.name, target: centsToReais(g.targetCents), requiredMonthly: g.progress.requiredMonthlyCents !== null ? centsToReais(g.progress.requiredMonthlyCents) : null };
      },
    },
    {
      mutates: true,
      def: {
        name: 'add_goal_contribution',
        description: 'Registra um aporte (positivo) ou retirada (negativo) numa meta. Valor em reais.',
        parameters: obj({ goalId: str('ID da meta'), amount: num('Valor em reais'), date: str(DATE), note: str('Observação') }, ['goalId', 'amount']),
      },
      run: async (userId, a) => {
        const g = await s.finance.addContribution(userId, String(a.goalId), { amountCents: reaisToCents(a.amount), date: a.date, note: a.note });
        return { goalId: g.id, saved: centsToReais(g.progress.savedCents), percent: g.progress.percent };
      },
    },
    {
      mutates: true,
      def: {
        name: 'set_budget',
        description: 'Define o limite de gastos de uma categoria num mês. Valor em reais.',
        parameters: obj({ month: str('Mês YYYY-MM'), category: str('Categoria'), limit: num('Limite em reais') }, ['month', 'category', 'limit']),
      },
      run: async (userId, a) => {
        const b = await s.finance.upsertBudget(userId, { month: a.month, category: a.category, limitCents: reaisToCents(a.limit) });
        return { category: b.category, limit: centsToReais(b.limitCents ?? 0), spent: centsToReais(b.spentCents) };
      },
    },
    {
      mutates: false,
      def: {
        name: 'simulate_savings',
        description: 'Simula juros compostos: quanto tempo para atingir um valor, ou quanto terá após N meses. Valores em reais.',
        parameters: obj({ initial: num('Valor inicial'), monthly: num('Aporte mensal'), annualRatePercent: num('Rentabilidade anual em %'), target: num('Valor alvo'), months: int('Horizonte em meses') }, ['monthly']),
      },
      run: (_userId, a) => {
        const r = s.finance.simulate({
          initialCents: a.initial !== undefined ? reaisToCents(a.initial) : 0,
          monthlyCents: reaisToCents(a.monthly),
          annualRatePercent: a.annualRatePercent ?? 0,
          targetCents: a.target !== undefined ? reaisToCents(a.target) : undefined,
          months: a.months,
        });
        return { monthsToTarget: r.monthsToTarget, final: centsToReais(r.finalCents), contributed: centsToReais(r.totalContributedCents), interest: centsToReais(r.totalInterestCents) };
      },
    },
  ];
}

/** Executa uma ferramenta convertendo erros de validação em resposta legível para o modelo corrigir. */
export async function executeTool(tools: AiTool[], userId: string, name: string, args: Record<string, unknown>) {
  const tool = tools.find((t) => t.def.name === name);
  if (!tool) return { ok: false, mutates: false, result: { error: `Ferramenta desconhecida: ${name}` } };
  try {
    return { ok: true, mutates: tool.mutates, result: await tool.run(userId, args) };
  } catch (err) {
    if (err instanceof AppError) {
      return { ok: false, mutates: tool.mutates, result: { error: err.message, details: err.details } };
    }
    return { ok: false, mutates: tool.mutates, result: { error: 'Falha interna ao executar a ferramenta' } };
  }
}

export const WEEKDAY_NAMES = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

export async function buildSystemPrompt(s: Services, userId: string): Promise<string> {
  const user = await s.auth.getUser(userId);
  const now = await userNow(s.ctx, userId);
  return `Você é o assistente pessoal do PlanLifeDRB, um sistema de rotina, agenda, hábitos e finanças de ${user.name}.
Agora: ${WEEKDAY_NAMES[now.weekday]}, ${now.date} às ${now.time} (fuso ${user.timezone}). Amanhã é ${addDays(now.date, 1)}.

Como agir:
- Você EXECUTA pedidos usando as ferramentas. Nunca invente IDs: busque-os com as ferramentas de listagem.
- Pedidos de rotina/estudo com foco por um período ("por 3 meses", "2 semanas", "10 dias"): extraia os tópicos do roadmap enviado, NA ORDEM, e use preview_study_plan e depois create_study_plan com durationValue/durationUnit.
  Se faltarem dias da semana ou horário e o usuário não disser para você decidir, pergunte de forma objetiva antes de criar. Se ele disser para você decidir, use segunda a sexta, 19:00–21:00, revisão a cada 5 sessões.
  Se a pré-visualização mostrar conflitos, informe e proponha outro horário antes de criar.
- Datas relativas ("amanhã", "segunda que vem") devem ser convertidas para YYYY-MM-DD a partir da data de hoje.
- Valores monetários nas ferramentas de finanças são em reais (ex.: 1500.50).
- Você NÃO tem acesso ao Cofre de Senhas. Recuse educadamente qualquer pedido para ler, criar ou alterar senhas guardadas.
- Responda sempre em português do Brasil, de forma curta e clara, resumindo o que foi feito (datas, horários, quantidade de sessões) e o que o usuário pode ajustar.`;
}
