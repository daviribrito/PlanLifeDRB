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

interface AccountRow { id: string; name: string; type: string; initial_balance_cents: number; archived: number; created_at: string }
interface TxRow { id: string; account_id: string | null; type: 'income' | 'expense'; amount_cents: number; category: string; description: string | null; date: string; created_at: string }
interface GoalRow { id: string; name: string; kind: string; target_cents: number; deadline: string | null; description: string | null; archived: number; created_at: string }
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

  createAccount(userId: string, input: unknown) {
    const d = parse(createAccountSchema, input);
    const id = randomUUID();
    this.ctx.db.run(
      'INSERT INTO accounts (id, user_id, name, type, initial_balance_cents, archived, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, userId, d.name, d.type, d.initialBalanceCents, d.archived ? 1 : 0, nowIso(this.ctx)],
    );
    return this.getAccount(userId, id);
  }

  listAccounts(userId: string) {
    const rows = this.ctx.db.all<AccountRow & { balance: number }>(
      `SELECT a.*, a.initial_balance_cents + COALESCE((
         SELECT SUM(CASE WHEN t.type = 'income' THEN t.amount_cents ELSE -t.amount_cents END)
         FROM transactions t WHERE t.account_id = a.id), 0) AS balance
       FROM accounts a WHERE a.user_id = ? ORDER BY a.archived, a.created_at`,
      [userId],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type as (typeof ACCOUNT_TYPES)[number],
      initialBalanceCents: r.initial_balance_cents,
      balanceCents: Number(r.balance),
      archived: r.archived === 1,
      createdAt: r.created_at,
    }));
  }

  getAccount(userId: string, id: string) {
    const acc = this.listAccounts(userId).find((a) => a.id === id);
    if (!acc) throw notFound('Conta');
    return acc;
  }

  updateAccount(userId: string, id: string, input: unknown) {
    const p = parse(updateAccountSchema, input);
    const cur = this.getAccount(userId, id);
    this.ctx.db.run('UPDATE accounts SET name = ?, type = ?, initial_balance_cents = ?, archived = ? WHERE id = ?', [
      p.name ?? cur.name,
      p.type ?? cur.type,
      p.initialBalanceCents ?? cur.initialBalanceCents,
      (p.archived ?? cur.archived) ? 1 : 0,
      id,
    ]);
    return this.getAccount(userId, id);
  }

  deleteAccount(userId: string, id: string) {
    this.getAccount(userId, id);
    this.ctx.db.run('DELETE FROM accounts WHERE id = ?', [id]);
  }

  // ------------------------------------------------------------ lançamentos

  createTransaction(userId: string, input: unknown): Transaction {
    const d = parse(createTxSchema, input);
    if (d.accountId) this.getAccount(userId, d.accountId);
    const id = randomUUID();
    this.ctx.db.run(
      `INSERT INTO transactions (id, user_id, account_id, type, amount_cents, category, description, date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, d.accountId ?? null, d.type, d.amountCents, d.category, d.description ?? null, d.date, nowIso(this.ctx)],
    );
    return this.getTransaction(userId, id);
  }

  getTransaction(userId: string, id: string): Transaction {
    const r = this.ctx.db.get<TxRow>('SELECT * FROM transactions WHERE id = ? AND user_id = ?', [id, userId]);
    if (!r) throw notFound('Lançamento');
    return toTx(r);
  }

  listTransactions(userId: string, input: unknown = {}): Transaction[] {
    const f = parse(listTxSchema, input ?? {});
    return this.ctx.db
      .all<TxRow>(
        `SELECT * FROM transactions WHERE user_id = @userId
           AND (@from IS NULL OR date >= @from) AND (@to IS NULL OR date <= @to)
           AND (@type IS NULL OR type = @type) AND (@category IS NULL OR category = @category)
           AND (@accountId IS NULL OR account_id = @accountId)
         ORDER BY date DESC, created_at DESC LIMIT @limit`,
        { userId, from: f.from, to: f.to, type: f.type, category: f.category, accountId: f.accountId, limit: f.limit },
      )
      .map(toTx);
  }

  updateTransaction(userId: string, id: string, input: unknown): Transaction {
    const p = parse(updateTxSchema, input);
    const cur = this.getTransaction(userId, id);
    if (p.accountId) this.getAccount(userId, p.accountId);
    this.ctx.db.run(
      'UPDATE transactions SET type = ?, amount_cents = ?, category = ?, description = ?, date = ?, account_id = ? WHERE id = ?',
      [
        p.type ?? cur.type,
        p.amountCents ?? cur.amountCents,
        p.category ?? cur.category,
        p.description !== undefined ? p.description : cur.description,
        p.date ?? cur.date,
        p.accountId !== undefined ? p.accountId : cur.accountId,
        id,
      ],
    );
    return this.getTransaction(userId, id);
  }

  deleteTransaction(userId: string, id: string) {
    this.getTransaction(userId, id);
    this.ctx.db.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  // ------------------------------------------------------------ metas / objetivos

  createGoal(userId: string, input: unknown) {
    const d = parse(createGoalSchema, input);
    const id = randomUUID();
    const today = userNow(this.ctx, userId).date;
    this.ctx.db.transaction(() => {
      this.ctx.db.run(
        `INSERT INTO goals (id, user_id, name, kind, target_cents, deadline, description, archived, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, userId, d.name, d.kind, d.targetCents, d.deadline ?? null, d.description ?? null, d.archived ? 1 : 0, nowIso(this.ctx)],
      );
      if (d.initialCents) this.insertContribution(id, d.initialCents, today, 'Saldo inicial');
    });
    return this.getGoal(userId, id);
  }

  listGoals(userId: string, opts: { includeArchived?: boolean } = {}) {
    const rows = this.ctx.db.all<GoalRow>(
      `SELECT * FROM goals WHERE user_id = ? ${opts.includeArchived ? '' : 'AND archived = 0'} ORDER BY deadline IS NULL, deadline, created_at`,
      [userId],
    );
    const today = userNow(this.ctx, userId).date;
    return rows.map((r) => this.toGoal(r, today));
  }

  getGoal(userId: string, id: string) {
    return this.toGoal(this.goalRow(userId, id), userNow(this.ctx, userId).date);
  }

  updateGoal(userId: string, id: string, input: unknown) {
    const p = parse(updateGoalSchema, input);
    const cur = this.goalRow(userId, id);
    this.ctx.db.run(
      'UPDATE goals SET name = ?, kind = ?, target_cents = ?, deadline = ?, description = ?, archived = ? WHERE id = ?',
      [
        p.name ?? cur.name,
        p.kind ?? cur.kind,
        p.targetCents ?? cur.target_cents,
        p.deadline !== undefined ? p.deadline : cur.deadline,
        p.description !== undefined ? p.description : cur.description,
        p.archived !== undefined ? (p.archived ? 1 : 0) : cur.archived,
        id,
      ],
    );
    return this.getGoal(userId, id);
  }

  deleteGoal(userId: string, id: string) {
    this.goalRow(userId, id);
    this.ctx.db.run('DELETE FROM goals WHERE id = ?', [id]);
  }

  addContribution(userId: string, goalId: string, input: unknown) {
    const d = parse(contributionSchema, input);
    const goal = this.getGoal(userId, goalId);
    if (d.amountCents < 0 && goal.progress.savedCents + d.amountCents < 0) throw badRequest('Retirada maior que o valor acumulado');
    this.insertContribution(goalId, d.amountCents, d.date ?? userNow(this.ctx, userId).date, d.note ?? null);
    return this.getGoal(userId, goalId);
  }

  deleteContribution(userId: string, goalId: string, contributionId: string) {
    this.goalRow(userId, goalId);
    const r = this.ctx.db.run('DELETE FROM goal_contributions WHERE id = ? AND goal_id = ?', [contributionId, goalId]);
    if (!r.changes) throw notFound('Aporte');
    return this.getGoal(userId, goalId);
  }

  // ------------------------------------------------------------ orçamento

  upsertBudget(userId: string, input: unknown) {
    const d = parse(budgetSchema, input);
    this.ctx.db.run(
      `INSERT INTO budgets (id, user_id, month, category, limit_cents) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, month, category) DO UPDATE SET limit_cents = excluded.limit_cents`,
      [randomUUID(), userId, d.month, d.category, d.limitCents],
    );
    return this.monthReport(userId, d.month).categories.find((c) => c.category === d.category)!;
  }

  deleteBudget(userId: string, monthInput: string, category: string) {
    parse(month, monthInput);
    const r = this.ctx.db.run('DELETE FROM budgets WHERE user_id = ? AND month = ? AND category = ?', [userId, monthInput, category]);
    if (!r.changes) throw notFound('Orçamento');
  }

  /** Copia os limites de um mês para outro (planejamento recorrente). */
  copyBudgets(userId: string, fromMonth: string, toMonth: string) {
    parse(month, fromMonth);
    parse(month, toMonth);
    const rows = this.ctx.db.all<{ category: string; limit_cents: number }>(
      'SELECT category, limit_cents FROM budgets WHERE user_id = ? AND month = ?',
      [userId, fromMonth],
    );
    this.ctx.db.transaction(() => {
      for (const r of rows) {
        this.ctx.db.run(
          `INSERT INTO budgets (id, user_id, month, category, limit_cents) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (user_id, month, category) DO NOTHING`,
          [randomUUID(), userId, toMonth, r.category, r.limit_cents],
        );
      }
    });
    return this.monthReport(userId, toMonth);
  }

  // ------------------------------------------------------------ relatórios

  monthReport(userId: string, monthInput?: string) {
    const m = monthInput ?? monthKey(userNow(this.ctx, userId).date);
    parse(month, m);
    const from = `${m}-01`;
    const to = endOfMonth(from);
    const totals = this.ctx.db.get<{ income: number | null; expense: number | null }>(
      `SELECT SUM(CASE WHEN type='income' THEN amount_cents END) AS income,
              SUM(CASE WHEN type='expense' THEN amount_cents END) AS expense
       FROM transactions WHERE user_id = ? AND date >= ? AND date <= ?`,
      [userId, from, to],
    )!;
    const spent = this.ctx.db.all<{ category: string; total: number }>(
      `SELECT category, SUM(amount_cents) AS total FROM transactions
       WHERE user_id = ? AND type = 'expense' AND date >= ? AND date <= ? GROUP BY category`,
      [userId, from, to],
    );
    const budgets = this.ctx.db.all<{ category: string; limit_cents: number }>(
      'SELECT category, limit_cents FROM budgets WHERE user_id = ? AND month = ?',
      [userId, m],
    );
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
    const income = Number(totals.income ?? 0);
    const expense = Number(totals.expense ?? 0);
    return {
      month: m,
      incomeCents: income,
      expenseCents: expense,
      netCents: income - expense,
      savingsRate: income > 0 ? Math.round(((income - expense) / income) * 1000) / 10 : null,
      categories,
    };
  }

  cashflow(userId: string, months = 6) {
    const n = Math.min(Math.max(months, 1), 24);
    const current = startOfMonth(userNow(this.ctx, userId).date);
    return Array.from({ length: n }, (_, i) => {
      const r = this.monthReport(userId, monthKey(addMonths(current, i - n + 1)));
      return { month: r.month, incomeCents: r.incomeCents, expenseCents: r.expenseCents, netCents: r.netCents };
    });
  }

  /** Média de despesas dos 3 meses completos anteriores (ou do mês atual se não houver histórico). */
  avgMonthlyExpense(userId: string): number {
    const current = startOfMonth(userNow(this.ctx, userId).date);
    const months = [1, 2, 3].map((i) => this.monthReport(userId, monthKey(addMonths(current, -i))).expenseCents).filter((v) => v > 0);
    if (months.length) return Math.round(months.reduce((a, b) => a + b, 0) / months.length);
    return this.monthReport(userId, monthKey(current)).expenseCents;
  }

  summary(userId: string) {
    const accounts = this.listAccounts(userId).filter((a) => !a.archived);
    const goals = this.listGoals(userId);
    const emergencyGoals = goals.filter((g) => g.kind === 'emergency_reserve');
    // Se houver meta de reserva, ela é a fonte; senão, somamos contas do tipo "reserve" (evita contagem dupla)
    const reserveCents = emergencyGoals.length
      ? emergencyGoals.reduce((a, g) => a + g.progress.savedCents, 0)
      : accounts.filter((a) => a.type === 'reserve').reduce((a, c) => a + c.balanceCents, 0);
    const month = this.monthReport(userId);
    return {
      totalBalanceCents: accounts.reduce((a, c) => a + c.balanceCents, 0),
      accounts,
      month,
      reserve: emergencyReserve(reserveCents, this.avgMonthlyExpense(userId)),
      goals: goals.map((g) => ({ id: g.id, name: g.name, kind: g.kind, targetCents: g.targetCents, deadline: g.deadline, progress: g.progress })),
      alerts: {
        budgetsOver: month.categories.filter((c) => c.status === 'over').map((c) => c.category),
        budgetsWarning: month.categories.filter((c) => c.status === 'warning').map((c) => c.category),
        goalsBehind: goals.filter((g) => g.progress.status === 'behind' || g.progress.status === 'overdue').map((g) => g.name),
      },
    };
  }

  simulate(input: unknown) {
    return simulateSavings(parse(simulateSchema, input));
  }

  // ------------------------------------------------------------ internos

  private insertContribution(goalId: string, amountCents: number, d: string, note: string | null) {
    this.ctx.db.run(
      'INSERT INTO goal_contributions (id, goal_id, amount_cents, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [randomUUID(), goalId, amountCents, d, note, nowIso(this.ctx)],
    );
  }

  private goalRow(userId: string, id: string): GoalRow {
    const r = this.ctx.db.get<GoalRow>('SELECT * FROM goals WHERE id = ? AND user_id = ?', [id, userId]);
    if (!r) throw notFound('Meta');
    return r;
  }

  private toGoal(r: GoalRow, today: string) {
    const contributions = this.ctx.db
      .all<ContribRow>('SELECT * FROM goal_contributions WHERE goal_id = ? ORDER BY date DESC, created_at DESC, rowid DESC', [r.id])
      .map((c) => ({ id: c.id, amountCents: c.amount_cents, date: c.date, note: c.note, createdAt: c.created_at }));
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
      archived: r.archived === 1,
      createdAt: r.created_at,
      progress,
      contributions,
    };
  }
}
