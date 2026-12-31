// Formas das respostas da API (espelham apps/api). Dinheiro em centavos; datas YYYY-MM-DD; horas HH:mm.

export interface User {
  id: string;
  email: string;
  name: string;
  timezone: string;
  /** Layout da tela de Início (ver lib/home-layout.ts). `null` = layout padrão. */
  homeLayout?: string | null;
  /** Permissões extras (ADR 0008). `docs_codigo` libera /docfilescode. */
  permissions?: string[];
}

export type EventKind = 'event' | 'task' | 'study' | 'workout' | 'habit' | 'reminder';

export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly';
  interval?: number;
  byWeekday?: number[];
  until?: string;
  count?: number;
}

export interface Occurrence {
  eventId: string;
  date: string;
  title: string;
  description: string | null;
  kind: EventKind;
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

export interface EventDef {
  id: string;
  title: string;
  description: string | null;
  kind: EventKind;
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
}

export interface Week {
  weekStart: string;
  weekEnd: string;
  today: string;
  days: { date: string; weekday: number; occurrences: Occurrence[] }[];
}

export interface Plan {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  startDate: string;
  endDate: string;
  source: 'manual' | 'ai';
  stats: { totalSessions: number; completedSessions: number; progress: number; nextSession: Occurrence | null };
}

/** `GET /routine/plans/:id`: o plano com todas as sessões. */
export interface PlanDetail extends Plan {
  sessions: Occurrence[];
}

export interface StudyPreview {
  startDate: string;
  endDate: string;
  slots: number;
  sessions: { date: string; title: string; type: 'content' | 'review' | 'practice' }[];
  recurring: boolean;
  warnings: string[];
  totalHours: number;
  minutesPerSession: number;
  conflicts: { date: string; with: string[] }[];
}

export type FrequencyType = 'daily' | 'weekdays' | 'times_per_week';

export interface HabitTemplate {
  key: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  color: string;
  frequencyType: FrequencyType;
  weekdays?: number[];
  timesPerWeek?: number;
  targetMinutes?: number;
  suggestedTime?: string;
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
  today: { date: string; scheduled: boolean; done: boolean };
  stats: {
    currentStreak: number;
    longestStreak: number;
    streakUnit: 'days' | 'weeks';
    completionRate30d: number;
    totalCheckins: number;
    lastCheckin: string | null;
    thisWeek: { done: number; target: number; percent: number };
  };
  linkedEventId: string | null;
  /** Quanto da meta desta semana já era esperado até hoje (dias programados que já chegaram); base do ritmo. */
  weekExpected?: number;
}

export interface HabitHistory {
  habitId: string;
  from: string;
  to: string;
  /** `note` e `time` (HH:mm, hora local do registro; null em marcação retroativa) vieram na etapa 3. */
  days: { date: string; scheduled: boolean; done: boolean; value: number | null; note?: string | null; time?: string | null }[];
}

export interface HabitWeekCount {
  weekStart: string;
  weekEnd: string;
  done: number;
  target: number;
  percent: number;
}

/** `GET /habits/weekly`: semanas de segunda a domingo, por hábito ativo e no total. */
export interface HabitWeekly {
  weeks: { weekStart: string; weekEnd: string }[];
  habits: { habitId: string; name: string; icon: string | null; color: string | null; frequencyType: FrequencyType; startDate: string; weeks: HabitWeekCount[] }[];
  totals: HabitWeekCount[];
}

/** `GET /habits/checkin-times`: grade [dia da semana 0 = domingo][hora 0–23]. */
export interface CheckinTimes {
  from: string;
  to: string;
  timezone: string;
  total: number;
  withTime: number;
  grid: number[][];
}

export interface WeekProgress {
  weekStart: string;
  weekEnd: string;
  overall: { done: number; target: number; percent: number };
  habits: { habitId: string; name: string; icon: string | null; color: string | null; done: number; target: number; percent: number; expected?: number }[];
  recurring: { eventId: string; title: string; kind: string; color: string | null; done: number; total: number; percent: number }[];
}

export interface Account {
  id: string;
  name: string;
  type: 'checking' | 'savings' | 'investment' | 'reserve' | 'cash';
  initialBalanceCents: number;
  balanceCents: number;
  archived: boolean;
}

export interface Transaction {
  id: string;
  accountId: string | null;
  type: 'income' | 'expense';
  amountCents: number;
  category: string;
  description: string | null;
  date: string;
}

export type GoalStatus = 'completed' | 'on_track' | 'behind' | 'overdue' | 'no_deadline';

export interface GoalProgress {
  savedCents: number;
  remainingCents: number;
  percent: number;
  monthsLeft: number | null;
  requiredMonthlyCents: number | null;
  avgMonthlyCents: number;
  projectedCompletion: string | null;
  status: GoalStatus;
}

export interface Goal {
  id: string;
  name: string;
  kind: string;
  targetCents: number;
  deadline: string | null;
  description: string | null;
  archived: boolean;
  progress: GoalProgress;
  contributions: { id: string; amountCents: number; date: string; note: string | null }[];
}

export interface MonthReport {
  month: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  savingsRate: number | null;
  categories: { category: string; spentCents: number; limitCents: number | null; percentUsed: number | null; status: 'ok' | 'warning' | 'over' | 'no_budget' }[];
}

export interface Reserve {
  reserveCents: number;
  avgMonthlyExpenseCents: number;
  coverageMonths: number | null;
  recommendedCents: number;
  recommendedMonths: number;
  percentOfRecommended: number | null;
}

export interface FinanceSummary {
  totalBalanceCents: number;
  accounts: Account[];
  month: MonthReport;
  reserve: Reserve;
  goals: { id: string; name: string; kind: string; targetCents: number; deadline: string | null; progress: GoalProgress }[];
  alerts: { budgetsOver: string[]; budgetsWarning: string[]; goalsBehind: string[] };
}

export interface VaultStatus {
  configured: boolean;
  pendingConfirmation: boolean;
  unlocked: boolean;
  sessionExpiresAt: string | null;
  lockedUntil: string | null;
  rotationDays: number;
  recoveryCodesLeft: number;
  entryCount: number;
  expiredCount: number;
  expiringCount: number;
}

export interface Strength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  entropyBits: number;
}

