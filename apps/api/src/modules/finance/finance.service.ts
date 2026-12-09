import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppContext } from '../../context.js';
import { nowIso } from '../../context.js';
import { DATE_RE, addMonths, endOfMonth, isValidDate, monthKey, startOfMonth } from '../../lib/dates.js';
import { badRequest, notFound, parse } from '../../lib/errors.js';
import { userNow } from '../../lib/user-time.js';
import { type GoalProgress, emergencyReserve, goalProgress, simulateSavings } from './finance-calc.js';

const date = z.string().regex(DATE_RE, 'Formato YYYY-MM-DD').refine(isValidDate, 'Data inválida');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Formato YYYY-MM');
const cents = z.number().int('Use centavos (inteiro)');

export const ACCOUNT_TYPES = ['checking', 'savings', 'investment', 'reserve', 'cash'] as const;
export const GOAL_KINDS = ['emergency_reserve', 'purchase', 'investment', 'travel', 'debt', 'education', 'other'] as const;

export const CATEGORIES = {
  expense: ['Moradia', 'Alimentação', 'Transporte', 'Saúde', 'Educação', 'Lazer', 'Assinaturas', 'Compras', 'Impostos', 'Dívidas', 'Outros'],
  income: ['Salário', 'Freelance', 'Investimentos', 'Reembolso', 'Outros'],
};

const accountFields = {
  name: z.string().trim().min(1).max(80),
  type: z.enum(ACCOUNT_TYPES),
  initialBalanceCents: cents,
  archived: z.boolean(),
};
export const createAccountSchema = z.object({ ...accountFields, initialBalanceCents: cents.default(0), archived: z.boolean().default(false) });
export const updateAccountSchema = z.object(accountFields).partial();