export interface VaultEntry {
  id: string;
  title: string;
  username: string | null;
  url: string | null;
  category: string | null;
  createdAt: string;
  passwordChangedAt: string;
  ageDays: number;
  daysUntilExpiry: number;
  status: 'ok' | 'expiring' | 'expired';
  strength: Strength;
  notes?: string | null;
  generatedPassword?: string;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  severity: 'info' | 'warning' | 'critical';
  read: boolean;
  createdAt: string;
}

export interface Dashboard {
  user: { name: string; timezone: string };
  now: { date: string; time: string; weekday: number };
  greeting: string;
  routine: {
    today: Occurrence[];
    summary: { total: number; completed: number; pendingTasks: number; plannedMinutes: number };
    next: Occurrence | null;
    importantThisWeek: Occurrence[];
  };
  habits: { done: number; total: number; items: { id: string; name: string; icon: string | null; color: string | null; done: boolean; scheduled: boolean; streak: number; streakUnit: string }[] };
  weekProgress: WeekProgress;
  plans: {
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    /** `upcoming`: a 1ª sessão ainda não chegou. */
    status: 'active' | 'upcoming';
    progress: number;
    completedSessions: number;
    totalSessions: number;
    nextSession: Occurrence | null;
  }[];
  finance: {
    totalBalanceCents: number;
    month: { month: string; incomeCents: number; expenseCents: number; netCents: number; savingsRate: number | null };
    reserve: Reserve;
    goals: FinanceSummary['goals'];
    alerts: FinanceSummary['alerts'];
  };
  vault: { configured: boolean; entryCount: number; expiredCount: number; expiringCount: number };
  notifications: { unread: number; critical: number; latest: AppNotification[] };
}

export type AiProviderId = 'gemini' | 'openai' | 'anthropic';

/** Uma IA conectada (chave e modelo são por provedor; ADR 0011). */
export interface AiConnection {
  provider: AiProviderId;
  name: string;
  model: string;
  baseUrl: string | null;
  free: boolean;
  configured: boolean;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
}