const txFields = {
  type: z.enum(['income', 'expense']),
  amountCents: cents.positive('Valor deve ser positivo'),
  category: z.string().trim().min(1).max(60),
  description: z.string().max(300).nullish(),
  date,
  accountId: z.string().uuid().nullish(),
};
export const createTxSchema = z.object(txFields);
export const updateTxSchema = z.object(txFields).partial();
export const listTxSchema = z.object({
  from: date.optional(),
  to: date.optional(),
  type: z.enum(['income', 'expense']).optional(),
  category: z.string().optional(),
  accountId: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

const goalFields = {
  name: z.string().trim().min(1).max(120),
  kind: z.enum(GOAL_KINDS),
  targetCents: cents.positive(),
  deadline: date.nullish(),
  description: z.string().max(1000).nullish(),
  archived: z.boolean(),
};
export const createGoalSchema = z.object({
  ...goalFields,
  kind: goalFields.kind.default('other'),
  archived: z.boolean().default(false),
  initialCents: cents.min(0).optional(),
});
export const updateGoalSchema = z.object(goalFields).partial();
export const contributionSchema = z.object({
  amountCents: cents.refine((v) => v !== 0, 'Valor não pode ser zero'),
  date: date.optional(),
  note: z.string().max(300).nullish(),
});

export const budgetSchema = z.object({ month, category: z.string().trim().min(1).max(60), limitCents: cents.positive() });

export const simulateSchema = z
  .object({
    initialCents: cents.min(0).default(0),
    monthlyCents: cents.min(0),
    annualRatePercent: z.number().min(0).max(100).default(0),
    months: z.number().int().min(1).max(600).optional(),
    targetCents: cents.positive().optional(),
  })
  .refine((s) => s.months || s.targetCents, { message: 'Informe "months" ou "targetCents"' });

interface AccountRow { id: string; name: string; type: string; initial_balance_cents: number; archived: boolean; created_at: string }
interface TxRow { id: string; account_id: string | null; type: 'income' | 'expense'; amount_cents: number; category: string; description: string | null; date: string; created_at: string }
interface GoalRow { id: string; name: string; kind: string; target_cents: number; deadline: string | null; description: string | null; archived: boolean; created_at: string }
interface ContribRow { id: string; goal_id: string; amount_cents: number; date: string; note: string | null; created_at: string }

const toTx = (r: TxRow) => ({
  id: r.id,
  accountId: r.account_id,
  type: r.type,
  amountCents: r.amount_cents,
  category: r.category,
  description: r.description,
  date: r.date,
  createdAt: r.created_at,
});

export type Transaction = ReturnType<typeof toTx>;

export class FinanceService {
  constructor(private readonly ctx: AppContext) {}

  categories() {
    return CATEGORIES;
  }

  // ------------------------------------------------------------ contas

  async createAccount(userId: string, input: unknown) {
    const d = parse(createAccountSchema, input);
    const id = randomUUID();
    await this.ctx.adb.asService((db) =>
      db.run(
        'INSERT INTO planlifedrb.accounts (id, user_id, name, type, initial_balance_cents, archived, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [id, userId, d.name, d.type, d.initialBalanceCents, d.archived, nowIso(this.ctx)],
      ),
    );
    return this.getAccount(userId, id);
  }

  async listAccounts(userId: string) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<AccountRow & { balance: number }>(
        `SELECT a.*, a.initial_balance_cents + COALESCE((
           SELECT SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE -t.amount_cents END)
           FROM planlifedrb.transactions t WHERE t.account_id = a.id), 0) AS balance
         FROM planlifedrb.accounts a WHERE a.user_id = $1 ORDER BY a.archived, a.created_at`,
        [userId],
      ),
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type as (typeof ACCOUNT_TYPES)[number],
      initialBalanceCents: r.initial_balance_cents,
      balanceCents: Number(r.balance),
      archived: r.archived,
      createdAt: r.created_at,
    }));
  }

  async getAccount(userId: string, id: string) {
    const acc = (await this.listAccounts(userId)).find((a) => a.id === id);
    if (!acc) throw notFound('Conta');
    return acc;
  }

  async updateAccount(userId: string, id: string, input: unknown) {
    const p = parse(updateAccountSchema, input);
    const cur = await this.getAccount(userId, id);
    await this.ctx.adb.asService((db) =>
      db.run('UPDATE planlifedrb.accounts SET name = $1, type = $2, initial_balance_cents = $3, archived = $4 WHERE id = $5', [
        p.name ?? cur.name,
        p.type ?? cur.type,
        p.initialBalanceCents ?? cur.initialBalanceCents,
        p.archived ?? cur.archived,
        id,
      ]),
    );
    return this.getAccount(userId, id);
  }

  async deleteAccount(userId: string, id: string) {
    await this.getAccount(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.accounts WHERE id = $1', [id]));
  }

  // ------------------------------------------------------------ lançamentos

  async createTransaction(userId: string, input: unknown): Promise<Transaction> {
    const d = parse(createTxSchema, input);
    if (d.accountId) await this.getAccount(userId, d.accountId);
    const id = randomUUID();
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.transactions (id, user_id, account_id, type, amount_cents, category, description, date, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, userId, d.accountId ?? null, d.type, d.amountCents, d.category, d.description ?? null, d.date, nowIso(this.ctx)],
      ),
    );
    return this.getTransaction(userId, id);
  }

  async getTransaction(userId: string, id: string): Promise<Transaction> {
    const r = await this.ctx.adb.asService((db) =>
      db.get<TxRow>('SELECT * FROM planlifedrb.transactions WHERE id = $1 AND user_id = $2', [id, userId]),
    );
    if (!r) throw notFound('Lançamento');
    return toTx(r);
  }

  async listTransactions(userId: string, input: unknown = {}): Promise<Transaction[]> {
    const f = parse(listTxSchema, input ?? {});
    const rows = await this.ctx.adb.asService((db) =>
      db.all<TxRow>(
        `SELECT * FROM planlifedrb.transactions WHERE user_id = $1
           AND ($2::text IS NULL OR date >= $2::date) AND ($3::text IS NULL OR date <= $3::date)
           AND ($4::text IS NULL OR type = $4) AND ($5::text IS NULL OR category = $5)
           AND ($6::text IS NULL OR account_id = $6::uuid)
         ORDER BY date DESC, created_at DESC LIMIT $7`,
        [userId, f.from ?? null, f.to ?? null, f.type ?? null, f.category ?? null, f.accountId ?? null, f.limit],
      ),
    );
    return rows.map(toTx);
  }

  async updateTransaction(userId: string, id: string, input: unknown): Promise<Transaction> {
    const p = parse(updateTxSchema, input);
    const cur = await this.getTransaction(userId, id);
    if (p.accountId) await this.getAccount(userId, p.accountId);
    await this.ctx.adb.asService((db) =>
      db.run(
        'UPDATE planlifedrb.transactions SET type = $1, amount_cents = $2, category = $3, description = $4, date = $5, account_id = $6 WHERE id = $7',
        [
          p.type ?? cur.type,
          p.amountCents ?? cur.amountCents,
          p.category ?? cur.category,
          p.description !== undefined ? p.description : cur.description,
          p.date ?? cur.date,
          p.accountId !== undefined ? p.accountId : cur.accountId,
          id,
        ],
      ),
    );
    return this.getTransaction(userId, id);
  }

  async deleteTransaction(userId: string, id: string) {
    await this.getTransaction(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.transactions WHERE id = $1', [id]));
  }

  // ------------------------------------------------------------ metas / objetivos

  async createGoal(userId: string, input: unknown) {
    const d = parse(createGoalSchema, input);
    const id = randomUUID();
    const today = (await userNow(this.ctx, userId)).date;
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.goals (id, user_id, name, kind, target_cents, deadline, description, archived, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, userId, d.name, d.kind, d.targetCents, d.deadline ?? null, d.description ?? null, d.archived, nowIso(this.ctx)],
      ),
    );
    if (d.initialCents) await this.insertContribution(userId, id, d.initialCents, today, 'Saldo inicial');
    return this.getGoal(userId, id);
  }

  async listGoals(userId: string, opts: { includeArchived?: boolean } = {}) {
    const rows = await this.ctx.adb.asService((db) =>
      db.all<GoalRow>(
        `SELECT * FROM planlifedrb.goals WHERE user_id = $1 ${opts.includeArchived ? '' : 'AND archived = false'} ORDER BY deadline IS NULL, deadline, created_at`,
        [userId],
      ),
    );
    const today = (await userNow(this.ctx, userId)).date;
    return Promise.all(rows.map((r) => this.toGoal(r, today)));
  }

  async getGoal(userId: string, id: string) {
    return this.toGoal(await this.goalRow(userId, id), (await userNow(this.ctx, userId)).date);
  }

  async updateGoal(userId: string, id: string, input: unknown) {
    const p = parse(updateGoalSchema, input);
    const cur = await this.goalRow(userId, id);
    await this.ctx.adb.asService((db) =>
      db.run(
        'UPDATE planlifedrb.goals SET name = $1, kind = $2, target_cents = $3, deadline = $4, description = $5, archived = $6 WHERE id = $7',
        [
          p.name ?? cur.name,
          p.kind ?? cur.kind,
          p.targetCents ?? cur.target_cents,
          p.deadline !== undefined ? p.deadline : cur.deadline,
          p.description !== undefined ? p.description : cur.description,
          p.archived !== undefined ? p.archived : cur.archived,
          id,
        ],
      ),
    );
    return this.getGoal(userId, id);
  }

  async deleteGoal(userId: string, id: string) {
    await this.goalRow(userId, id);
    await this.ctx.adb.asService((db) => db.run('DELETE FROM planlifedrb.goals WHERE id = $1', [id]));
  }

  async addContribution(userId: string, goalId: string, input: unknown) {
    const d = parse(contributionSchema, input);
    const goal = await this.getGoal(userId, goalId);
    if (d.amountCents < 0 && goal.progress.savedCents + d.amountCents < 0) throw badRequest('Retirada maior que o valor acumulado');
    await this.insertContribution(userId, goalId, d.amountCents, d.date ?? (await userNow(this.ctx, userId)).date, d.note ?? null);
    return this.getGoal(userId, goalId);
  }

  async deleteContribution(userId: string, goalId: string, contributionId: string) {
    await this.goalRow(userId, goalId);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>('DELETE FROM planlifedrb.goal_contributions WHERE id = $1 AND goal_id = $2 RETURNING id', [contributionId, goalId]),
    );
    if (!rows.length) throw notFound('Aporte');
    return this.getGoal(userId, goalId);
  }

  // ------------------------------------------------------------ orçamento

  async upsertBudget(userId: string, input: unknown) {
    const d = parse(budgetSchema, input);
    await this.ctx.adb.asService((db) =>
      db.run(
        `INSERT INTO planlifedrb.budgets (id, user_id, month, category, limit_cents) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, month, category) DO UPDATE SET limit_cents = excluded.limit_cents`,
        [randomUUID(), userId, d.month, d.category, d.limitCents],
      ),
    );
    return (await this.monthReport(userId, d.month)).categories.find((c) => c.category === d.category)!;
  }

  async deleteBudget(userId: string, monthInput: string, category: string) {
    parse(month, monthInput);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ id: string }>('DELETE FROM planlifedrb.budgets WHERE user_id = $1 AND month = $2 AND category = $3 RETURNING id', [userId, monthInput, category]),
    );
    if (!rows.length) throw notFound('Orçamento');
  }

  /** Copia os limites de um mês para outro (planejamento recorrente). */
  async copyBudgets(userId: string, fromMonth: string, toMonth: string) {
    parse(month, fromMonth);
    parse(month, toMonth);
    const rows = await this.ctx.adb.asService((db) =>
      db.all<{ category: string; limit_cents: number }>(
        'SELECT category, limit_cents FROM planlifedrb.budgets WHERE user_id = $1 AND month = $2',
        [userId, fromMonth],
      ),
    );
    for (const r of rows) {
      await this.ctx.adb.asService((db) =>
        db.run(
          `INSERT INTO planlifedrb.budgets (id, user_id, month, category, limit_cents) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (user_id, month, category) DO NOTHING`,
          [randomUUID(), userId, toMonth, r.category, r.limit_cents],
        ),
      );
    }
    return this.monthReport(userId, toMonth);
  }

  // ------------------------------------------------------------ relatórios

  async monthReport(userId: string, monthInput?: string) {
    const m = monthInput ?? monthKey((await userNow(this.ctx, userId)).date);
    parse(month, m);
    const from = `${m}-01`;
    const to = endOfMonth(from);
    const [totals, spent, budgets] = await Promise.all([
      this.ctx.adb.asService((db) =>
        db.get<{ income: number | null; expense: number | null }>(
          `SELECT SUM(CASE WHEN type='income' THEN amount_cents END) AS income,
                  SUM(CASE WHEN type='expense' THEN amount_cents END) AS expense
           FROM planlifedrb.transactions WHERE user_id = $1 AND date >= $2 AND date <= $3`,
          [userId, from, to],
        ),
      ),
      this.ctx.adb.asService((db) =>
        db.all<{ category: string; total: number }>(
          `SELECT category, SUM(amount_cents) AS total FROM planlifedrb.transactions
           WHERE user_id = $1 AND type = 'expense' AND date >= $2 AND date <= $3 GROUP BY category`,
          [userId, from, to],
        ),
      ),
      this.ctx.adb.asService((db) =>
        db.all<{ category: string; limit_cents: number }>(
          'SELECT category, limit_cents FROM planlifedrb.budgets WHERE user_id = $1 AND month = $2',
          [userId, m],
        ),
      ),
    ]);
    // Índices por categoria: lookup O(1) em vez de find() dentro do map (O(c²)).
    // Mantém a 1ª ocorrência de cada categoria, como o find() fazia.
    const spentBy = new Map<string, number>();
    for (const s of spent) if (!spentBy.has(s.category)) spentBy.set(s.category, s.total);
    const limitBy = new Map<string, number>();
    for (const b of budgets) if (!limitBy.has(b.category)) limitBy.set(b.category, b.limit_cents);
    const cats = new Set([...spentBy.keys(), ...budgets.map((b) => b.category)]);
    const categories = [...cats]
      .map((category) => {
        const spentCents = Number(spentBy.get(category) ?? 0);
        const limitCents = limitBy.get(category) ?? null;
        return {
          category,
          spentCents,
          limitCents,
          percentUsed: limitCents ? Math.round((spentCents / limitCents) * 100) : null,
          status: limitCents === null ? 'no_budget' : spentCents > limitCents ? 'over' : spentCents >= limitCents * 0.8 ? 'warning' : 'ok',
        };
      })
      .sort((a, b) => b.spentCents - a.spentCents);
    const income = Number(totals?.income ?? 0);
    const expense = Number(totals?.expense ?? 0);
    return {
      month: m,
      incomeCents: income,
      expenseCents: expense,
      netCents: income - expense,
      savingsRate: income > 0 ? Math.round(((income - expense) / income) * 1000) / 10 : null,
      categories,
    };
  }

  async cashflow(userId: string, months = 6) {
    const n = Math.min(Math.max(months, 1), 24);
    const current = startOfMonth((await userNow(this.ctx, userId)).date);
    const reports = await Promise.all(
      Array.from({ length: n }, (_, i) => this.monthReport(userId, monthKey(addMonths(current, i - n + 1)))),
    );
    return reports.map((r) => ({ month: r.month, incomeCents: r.incomeCents, expenseCents: r.expenseCents, netCents: r.netCents }));
  }

  /** Média de despesas dos 3 meses completos anteriores (ou do mês atual se não houver histórico). */
  async avgMonthlyExpense(userId: string): Promise<number> {
    const current = startOfMonth((await userNow(this.ctx, userId)).date);
    const reports = await Promise.all([1, 2, 3].map((i) => this.monthReport(userId, monthKey(addMonths(current, -i)))));
    const months = reports.map((r) => r.expenseCents).filter((v) => v > 0);
    if (months.length) return Math.round(months.reduce((a, b) => a + b, 0) / months.length);
    return (await this.monthReport(userId, monthKey(current))).expenseCents;
  }

  async summary(userId: string) {
    const [accounts, goals, monthRep, avgExp] = await Promise.all([
      this.listAccounts(userId),
      this.listGoals(userId),
      this.monthReport(userId),
      this.avgMonthlyExpense(userId),
    ]);
    const activeAccounts = accounts.filter((a) => !a.archived);
    const emergencyGoals = goals.filter((g) => g.kind === 'emergency_reserve');
    // Se houver meta de reserva, ela é a fonte; senão, somamos contas do tipo "reserve" (evita contagem dupla)
    const reserveCents = emergencyGoals.length
      ? emergencyGoals.reduce((a, g) => a + g.progress.savedCents, 0)
      : activeAccounts.filter((a) => a.type === 'reserve').reduce((a, c) => a + c.balanceCents, 0);
    return {
      totalBalanceCents: activeAccounts.reduce((a, c) => a + c.balanceCents, 0),
      accounts: activeAccounts,
      month: monthRep,
      reserve: emergencyReserve(reserveCents, avgExp),
      goals: goals.map((g) => ({ id: g.id, name: g.name, kind: g.kind, targetCents: g.targetCents, deadline: g.deadline, progress: g.progress })),
      alerts: {
        budgetsOver: monthRep.categories.filter((c) => c.status === 'over').map((c) => c.category),
        budgetsWarning: monthRep.categories.filter((c) => c.status === 'warning').map((c) => c.category),
        goalsBehind: goals.filter((g) => g.progress.status === 'behind' || g.progress.status === 'overdue').map((g) => g.name),
      },
    };
  }

  simulate(input: unknown) {
    return simulateSavings(parse(simulateSchema, input));
  }

  // ------------------------------------------------------------ internos

  private async insertContribution(userId: string, goalId: string, amountCents: number, d: string, note: string | null) {
    await this.ctx.adb.asService((db) =>
      db.run(
        'INSERT INTO planlifedrb.goal_contributions (id, goal_id, user_id, amount_cents, date, note) VALUES ($1, $2, $3, $4, $5, $6)',
        [randomUUID(), goalId, userId, amountCents, d, note],
      ),
    );
  }

  private async goalRow(userId: string, id: string): Promise<GoalRow> {
    const r = await this.ctx.adb.asService((db) =>
      db.get<GoalRow>('SELECT * FROM planlifedrb.goals WHERE id = $1 AND user_id = $2', [id, userId]),
    );
    if (!r) throw notFound('Meta');
    return r;
  }

  private async toGoal(r: GoalRow, today: string) {
    const contribRows = await this.ctx.adb.asService((db) =>
      db.all<ContribRow>('SELECT * FROM planlifedrb.goal_contributions WHERE goal_id = $1 ORDER BY date DESC, created_at DESC, id DESC', [r.id]),
    );
    const contributions = contribRows.map((c) => ({ id: c.id, amountCents: c.amount_cents, date: c.date, note: c.note, createdAt: c.created_at }));
    const progress: GoalProgress = goalProgress(
      { targetCents: r.target_cents, deadline: r.deadline, createdAt: r.created_at },
      contributions,
      today,
    );
    return {
      id: r.id,
      name: r.name,
      kind: r.kind as (typeof GOAL_KINDS)[number],
      targetCents: r.target_cents,
      deadline: r.deadline,
      description: r.description,
      archived: r.archived,
      createdAt: r.created_at,
      progress,
      contributions,
    };
  }
}