export interface AiSettings {
  configured: boolean;
  provider: AiProviderId | null;
  model: string | null;
  baseUrl: string | null;
  temperature: number;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
  /** 'auto' = escolhe a IA pelo tipo de pedido; um provedor = sempre esse */
  routing: 'auto' | AiProviderId;
  simpleProvider: AiProviderId;
  complexProvider: AiProviderId;
  connections: AiConnection[];
}

export interface AiProvider {
  id: AiProviderId;
  name: string;
  label: string;
  free: boolean;
  defaultModel: string;
  suggestedModels: string[];
  requiresApiKey: boolean;
  keyUrl: string;
}

/** Qual IA respondeu e por quê. */
export interface AiModelInfo {
  provider: AiProviderId;
  providerName: string;
  model: string;
  auto?: boolean;
  tier?: 'simples' | 'complexo' | null;
  reason?: string;
  note: string;
}

export interface AiAction {
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  mutates: boolean;
  result: unknown;
}

export interface AiChatResponse {
  conversationId: string;
  reply: string;
  actions: AiAction[];
  changedData: boolean;
  truncated: boolean;
  model: AiModelInfo | null;
  /** IA fixada nesta conversa ("usa o Claude"); null = automático */
  pin: { provider: AiProviderId; model: string } | null;
  /** A mensagem trocou a IA da conversa (o painel atualiza o seletor) */
  pinChanged: boolean;
  /** O pedido citou uma IA ("no Google", "usa o Claude e…"): o assistente pergunta por qual IA fazer. */
  aiChoice?: { options: { label: string; answer: string }[] } | null;
}

export interface AiConversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: number;
}


// ------------------------------------------------------------ documentação de código (/docfilescode, ADR 0008)

export type DocFieldKind = 'title' | 'button' | 'input' | 'select' | 'textarea' | 'toggle' | 'list' | 'chart' | 'kpi' | 'card' | 'nav' | 'text';
export type DocFrame = 'page' | 'panel' | 'sheet';
export type DocCodeRole = 'tela' | 'rota' | 'serviço' | 'apoio';
export type DocTableAccess = 'lê' | 'grava' | 'lê e grava';

/** Tabela do banco ligada a um campo ou tela; o nome já vem com o schema do ambiente. */
export interface DocTable {
  table: string;
  access: DocTableAccess;
  note?: string;
  what: string;
  columns: string[];
}

/** Índice por tabela (/devdocs/tables): colunas e cada campo de tela que lê ou grava a tabela. */
export interface DocTableIndexEntry {
  table: string;
  what: string;
  columns: string[];
  always: boolean;
  usedBy: { screenId: string; screenTitle: string; fieldId: string; fieldLabel: string; access: DocTableAccess; note?: string }[];
}

export interface DocScreenSummary {
  id: string;
  title: string;
  route: string;
  frame: DocFrame;
  summary: string;
  fieldCount: number;
  files: string[];
  tables: string[];
}

export interface DocSnippet {
  file: string;
  role: DocCodeRole;
  anchor: string;
  found: boolean;
  startLine: number;
  endLine: number;
  code: string;
}

export interface DocField {
  id: string;
  label: string;
  kind: DocFieldKind;
  what: string;
  api?: { method: string; path: string };
  /** Ausente: o campo não fala com a API. Vazio: fala, mas não usa o banco. */
  tables?: DocTable[];
  code: DocSnippet[];
}

export interface DocScreen extends Omit<DocScreenSummary, 'fieldCount' | 'files' | 'tables'> {
  fields: DocField[];
  /** Tabelas de todos os campos da tela, uma vez cada. */
  tables: DocTable[];
  /** Tabelas que toda chamada logada usa (sessão e limite de chamadas). */
  alwaysTables: DocTable[];
}

export interface DocFile {
  file: string;
  lineCount: number;
  code: string;
}
/** Caderno Preto: uma página do caderno pessoal. */
export type NoteKind = 'conversar' | 'anotar' | 'ideia';
export interface NotebookNote {
  id: string;
  title: string;
  body: string;
  kind: NoteKind;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface NotebookCounts {
  total: number;
  conversar: number;
  anotar: number;
  ideia: number;
  archived: number;
}
