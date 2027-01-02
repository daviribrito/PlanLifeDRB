/**
 * Mapa da página /docfilescode: tela → campo → arquivos (front, rota da API, regra de negócio)
 * e as tabelas do banco que cada campo lê e grava.
 *
 * Cada `CodeRef` aponta para um trecho pelo texto (`anchor`), não pelo número da linha: o trecho
 * mostrado acompanha o código atual mesmo quando as linhas mudam de lugar. O teste
 * `devdocs.test.ts` falha se uma âncora sumir do arquivo — mexeu na tela, atualize aqui.
 */

export type FieldKind = 'title' | 'button' | 'input' | 'select' | 'textarea' | 'toggle' | 'list' | 'chart' | 'kpi' | 'card' | 'nav' | 'text';

export interface CodeRef {
  file: string;
  /** Texto que identifica a linha inicial do trecho (primeira ocorrência no arquivo). */
  anchor: string;
  /** Quantas linhas mostrar a partir da âncora (padrão 14). */
  lines?: number;
  /** Rótulo curto do papel do trecho (ex.: "rota", "serviço"). */
  role: 'tela' | 'rota' | 'serviço' | 'apoio';
}

export interface DocField {
  id: string;
  label: string;
  kind: FieldKind;
  /** O que o campo faz, em uma frase. */
  what: string;
  /** Chamada à API disparada pelo campo, se houver. */
  api?: { method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string };
  /**
   * Tabelas do banco que o campo lê e grava (pela rota e pelo serviço). Obrigatório quando há `api`;
   * `[]` = não usa o banco (cálculo na API ou dado guardado no aparelho). Fora isso, toda chamada
   * logada também passa por `ALWAYS_TABLES`.
   */
  tables?: TableUse[];
  code: CodeRef[];
}

export interface DocScreen {
  id: string;
  title: string;
  /** Rota no app (ou onde a tela aparece, quando é painel/folha). */
  route: string;
  /** Como a tela aparece: página inteira, painel lateral ou folha (sheet) sobre a página. */
  frame: 'page' | 'panel' | 'sheet';
  summary: string;
  fields: DocField[];
}

/** O que cada tabela guarda. Tabelas do app ficam no schema `planlifedrb` (no dev: `planlifedrb_dev`, ADR 0007). */
export const TABLES = {
  'auth.users': {
    schema: 'auth',
    what: 'Contas do Supabase Auth (e-mail e senha). Gerida pelo Supabase, fora do schema do app.',
    columns: ['id', 'email', 'encrypted_password', 'raw_app_meta_data'],
  },
  perfis: {
    schema: 'app',
    what: 'Perfil do usuário no app: nome, fuso horário, termos aceitos e layout do Início.',
    columns: ['user_id', 'nome', 'termos_aceitos_em', 'versao_termos', 'ativo', 'fuso_horario', 'criado_em', 'atualizado_em', 'layout_inicio', 'notificacoes_geradas_em'],
  },
  permissoes: {
    schema: 'app',
    what: 'Permissões extras por usuário (ex.: docs_codigo para esta página). Sem escrita pelo app.',
    columns: ['user_id', 'permissao', 'concedida_em'],
  },
  rate_limits: {
    schema: 'app',
    what: 'Contador de chamadas por usuário ou IP, por janela de tempo (ADR 0009).',
    columns: ['bucket', 'window_start', 'hits'],
  },
  events: {
    schema: 'app',
    what: 'Eventos da agenda (únicos ou recorrentes), inclusive as sessões dos planos e os blocos dos hábitos.',
    columns: ['id', 'user_id', 'title', 'description', 'kind', 'category', 'color', 'date', 'start_time', 'end_time', 'recurrence', 'important', 'reminder_minutes', 'plan_id', 'habit_id', 'created_at', 'updated_at'],
  },
  event_exceptions: {
    schema: 'app',
    what: 'Datas em que um evento recorrente não acontece (ocorrência editada, excluída ou pulada).',
    columns: ['event_id', 'user_id', 'date'],
  },
  event_completions: {
    schema: 'app',
    what: 'Ocorrências marcadas como concluídas: um registro por evento e data.',
    columns: ['event_id', 'user_id', 'date', 'completed_at'],
  },
  plans: {
    schema: 'app',
    what: 'Planos de estudo/rotina; as sessões ficam em events (plan_id).',
    columns: ['id', 'user_id', 'title', 'description', 'kind', 'start_date', 'end_date', 'source', 'meta', 'created_at'],
  },
  habits: {
    schema: 'app',
    what: 'Hábitos: nome, ícone, cor, frequência, meta em minutos, lembrete e arquivado.',
    columns: ['id', 'user_id', 'name', 'description', 'icon', 'color', 'category', 'template_key', 'frequency_type', 'weekdays', 'times_per_week', 'target_minutes', 'reminder_time', 'start_date', 'archived', 'created_at', 'updated_at'],
  },
  habit_checkins: {
    schema: 'app',
    what: 'Check-ins dos hábitos: um por hábito e dia, com minutos e nota.',
    columns: ['habit_id', 'user_id', 'date', 'value', 'note', 'created_at'],
  },
  accounts: {
    schema: 'app',
    what: 'Contas financeiras com saldo inicial; o saldo atual sai dos lançamentos.',
    columns: ['id', 'user_id', 'name', 'type', 'initial_balance_cents', 'archived', 'created_at'],
  },
  transactions: {
    schema: 'app',
    what: 'Lançamentos de receita e despesa, em centavos, com categoria, data e conta.',
    columns: ['id', 'user_id', 'account_id', 'type', 'amount_cents', 'category', 'description', 'date', 'created_at'],
  },
  budgets: {
    schema: 'app',
    what: 'Orçamento: limite mensal por categoria de despesa.',
    columns: ['id', 'user_id', 'month', 'category', 'limit_cents'],
  },
  goals: {
    schema: 'app',
    what: 'Metas financeiras: valor alvo, prazo e arquivada.',
    columns: ['id', 'user_id', 'name', 'kind', 'target_cents', 'deadline', 'description', 'archived', 'created_at'],
  },
  goal_contributions: {
    schema: 'app',
    what: 'Aportes e retiradas de cada meta.',
    columns: ['id', 'goal_id', 'user_id', 'amount_cents', 'date', 'note', 'created_at'],
  },
  vault_config: {
    schema: 'app',
    what: 'Configuração do cofre: chave cifrada, 2FA, tentativas erradas, bloqueio e prazo de troca.',
    columns: ['user_id', 'salt', 'kdf', 'wrapped_dek', 'totp_secret_enc', 'totp_confirmed', 'last_totp_step', 'failed_attempts', 'locked_until', 'rotation_days', 'created_at', 'updated_at'],
  },
  vault_entries: {
    schema: 'app',
    what: 'Senhas do cofre, cifradas (data_enc), com a data da última troca.',
    columns: ['id', 'user_id', 'data_enc', 'created_at', 'password_changed_at', 'updated_at'],
  },
  vault_recovery_codes: {
    schema: 'app',
    what: 'Códigos de recuperação do cofre (só o hash) e quando foram usados.',
    columns: ['id', 'user_id', 'code_hash', 'used_at'],
  },
  vault_sessions: {
    schema: 'app',
    what: 'Sessões abertas do cofre (desbloqueado), com validade.',
    columns: ['user_id', 'token_hash', 'dek_enc', 'expires_at', 'created_at'],
  },
  notifications: {
    schema: 'app',
    what: 'Avisos gerados (agenda, hábitos, orçamento, metas, senhas vencendo), com lido/não lido.',
    columns: ['id', 'user_id', 'type', 'title', 'body', 'link', 'severity', 'dedupe_key', 'due_at', 'read_at', 'created_at'],
  },
  ai_settings: {
    schema: 'app',
    what: 'Escolha da IA: automático ou fixa, e qual IA atende pedidos simples e complexos.',
    columns: ['user_id', 'provider', 'model', 'api_key_enc', 'base_url', 'temperature', 'updated_at', 'routing', 'simple_provider', 'complex_provider'],
  },
  ai_connections: {
    schema: 'app',
    what: 'IAs conectadas: provedor, modelo, endereço e chave cifrada de cada uma.',
    columns: ['user_id', 'provider', 'model', 'api_key_enc', 'base_url', 'updated_at'],
  },
  ai_conversations: {
    schema: 'app',
    what: 'Conversas do assistente.',
    columns: ['id', 'user_id', 'title', 'created_at', 'updated_at'],
  },
  ai_messages: {
    schema: 'app',
    what: 'Mensagens das conversas, com as ações que a IA executou.',
    columns: ['id', 'conversation_id', 'user_id', 'role', 'content', 'actions', 'created_at', 'provider', 'model', 'route_reason'],
  },
  api_keys: {
    schema: 'app',
    what: 'Chaves de API e tokens de acesso do OAuth: nome, prefixo, hash da chave (key_hash), escopos, origem (manual ou oauth), validade, último uso e revogação. A chave em texto nunca é guardada.',
    columns: ['id', 'user_id', 'name', 'prefix', 'key_hash', 'scopes', 'source', 'client_id', 'created_at', 'expires_at', 'last_used_at', 'revoked_at'],
  },
  oauth_clients: {
    schema: 'app',
    what: 'Apps que se registraram no OAuth (ex.: Claude): nome e endereços de retorno.',
    columns: ['client_id', 'client_name', 'redirect_uris', 'created_at'],
  },
  oauth_codes: {
    schema: 'app',
    what: 'Códigos de autorização de uso único (só o hash), com PKCE, escopos, validade curta e quando foram usados.',
    columns: ['code_hash', 'client_id', 'user_id', 'redirect_uri', 'code_challenge', 'scopes', 'expires_at', 'used_at', 'created_at'],
  },
  notebook_notes: {
    schema: 'app',
    what: 'Páginas do Caderno Preto: título, texto, tipo (conversar, anotar ou ideia), fixada e arquivada.',
    columns: ['id', 'user_id', 'title', 'body', 'kind', 'pinned', 'archived', 'created_at', 'updated_at'],
  },
  oauth_refresh_tokens: {
    schema: 'app',
    what: 'Tokens de renovação do OAuth (só o hash) por usuário e app, com validade e revogação.',
    columns: ['token_hash', 'client_id', 'user_id', 'scopes', 'expires_at', 'revoked_at', 'created_at'],
  },
} as const satisfies Record<string, { schema: 'app' | 'auth'; what: string; columns: readonly string[] }>;

export type TableName = keyof typeof TABLES;
export type TableAccess = 'lê' | 'grava' | 'lê e grava';

export interface TableUse {
  table: TableName;
  access: TableAccess;
  /** Quando ou como a tabela é usada, se não for óbvio. */
  note?: string;
}

/** Toda chamada logada à API: sessão e fuso vêm de perfis e o limite de chamadas é contado em rate_limits. */
export const ALWAYS_TABLES: TableUse[] = [
  { table: 'perfis', access: 'lê', note: 'confere a sessão e pega o fuso' },
  { table: 'rate_limits', access: 'grava', note: 'conta o limite de chamadas' },
];

const use = (access: TableAccess) => (table: TableName, note?: string): TableUse => (note ? { table, access, note } : { table, access });
const grava = use('grava');
const leGrava = use('lê e grava');
const le = (...names: TableName[]): TableUse[] => names.map((t) => use('lê')(t));
const leNota = use('lê');

const AGENDA = le('events', 'event_exceptions', 'event_completions');
const HABITOS = le('habits', 'habit_checkins');
const MES = le('transactions', 'budgets');
const METAS = le('goals', 'goal_contributions');
const IA = le('ai_settings', 'ai_connections');
/** Concluir/desmarcar uma ocorrência da agenda (Início, plano, quiz). */
const CONCLUIR: TableUse[] = [
  ...le('events', 'event_exceptions'),
  grava('event_completions', 'marca ou desmarca o dia'),
  grava('habit_checkins', 'só se o evento é de um hábito: faz o check-in junto'),
];
/** Check-in de hábito (Início e Hábitos). */
const CHECKIN: TableUse[] = [
  ...le('habits', 'events'),
  grava('habit_checkins', 'marca ou desmarca o dia'),
  grava('event_completions', 'só se o hábito tem bloco na agenda: conclui o bloco junto'),
];

const W = (p: string) => `apps/web/src/${p}`;
const A = (p: string) => `apps/api/src/${p}`;
const tela = (file: string, anchor: string, lines?: number): CodeRef => ({ file, anchor, lines, role: 'tela' });
const rota = (file: string, anchor: string, lines = 6): CodeRef => ({ file: A(`modules/${file}`), anchor, lines, role: 'rota' });
const servico = (file: string, anchor: string, lines?: number): CodeRef => ({ file: A(`modules/${file}`), anchor, lines, role: 'serviço' });
const apoio = (file: string, anchor: string, lines?: number): CodeRef => ({ file, anchor, lines, role: 'apoio' });

const LOGIN = W('pages/Login.tsx');
const HOME = W('pages/Home.tsx');
const ROUTINE = W('pages/Routine.tsx');
const EVENT = W('components/EventSheet.tsx');
const STUDY = W('components/StudyPlanSheet.tsx');
const PLAN = W('components/PlanSheet.tsx');
const HABITS = W('pages/Habits.tsx');
const FINANCE = W('pages/Finance.tsx');
const VAULT = W('pages/Vault.tsx');
const NOTIF = W('pages/Notifications.tsx');
const NOTEBOOK = W('pages/Notebook.tsx');
const NB_LIB = W('lib/notebook.ts');
const SETTINGS = W('pages/Settings.tsx');
const AI = W('components/AiAssistant.tsx');
const QUIZ = W('components/StudyQuizSheet.tsx');
const QUIZ_LIB = A('modules/ai/study-quiz.ts');
const INTEG = W('components/integrations/IntegrationsSection.tsx');
const OAUTH_PAGE = W('pages/OAuthAuthorize.tsx');
const KEYS_LIB = A('lib/api-keys.ts');

export const SCREENS: DocScreen[] = [
  {
    id: 'login',
    title: 'Entrar / Criar conta',
    route: '/ (sem sessão)',
    frame: 'page',
    summary: 'Login e cadastro direto no Supabase Auth; o token volta para o app e passa a ir em toda chamada à API.',
    fields: [
      { id: 'nome', label: 'Nome', kind: 'input', what: 'Só no cadastro: vira o nome do perfil.', tables: [grava('perfis', 'no cadastro: o gatilho do Supabase cria o perfil com este nome')], code: [tela(LOGIN, '<span>Nome</span>', 4), apoio(W('services/authService.ts'), 'export function createAuthService', 20)] },
      { id: 'email', label: 'E-mail', kind: 'input', what: 'E-mail da conta Supabase.', tables: [leGrava('auth.users', 'conta no Supabase Auth')], code: [tela(LOGIN, '<span>E-mail</span>', 4)] },
      { id: 'senha', label: 'Senha', kind: 'input', what: 'Senha da conta; mínimo de 8 caracteres no cadastro.', tables: [leGrava('auth.users', 'conta no Supabase Auth')], code: [tela(LOGIN, '<span>Senha</span>', 12)] },
      { id: 'termos', label: 'Aceito os Termos', kind: 'toggle', what: 'Obrigatório no cadastro; a versão aceita fica registrada no perfil.', tables: [grava('perfis', 'no cadastro: versão e data dos termos aceitos')], code: [tela(LOGIN, 'Aceito os Termos de Uso', 3), apoio(W('services/authService.ts'), 'export const TERMOS_VERSAO', 2)] },
      {
        id: 'entrar',
        label: 'Entrar / Criar conta',
        kind: 'button',
        what: 'Chama o Supabase; com sessão válida guarda o token e o app passa a usar a API autenticada.',
        tables: [leGrava('auth.users', 'login ou criação da conta no Supabase Auth'), leGrava('perfis', 'lê o perfil; cria no cadastro (gatilho) ou ao vincular conta que já existia')],
        code: [tela(LOGIN, 'async function submit', 37), apoio(W('services/supabaseClient.ts'), 'export const loginPlanLife', 3), apoio(A('lib/require-auth.ts'), 'APP_NOT_LINKED', 6)],
      },
      { id: 'alternar', label: 'Alternar login/cadastro', kind: 'button', what: 'Troca o formulário entre entrar e criar conta.', code: [tela(LOGIN, 'const switchMode', 6)] },
    ],
  },
  {
    id: 'shell',
    title: 'Barra superior e navegação',
    route: 'todas as páginas',
    frame: 'page',
    summary: 'Barra do topo (marca, abas, avatar) e o dock/barra de abas com o contador de avisos.',
    fields: [
      { id: 'topbar', label: 'Barra superior', kind: 'nav', what: 'Marca e avatar com as iniciais do usuário; com o menu superior, também as abas, o sino e o tema.', api: { method: 'GET', path: '/api/auth/me' }, tables: le('perfis', 'permissoes'), code: [tela(W('components/Shell.tsx'), 'export function TopBar', 31), tela(W('components/Shell.tsx'), 'function TopActions', 20), rota('auth/auth.routes.ts', "app.get('/me'", 3), servico('auth/auth.service.ts', 'async getProfile(')] },
      { id: 'abas', label: 'Abas', kind: 'nav', what: 'Links das páginas principais; o item ativo segue a rota. Só aparecem com o menu superior (Ajustes).', code: [tela(W('components/Shell.tsx'), 'function PillTabs', 24), apoio(W('components/nav.ts'), 'export', 20)] },
      { id: 'dock', label: 'Dock / barra de abas', kind: 'nav', what: 'Navegação fixa; no computador só aparece com o menu lateral (padrão). No celular vira barra inferior com o menu "Mais".', code: [tela(W('components/Dock.tsx'), 'export function Dock', 26), tela(W('components/Dock.tsx'), 'function TabBar', 28)] },
      {
        id: 'contador',
        label: 'Contador de avisos',
        kind: 'text',
        what: 'Bolinha de não lidos, atualizada a cada 30 s.',
        api: { method: 'GET', path: '/api/notifications/count' },
        tables: le('notifications'),
        code: [tela(W('components/Dock.tsx'), "'/notifications/count'", 4), rota('notifications/notifications.routes.ts', "app.get('/count'", 2), servico('notifications/notifications.service.ts', 'async counts(')],
      },
    ],
  },
  {
    id: 'inicio',
    title: 'Início',
    route: '/',
    frame: 'page',
    summary: 'Painel do dia com widgets que o usuário arrasta, redimensiona e esconde; o layout fica salvo no perfil.',
    fields: [
      { id: 'status', label: 'Status do dia', kind: 'title', what: 'Próximo compromisso ou progresso dos hábitos de hoje.', api: { method: 'GET', path: '/api/dashboard' }, tables: [...le('perfis'), ...AGENDA, ...le('plans'), ...HABITOS, ...le('accounts'), ...MES, ...METAS, ...le('vault_config', 'vault_entries', 'vault_recovery_codes', 'notifications')], code: [tela(HOME, 'const live =', 12), apoio(A('app.ts'), "scope.get('/dashboard'", 2), servico('dashboard/dashboard.service.ts', 'async overview(', 30)] },
      { id: 'hoje', label: 'Widget Hoje', kind: 'list', what: 'Compromissos de hoje; o círculo marca como concluído.', api: { method: 'POST', path: '/api/routine/events/:id/occurrences/:date/complete' }, tables: CONCLUIR, code: [tela(HOME, '<article className="card today-card">', 20), tela(HOME, 'const completeOcc = useAction', 3), rota('routine/routine.routes.ts', 'occurrences/:date/complete', 4), servico('routine/routine.service.ts', 'async setCompleted(')] },
      { id: 'perguntas', label: 'Perguntas da IA (Hoje)', kind: 'button', what: 'Nas sessões de estudo de hoje ainda abertas, o ícone de brilho abre as perguntas da IA sobre o tema (folha Perguntas da IA).', code: [tela(HOME, '{aiOn && !o.completed && canQuiz(o) && (', 5), apoio(W('lib/study-quiz.ts'), 'export function canQuiz(', 3)] },
      { id: 'habitos', label: 'Hábitos de hoje', kind: 'list', what: 'Marca/desmarca o check-in do dia.', api: { method: 'PUT', path: '/api/habits/:id/checkins/:date' }, tables: CHECKIN, code: [tela(HOME, 'const checkHabit = useAction', 3), rota('habits/habits.routes.ts', "app.put('/:id/checkins/:date'", 4), servico('habits/habits.service.ts', 'async checkin(')] },
      { id: 'kpis', label: 'KPIs da semana', kind: 'kpi', what: 'Agenda, ritmo de hábitos e saldo comparados com a semana/mês anterior. O ritmo esperado conta só os dias programados de cada hábito (seg a sex, na terça = 40%).', api: { method: 'GET', path: '/api/routine/range' }, tables: AGENDA, code: [tela(HOME, 'const perDay = range.data', 12), rota('routine/routine.routes.ts', "app.get('/range'", 2), servico('routine/routine.service.ts', 'async range('), apoio(W('lib/home-calc.ts'), 'export function habitsPace(', 7), apoio(A('modules/habits/habit-stats.ts'), 'export function weekExpected(', 22)] },
      { id: 'saldo', label: 'Saldo mensal', kind: 'chart', what: 'Entradas e saídas dos últimos 12 meses.', api: { method: 'GET', path: '/api/finance/reports/cashflow' }, tables: MES, code: [tela(HOME, "'/finance/reports/cashflow?months=12'", 2), rota('finance/finance.routes.ts', "app.get('/reports/cashflow'", 2), servico('finance/finance.service.ts', 'async cashflow(')] },
      { id: 'planos', label: 'Planos de estudo', kind: 'list', what: 'Planos em andamento e os que ainda vão começar, com sessões feitas e a próxima.', api: { method: 'GET', path: '/api/dashboard' }, tables: [...le('plans'), ...AGENDA], code: [tela(HOME, 'Planos de estudo', 30), servico('dashboard/dashboard.service.ts', 'const active = activePlans', 12)] },
      { id: 'gastos', label: 'Gastos por categoria', kind: 'chart', what: 'Donut com as categorias que mais gastaram no mês.', api: { method: 'GET', path: '/api/finance/reports/month' }, tables: MES, code: [tela(HOME, "'/finance/reports/month'", 2), rota('finance/finance.routes.ts', "app.get('/reports/month'", 2), servico('finance/finance.service.ts', 'async monthReport(')] },
      { id: 'layout', label: 'Personalizar layout', kind: 'card', what: 'Arrastar, redimensionar e ocultar widgets; salva no perfil.', api: { method: 'PATCH', path: '/api/auth/me' }, tables: [grava('perfis', 'layout_inicio')], code: [tela(W('components/HomeGrid.tsx'), 'export function HomeGrid', 24), apoio(W('lib/useHomeLayout.ts'), "api<User>('/auth/me', { method: 'PATCH'", 4), rota('auth/auth.routes.ts', "app.patch('/me'", 3), servico('auth/auth.service.ts', 'async updateProfile(')] },
    ],
  },
  {
    id: 'rotina',
    title: 'Rotina',
    route: '/rotina',
    frame: 'page',
    summary: 'Agenda em dia, semana ou mês, com eventos recorrentes e planos de estudo.',
    fields: [
      { id: 'plano', label: 'Plano de estudos', kind: 'button', what: 'Abre a folha para gerar sessões de estudo a partir de um roadmap.', code: [tela(ROUTINE, '/> Plano de estudos', 2)] },
      { id: 'novo', label: 'Novo evento', kind: 'button', what: 'Abre a folha de evento já com a data selecionada.', code: [tela(ROUTINE, '/> Novo evento', 2)] },
      { id: 'visao', label: 'Dia / Semana / Mês', kind: 'select', what: 'Troca a visualização; mês usa o intervalo, dia e semana usam a semana.', code: [tela(ROUTINE, 'label="Visualização"', 10)] },
      { id: 'semana', label: 'Faixa da semana', kind: 'nav', what: 'Dias da semana para navegar; destaca hoje.', api: { method: 'GET', path: '/api/routine/week' }, tables: AGENDA, code: [tela(ROUTINE, 'function WeekStrip(', 28), rota('routine/routine.routes.ts', "app.get('/week'", 2), servico('routine/routine.service.ts', 'async week(')] },
      { id: 'grade', label: 'Grade de horários', kind: 'card', what: 'Blocos por horário; clique duplo cria evento no horário.', code: [tela(ROUTINE, 'function TimeGrid(', 30)] },
      { id: 'mes', label: 'Mês', kind: 'card', what: 'Calendário mensal com as ocorrências.', api: { method: 'GET', path: '/api/routine/range' }, tables: AGENDA, code: [tela(ROUTINE, 'function MonthGrid(', 24), servico('routine/routine.service.ts', 'async range(')] },
      { id: 'planos', label: 'Planos de estudo', kind: 'list', what: 'Planos com andamento; tocar abre a folha do plano; excluir remove as sessões.', api: { method: 'GET', path: '/api/routine/plans' }, tables: [leGrava('plans', 'excluir apaga o plano'), leGrava('events', 'excluir apaga as sessões em cascata, com exceções e conclusões'), ...le('event_exceptions', 'event_completions')], code: [tela(ROUTINE, 'function PlansSection(', 24), tela(ROUTINE, 'className="grow plan-open"', 3), rota('routine/routine.routes.ts', "app.get('/plans'", 2), servico('routine/routine.service.ts', 'async listPlans('), servico('routine/routine.service.ts', 'async deletePlan(')] },
    ],
  },
  {
    id: 'evento',
    title: 'Evento (criar / editar)',
    route: '/rotina → Novo evento',
    frame: 'sheet',
    summary: 'Formulário de evento, tarefa, estudo, treino ou lembrete, com recorrência e escopo de edição.',
    fields: [
      { id: 'perguntas', label: 'Perguntas da IA', kind: 'button', what: 'Em sessão de estudo (tipo Estudo ou de um plano), troca a folha pelas perguntas da IA sobre o tema; Voltar retorna ao evento.', code: [tela(EVENT, '{aiOn && canQuiz(occ) && (', 5), tela(EVENT, 'if (quiz && occ) return <StudyQuizSheet', 1)] },
      { id: 'titulo', label: 'Título', kind: 'input', what: 'Nome do compromisso.', code: [tela(EVENT, '<span>Título</span>', 4)] },
      { id: 'tipo', label: 'Tipo', kind: 'select', what: 'Evento, tarefa, estudo, treino, hábito ou lembrete.', code: [tela(EVENT, '<span>Tipo</span>', 9)] },
      { id: 'data', label: 'Data', kind: 'input', what: 'Dia do evento (ou da ocorrência, ao editar uma só).', code: [tela(EVENT, "'Data desta ocorrência' : 'Data'", 10)] },
      { id: 'inicio', label: 'Início e fim', kind: 'input', what: 'Horários; sem horário vira item do dia inteiro.', code: [tela(EVENT, '<span>Início</span>', 18)] },
      { id: 'repetir', label: 'Repetir', kind: 'select', what: 'Diário, semanal (com dias) ou mensal, com data final opcional.', code: [tela(EVENT, '<span>Repetir</span>', 26)] },
      { id: 'lembrete', label: 'Lembrete', kind: 'select', what: 'Minutos antes para gerar o aviso.', code: [tela(EVENT, '<span>Lembrete</span>', 12)] },
      { id: 'cor', label: 'Cor', kind: 'select', what: 'Cor do bloco na agenda.', code: [tela(EVENT, '<span>Cor</span>', 18)] },
      { id: 'notas', label: 'Notas', kind: 'textarea', what: 'Texto livre.', code: [tela(EVENT, '<span>Notas</span>', 4)] },
      { id: 'escopo', label: 'Aplicar alterações em', kind: 'select', what: 'Só esta ocorrência, esta e as próximas ou todas.', code: [tela(EVENT, 'Aplicar alterações em', 16)] },
      {
        id: 'salvar',
        label: 'Salvar',
        kind: 'button',
        what: 'Cria (POST) ou altera (PATCH) o evento e invalida o cache do app.',
        api: { method: 'POST', path: '/api/routine/events' },
        tables: [leGrava('events', 'cria ou altera; "esta e as próximas" divide a série em dois eventos'), leGrava('event_exceptions', 'editar só uma ocorrência ou dividir a série'), grava('event_completions', 'ao dividir a série, as conclusões seguintes passam para o evento novo')],
        code: [tela(EVENT, "if (!def) return api('/routine/events'", 10), rota('routine/routine.routes.ts', "app.post('/events'", 2), servico('routine/routine.service.ts', 'async createEvent(', 34), servico('routine/routine.service.ts', 'async updateEvent(')],
      },
      {
        id: 'excluir',
        label: 'Excluir',
        kind: 'button',
        what: 'Exclui o evento, só esta ocorrência ou esta e as próximas.',
        api: { method: 'DELETE', path: '/api/routine/events/:id' },
        tables: [leGrava('events', 'apaga o evento (exceções e conclusões saem em cascata); "esta e as próximas" encurta a série'), grava('event_exceptions', 'excluir só esta ocorrência'), grava('event_completions', 'apaga as conclusões das ocorrências removidas')],
        code: [tela(EVENT, '() => api(`/routine/events/${def!.id}?scope=', 3), rota('routine/routine.routes.ts', "app.delete('/events/:id'", 5), servico('routine/routine.service.ts', 'async deleteEvent(', 30)],
      },
    ],
  },
  {
    id: 'plano-estudos',
    title: 'Plano de estudos',
    route: '/rotina → Plano de estudos',
    frame: 'sheet',
    summary: 'Distribui os tópicos de um roadmap em sessões na agenda; mostra a prévia antes de criar.',
    fields: [
      { id: 'nome', label: 'Nome do plano', kind: 'input', what: 'Título das sessões geradas.', code: [tela(STUDY, '<span>Nome do plano</span>', 4)] },
      { id: 'inicio', label: 'Começa em / Duração', kind: 'input', what: 'Data inicial e duração em dias, semanas ou meses.', code: [tela(STUDY, '<span>Começa em</span>', 16)] },
      { id: 'dias', label: 'Dias de estudo', kind: 'select', what: 'Dias da semana com sessão.', code: [tela(STUDY, '<span>Dias de estudo</span>', 4)] },
      { id: 'horario', label: 'Das / Até', kind: 'input', what: 'Janela diária de estudo.', code: [tela(STUDY, '<span>Das</span>', 8)] },
      { id: 'revisao', label: 'Revisão a cada', kind: 'input', what: 'A cada N sessões entra uma revisão.', code: [tela(STUDY, '<span>Revisão a cada</span>', 8)] },
      { id: 'roadmap', label: 'Roadmap', kind: 'textarea', what: 'Um tópico por linha, em ordem.', code: [tela(STUDY, '<span>Roadmap (um tópico por linha, em ordem)</span>', 6)] },
      { id: 'previa', label: 'Prévia', kind: 'list', what: 'Calcula as sessões sem gravar nada.', api: { method: 'POST', path: '/api/routine/plans/study/preview' }, tables: AGENDA, code: [tela(STUDY, "'/routine/plans/study/preview'", 4), rota('routine/routine.routes.ts', "app.post('/plans/study/preview'", 2), servico('routine/routine.service.ts', 'async previewStudyPlan('), apoio(A('modules/routine/planner.ts'), 'export function', 30)] },
      { id: 'criar', label: 'Criar plano', kind: 'button', what: 'Grava o plano e todas as sessões.', api: { method: 'POST', path: '/api/routine/plans/study' }, tables: [grava('plans'), leGrava('events', 'confere conflitos e cria as sessões'), leGrava('event_exceptions', 'datas puladas'), ...le('event_completions')], code: [tela(STUDY, "const create = useAction(() => api('/routine/plans/study'", 4), rota('routine/routine.routes.ts', "app.post('/plans/study'", 2), servico('routine/routine.service.ts', 'async createStudyPlan(', 30)] },
    ],
  },
  {
    id: 'plano-detalhe',
    title: 'Plano (andamento e sessões)',
    route: '/rotina → tocar no plano',
    frame: 'sheet',
    summary: 'Andamento do plano, sessões atrasadas, próximas e feitas para marcar, e edição de nome e descrição.',
    fields: [
      { id: 'andamento', label: 'Andamento', kind: 'kpi', what: 'Sessões feitas, total e porcentagem.', api: { method: 'GET', path: '/api/routine/plans/:id' }, tables: [...le('plans'), ...AGENDA], code: [tela(PLAN, 'const q = useApi<PlanDetail>', 3), rota('routine/routine.routes.ts', "app.get('/plans/:id'", 4), servico('routine/routine.service.ts', 'async planSessions(', 5), apoio(W('lib/routine-calc.ts'), 'export function planProgressText', 4)] },
      { id: 'sessoes', label: 'Sessões', kind: 'list', what: 'Atrasadas, próximas (8 por vez) e feitas, separadas por data.', code: [tela(PLAN, 'function Sessions(', 16), apoio(W('lib/routine-calc.ts'), 'export function planSessionGroups', 10)] },
      { id: 'marcar', label: 'Marcar sessão como feita', kind: 'toggle', what: 'Mesma conclusão da agenda; atualiza o andamento do plano e do Início.', api: { method: 'POST', path: '/api/routine/events/:id/occurrences/:date/complete' }, tables: CONCLUIR, code: [tela(PLAN, 'const toggle = useAction', 3), rota('routine/routine.routes.ts', 'occurrences/:date/complete', 4), servico('routine/routine.service.ts', 'async setCompleted(')] },
      { id: 'perguntas', label: 'Perguntas (por sessão)', kind: 'button', what: 'Nas sessões de hoje ou atrasadas ainda abertas, abre as perguntas da IA daquela sessão; ao fechar, volta ao plano.', code: [tela(PLAN, 'const onQuiz = aiOn', 3), tela(PLAN, '{onQuiz && !s.completed && s.date <= today && (', 5)] },
      { id: 'editar', label: 'Editar nome e descrição', kind: 'input', what: 'Sessões com o nome antigo do plano passam a usar o novo.', api: { method: 'PATCH', path: '/api/routine/plans/:id' }, tables: [leGrava('plans'), grava('events', 'renomeia as sessões que tinham o nome antigo')], code: [tela(PLAN, 'function PlanEditForm(', 8), rota('routine/routine.routes.ts', "app.patch('/plans/:id'", 1), servico('routine/routine.service.ts', 'async updatePlan(', 14)] },
      { id: 'excluir', label: 'Excluir plano', kind: 'button', what: 'Pede confirmação e remove o plano com as sessões.', api: { method: 'DELETE', path: '/api/routine/plans/:id' }, tables: [leGrava('plans', 'apaga o plano'), grava('events', 'apaga as sessões em cascata, com exceções e conclusões')], code: [tela(PLAN, 'Excluir plano', 2), rota('routine/routine.routes.ts', "app.delete('/plans/:id'", 4), servico('routine/routine.service.ts', 'async deletePlan(')] },
    ],
  },  {
    id: 'quiz-estudo',
    title: 'Perguntas da IA (sessão de estudo)',
    route: 'Início → Hoje, evento de estudo ou plano → Perguntas da IA',
    frame: 'sheet',
    summary:
      'A IA conectada cria 5 perguntas fáceis, 5 médias e 5 difíceis sobre o tema da sessão, corrige as respostas e aponta o que revisar. Passa com 11 de 15 e 3 das 5 difíceis (parcial vale meia). A sessão pode ser concluída ou passada para amanhã. O quiz em andamento fica no aparelho (localStorage), não no banco.',
    fields: [
      { id: 'tema', label: 'Tema', kind: 'title', what: 'Título da sessão sem o "(1/3)", com a data e o nome do plano.', code: [tela(QUIZ, '<section className="quiz-head"', 8), apoio(QUIZ_LIB, 'export function sessionTopic(', 3)] },
      {
        id: 'gerar',
        label: 'Gerar perguntas',
        kind: 'button',
        what: 'Pede as perguntas à IA de pedidos complexos (ou à fixa em Ajustes); se ela falhar, tenta outra conectada. Só para sessões de estudo.',
        api: { method: 'POST', path: '/api/ai/study-quiz' },
        tables: [...IA, ...AGENDA, ...le('plans')],
        code: [tela(QUIZ, "const generate = useAction(() => api<QuizResponse>('/ai/study-quiz'", 4), rota('ai/ai.routes.ts', "gated.post('/study-quiz',", 1), servico('ai/ai.service.ts', 'async studyQuiz(', 14), servico('ai/ai.service.ts', 'private async oneShot<T>(', 40), apoio(QUIZ_LIB, 'export function quizPrompt(', 22), apoio(QUIZ_LIB, 'export function parseQuiz(', 20)],
      },
      { id: 'respostas', label: 'Respostas', kind: 'textarea', what: 'Uma caixa por pergunta, em blocos Fáceis, Médias e Difíceis; o que é digitado fica salvo no aparelho.', tables: [], code: [tela(QUIZ, 'aria-label={`Resposta da pergunta', 8), apoio(W('lib/study-quiz.ts'), 'export function saveQuiz(', 7)] },
      {
        id: 'corrigir',
        label: 'Corrigir respostas',
        kind: 'button',
        what: 'A IA dá certa, parcial ou errada por pergunta com uma frase; a nota e a aprovação são calculadas pela API. Pergunta em branco conta como errada sem chamar a IA.',
        api: { method: 'POST', path: '/api/ai/study-quiz/grade' },
        tables: [...IA, ...AGENDA, ...le('plans')],
        code: [tela(QUIZ, 'function submit()', 8), rota('ai/ai.routes.ts', "gated.post('/study-quiz/grade'", 1), servico('ai/ai.service.ts', 'async gradeStudyQuiz(', 24), apoio(QUIZ_LIB, 'export function parseGrading(', 16), apoio(QUIZ_LIB, 'export function scoreQuiz(', 22)],
      },
      { id: 'nota', label: 'Resultado', kind: 'kpi', what: 'Acertos no total e nas difíceis, resumo do que revisar e os números das perguntas a revisar; cada pergunta mostra o veredito, a sua resposta e o gabarito.', code: [tela(QUIZ, 'function QuizScoreCard(', 22)] },
      { id: 'refazer', label: 'Responder de novo as que errei', kind: 'button', what: 'Apaga só as respostas erradas e parciais e a correção, para revisar e corrigir de novo.', code: [tela(QUIZ, 'onClick={() => setDraft(retryReview(draft))}', 3), apoio(W('lib/study-quiz.ts'), 'export function retryReview(', 7)] },
      { id: 'novas', label: 'Novas perguntas', kind: 'button', what: 'Pede outras perguntas (confirma antes se já houver respostas).', code: [tela(QUIZ, 'function newQuestions()', 4)] },
      {
        id: 'concluir',
        label: 'Concluir sessão',
        kind: 'button',
        what: 'Marca a sessão como feita (mesma conclusão da agenda), com ou sem passar no quiz, e apaga o rascunho.',
        api: { method: 'POST', path: '/api/routine/events/:id/occurrences/:date/complete' },
        tables: CONCLUIR,
        code: [tela(QUIZ, 'const complete = useAction(', 8), rota('routine/routine.routes.ts', 'occurrences/:date/complete', 4), servico('routine/routine.service.ts', 'async setCompleted(')],
      },
      {
        id: 'amanha',
        label: 'Deixar para amanhã',
        kind: 'button',
        what: 'Passa só esta sessão para o dia seguinte (o resto do plano não muda) e leva junto as perguntas e respostas.',
        api: { method: 'POST', path: '/api/routine/events/:id/occurrences/:date/postpone' },
        tables: [leGrava('events', 'evento único muda de data; numa série vira um evento novo só para amanhã'), grava('event_exceptions', 'numa série, tira a sessão do dia original'), ...le('event_completions')],
        code: [tela(QUIZ, 'const postpone = useAction(', 8), rota('routine/routine.routes.ts', 'occurrences/:date/postpone', 4), servico('routine/routine.service.ts', 'async postponeOccurrence(', 20), apoio(W('lib/study-quiz.ts'), 'export function moveQuiz(', 7)],
      },
    ],
  },
  {
    id: 'habitos',
    title: 'Hábitos',
    route: '/habitos',
    frame: 'page',
    summary: 'Hábitos com check-in diário, metas em minutos, sequência e gráficos semanais e por horário.',
    fields: [
      { id: 'adicionar', label: 'Adicionar hábito', kind: 'button', what: 'Abre os modelos prontos ou um hábito em branco.', api: { method: 'GET', path: '/api/habits/templates' }, tables: [], code: [tela(HABITS, '/> Adicionar hábito', 2), tela(HABITS, 'function AddHabitSheet(', 24), rota('habits/habits.routes.ts', "app.get('/templates'", 2)] },
      { id: 'kpis', label: 'KPIs', kind: 'kpi', what: 'Feitos hoje, sequência, ritmo da semana (esperado até hoje pelos dias programados de cada hábito).', api: { method: 'GET', path: '/api/habits' }, tables: le('habits', 'habit_checkins', 'events'), code: [tela(HABITS, 'function KpiBand(', 30), apoio(W('lib/home-calc.ts'), 'export function habitsPace(', 7), rota('habits/habits.routes.ts', "app.get('/'", 2), servico('habits/habits.service.ts', 'async list(')] },
      { id: 'cartao', label: 'Cartão do hábito', kind: 'card', what: 'Toque marca o dia; o botão de nota abre o registro.', api: { method: 'PUT', path: '/api/habits/:id/checkins/:date' }, tables: CHECKIN, code: [tela(HABITS, 'function HabitCard(', 40), servico('habits/habits.service.ts', 'async checkin(')] },
      { id: 'registro', label: 'Registrar minutos / nota', kind: 'input', what: 'Dia, minutos e nota do check-in; Desmarcar apaga o check-in do dia.', api: { method: 'PUT', path: '/api/habits/:id/checkins/:date' }, tables: CHECKIN, code: [tela(HABITS, 'function CheckinSheet(', 30), tela(HABITS, '<span>Minutos', 4), tela(HABITS, 'const undo = useAction', 1), servico('habits/habits.service.ts', 'async uncheck(', 14)] },
      { id: 'semanal', label: 'Semana a semana', kind: 'chart', what: 'Cumprimento por semana nas últimas semanas.', api: { method: 'GET', path: '/api/habits/weekly' }, tables: HABITOS, code: [tela(HABITS, 'id="hb-weekly-title"', 20), rota('habits/habits.routes.ts', "app.get('/weekly'", 2), servico('habits/habits.service.ts', 'async weekly(')] },
      { id: 'horarios', label: 'Horários dos check-ins', kind: 'chart', what: 'Em que horas do dia os check-ins acontecem.', api: { method: 'GET', path: '/api/habits/checkin-times' }, tables: HABITOS, code: [tela(HABITS, 'function HoursBlock(', 22), rota('habits/habits.routes.ts', "app.get('/checkin-times'", 2), servico('habits/habits.service.ts', 'async checkinTimes(')] },
      { id: 'detalhe', label: 'Detalhe do hábito', kind: 'card', what: 'Mapa de calor do ano e histórico.', api: { method: 'GET', path: '/api/habits/:id/history' }, tables: HABITOS, code: [tela(HABITS, 'function HabitDetailSheet(', 30), rota('habits/habits.routes.ts', "app.get('/:id/history'", 4), servico('habits/habits.service.ts', 'async history(')] },
      { id: 'arquivados', label: 'Arquivados', kind: 'list', what: 'Hábitos arquivados; restaurar (tira o arquivado) ou excluir.', api: { method: 'PATCH', path: '/api/habits/:id' }, tables: [leGrava('habits', 'restaurar muda archived para falso')], code: [tela(HABITS, 'function ArchivedSection(', 30), tela(HABITS, 'const restore = useAction', 1), rota('habits/habits.routes.ts', "app.patch('/:id'", 1), servico('habits/habits.service.ts', 'async update(', 30)] },
    ],
  },
  {
    id: 'habito-form',
    title: 'Hábito (criar / editar)',
    route: '/habitos → Adicionar hábito',
    frame: 'sheet',
    summary: 'Formulário do hábito: nome, ícone, cor, frequência, meta e lembrete.',
    fields: [
      { id: 'nome', label: 'Nome', kind: 'input', what: 'Nome do hábito.', code: [tela(HABITS, '<span>Nome</span>', 4)] },
      { id: 'icone', label: 'Ícone', kind: 'select', what: 'Ícone do cartão.', code: [tela(HABITS, 'id="hb-icon-label"', 10)] },
      { id: 'cor', label: 'Cor', kind: 'select', what: 'Cor do anel e do cartão.', code: [tela(HABITS, 'id="hb-color-label"', 8)] },
      { id: 'frequencia', label: 'Frequência', kind: 'select', what: 'Diária, dias fixos ou X vezes por semana.', code: [tela(HABITS, '<span>Frequência</span>', 20)] },
      { id: 'meta', label: 'Meta diária (min)', kind: 'input', what: 'Minutos esperados por dia (opcional).', code: [tela(HABITS, '<span>Meta diária (min)</span>', 4)] },
      { id: 'lembrete', label: 'Lembrar às', kind: 'input', what: 'Horário do aviso; pode virar bloco na agenda.', code: [tela(HABITS, '<span>Lembrar às</span>', 30)] },
      { id: 'salvar', label: 'Salvar', kind: 'button', what: 'Cria (POST) ou altera (PATCH) o hábito.', api: { method: 'POST', path: '/api/habits' }, tables: [leGrava('habits'), grava('events', 'só ao criar com lembrete na agenda: cria o bloco ligado ao hábito')], code: [tela(HABITS, 'function HabitForm(', 50), rota('habits/habits.routes.ts', "app.post('/'", 2), servico('habits/habits.service.ts', 'async create(', 40), servico('habits/habits.service.ts', 'async update(')] },
      { id: 'arquivar', label: 'Arquivar', kind: 'button', what: 'Tira o hábito da lista sem apagar o histórico.', api: { method: 'PATCH', path: '/api/habits/:id' }, tables: [leGrava('habits', 'archived = verdadeiro')], code: [tela(HABITS, 'const archive = useAction', 3), rota('habits/habits.routes.ts', "app.patch('/:id'", 1), servico('habits/habits.service.ts', 'async update(', 30)] },
      {
        id: 'excluir',
        label: 'Excluir hábito',
        kind: 'button',
        what: 'Pede confirmação e apaga o hábito com todo o histórico.',
        api: { method: 'DELETE', path: '/api/habits/:id' },
        tables: [leGrava('habits', 'apaga o hábito'), grava('habit_checkins', 'check-ins apagados em cascata'), grava('events', 'blocos da agenda ligados ao hábito saem em cascata')],
        code: [tela(HABITS, 'function DeleteHabitSheet(', 12), rota('habits/habits.routes.ts', "app.delete('/:id'", 4), servico('habits/habits.service.ts', 'async delete(', 4)],
      },
    ],
  },
  {
    id: 'financas',
    title: 'Finanças',
    route: '/financas',
    frame: 'page',
    summary: 'Resumo do mês, fluxo de caixa, gastos, orçamento, metas, lançamentos e simulador.',
    fields: [
      { id: 'meta', label: 'Nova meta', kind: 'button', what: 'Abre a folha de meta: criar, editar ou excluir (valor alvo, prazo, aporte inicial).', api: { method: 'POST', path: '/api/finance/goals' }, tables: [leGrava('goals', 'cria, edita, arquiva ou exclui a meta'), grava('goal_contributions', 'aporte inicial ao criar; excluir a meta apaga os aportes em cascata')], code: [tela(FINANCE, '/> Nova meta', 2), tela(FINANCE, 'function GoalSheet(', 30), rota('finance/finance.routes.ts', "app.post('/goals'", 1), servico('finance/finance.service.ts', 'async createGoal(', 30), servico('finance/finance.service.ts', 'async deleteGoal(', 12)] },
      { id: 'lancamento', label: 'Lançamento', kind: 'button', what: 'Abre a folha de lançamento (despesa por padrão).', code: [tela(FINANCE, '/> Lançamento', 2)] },
      { id: 'kpis', label: 'Resumo do mês', kind: 'kpi', what: 'Saldo, entradas, saídas e reserva.', api: { method: 'GET', path: '/api/finance/summary' }, tables: [...le('accounts'), ...MES, ...METAS], code: [tela(FINANCE, 'function FinTile(', 15), rota('finance/finance.routes.ts', "app.get('/summary'", 2), servico('finance/finance.service.ts', 'async summary(', 30)] },
      { id: 'fluxo', label: 'Fluxo de caixa', kind: 'chart', what: 'Barras de entrada e saída dos últimos 6 meses.', api: { method: 'GET', path: '/api/finance/reports/cashflow' }, tables: MES, code: [tela(FINANCE, 'function CashflowBars(', 30), servico('finance/finance.service.ts', 'async cashflow(')] },
      { id: 'gastos', label: 'Gastos do mês', kind: 'chart', what: 'Categorias com mais gastos.', tables: MES, code: [tela(FINANCE, 'function SpendCard(', 25), servico('finance/finance.service.ts', 'async monthReport(', 30)] },
      { id: 'orcamento', label: 'Orçamento', kind: 'card', what: 'Limite por categoria e quanto já foi usado.', api: { method: 'PUT', path: '/api/finance/budgets' }, tables: [leGrava('budgets', 'define, troca ou remove o limite do mês por categoria'), ...le('transactions')], code: [tela(FINANCE, 'function BudgetCard(', 38), tela(FINANCE, 'function BudgetSheet(', 30), rota('finance/finance.routes.ts', "app.put('/budgets'", 2), servico('finance/finance.service.ts', 'async upsertBudget(')] },
      { id: 'metas', label: 'Metas e objetivos', kind: 'list', what: 'Progresso das metas; aportar ou retirar. Os avisos de meta abrem /financas#metas, que rola a tela até esta seção.', api: { method: 'GET', path: '/api/finance/goals' }, tables: METAS, code: [tela(FINANCE, 'function GoalCard(', 40), tela(FINANCE, 'const goalsReady =', 5), rota('finance/finance.routes.ts', "app.get('/goals'", 2), servico('finance/finance.service.ts', 'async listGoals(')] },
      { id: 'lancamentos', label: 'Lançamentos', kind: 'list', what: 'Últimos 40 lançamentos, com filtro por tipo.', api: { method: 'GET', path: '/api/finance/transactions' }, tables: le('transactions'), code: [tela(FINANCE, '<h2>Lançamentos</h2>', 30), rota('finance/finance.routes.ts', "app.get('/transactions'", 2), servico('finance/finance.service.ts', 'async listTransactions(')] },
      { id: 'simulador', label: 'Simulador', kind: 'card', what: 'Quanto guardar por mês para chegar a um valor. Os valores em R$ aceitam 1.500 ou 1.500,00 e mostram embaixo como foram lidos.', api: { method: 'POST', path: '/api/finance/simulate' }, tables: [], code: [tela(FINANCE, 'function Simulator(', 40), rota('finance/finance.routes.ts', "app.post('/simulate'", 2), apoio(A('modules/finance/finance-calc.ts'), 'export function', 30)] },
    ],
  },
  {
    id: 'lancamento',
    title: 'Lançamento (criar / editar)',
    route: '/financas → Lançamento',
    frame: 'sheet',
    summary: 'Receita ou despesa com valor, categoria, data, descrição e conta.',
    fields: [
      { id: 'valor', label: 'Valor', kind: 'input', what: 'Valor em reais no formato brasileiro (1500, 1.500 ou 1.500,00 = R$ 1.500,00; ponto é milhar, vírgula é decimal); embaixo do campo aparece como vai gravar, ou o aviso quando o valor não é reconhecido. Vira centavos na API. O mesmo campo serve para saldo da conta, meta, aporte, orçamento e simulador.', code: [tela(FINANCE, 'function MoneyField(', 12), tela(FINANCE, 'function MoneyEcho(', 10), apoio(W('lib/format.ts'), 'export function parseMoney(', 44)] },
      { id: 'categoria', label: 'Categoria', kind: 'select', what: 'Categorias de receita ou despesa.', api: { method: 'GET', path: '/api/finance/categories' }, tables: [], code: [tela(FINANCE, '<span>Categoria</span>', 8), rota('finance/finance.routes.ts', "app.get('/categories'", 2)] },
      { id: 'data', label: 'Data', kind: 'input', what: 'Dia do lançamento.', code: [tela(FINANCE, '<span>Data</span>', 4)] },
      { id: 'descricao', label: 'Descrição', kind: 'input', what: 'Texto livre.', code: [tela(FINANCE, '<span>Descrição</span>', 4)] },
      { id: 'conta', label: 'Conta', kind: 'select', what: 'Conta de origem (opcional).', api: { method: 'POST', path: '/api/finance/accounts' }, tables: [leGrava('accounts', 'a folha de conta cria, edita e exclui contas'), grava('transactions', 'excluir a conta deixa os lançamentos dela sem conta (account_id vazio)')], code: [tela(FINANCE, '<span>Conta</span>', 10), tela(FINANCE, 'function AccountSheet(', 30), rota('finance/finance.routes.ts', "app.post('/accounts'", 1), servico('finance/finance.service.ts', 'async createAccount(', 20), servico('finance/finance.service.ts', 'async deleteAccount(', 8)] },
      { id: 'salvar', label: 'Salvar', kind: 'button', what: 'Cria (POST) ou altera (PATCH) o lançamento.', api: { method: 'POST', path: '/api/finance/transactions' }, tables: [leGrava('transactions'), ...le('accounts')], code: [tela(FINANCE, 'function TxSheet(', 30), rota('finance/finance.routes.ts', "app.post('/transactions'", 2), servico('finance/finance.service.ts', 'async createTransaction(')] },
      { id: 'aporte', label: 'Aporte em meta', kind: 'input', what: 'Valor, data e observação do aporte/retirada.', api: { method: 'POST', path: '/api/finance/goals/:id/contributions' }, tables: [leGrava('goal_contributions', 'grava o aporte ou retirada; a lixeira remove'), ...le('goals')], code: [tela(FINANCE, 'function ContribSheet(', 30), rota('finance/finance.routes.ts', "app.post('/goals/:id/contributions'", 3), servico('finance/finance.service.ts', 'async addContribution(')] },
      { id: 'excluir', label: 'Excluir lançamento', kind: 'button', what: 'Apaga o lançamento; saldo, relatórios e orçamento recalculam.', api: { method: 'DELETE', path: '/api/finance/transactions/:id' }, tables: [leGrava('transactions', 'apaga o lançamento')], code: [tela(FINANCE, 'const del = useAction(() => api(`/finance/transactions/${tx!.id}`', 1), rota('finance/finance.routes.ts', "app.delete('/transactions/:id'", 4), servico('finance/finance.service.ts', 'async deleteTransaction(', 6)] },
    ],
  },
  {
    id: 'cofre',
    title: 'Cofre de senhas',
    route: '/cofre',
    frame: 'page',
    summary: 'Configuração com palavra mestre + 2FA, desbloqueio, lista com validade de 90 dias e cópia de senha. Segredos nunca vão para log nem para a IA.',
    fields: [
      { id: 'setup', label: 'Configurar cofre', kind: 'card', what: 'Palavra mestre, QR do autenticador e códigos de recuperação.', api: { method: 'POST', path: '/api/vault/setup' }, tables: [leGrava('vault_config', 'palavra mestre e 2FA, cifrados'), grava('vault_recovery_codes', 'só o hash'), grava('vault_sessions', 'abre a sessão ao confirmar')], code: [tela(VAULT, 'function VaultSetup(', 50), rota('vault/vault.routes.ts', "app.post('/setup'", 3), servico('vault/vault.service.ts', 'async setup('), servico('vault/vault.service.ts', 'async confirmSetup(')] },
      { id: 'codigo', label: 'Código de 6 dígitos', kind: 'input', what: 'Confirma o app autenticador na configuração.', code: [tela(VAULT, '<span>Código de 6 dígitos do app</span>', 6)] },
      { id: 'desbloquear', label: 'Desbloquear', kind: 'input', what: 'Palavra mestre + código (ou código de recuperação).', api: { method: 'POST', path: '/api/vault/unlock' }, tables: [leGrava('vault_config', 'conta tentativas erradas e bloqueio'), leGrava('vault_recovery_codes', 'marca o código de recuperação usado'), grava('vault_sessions', 'abre a sessão')], code: [tela(VAULT, 'function VaultUnlock(', 50), rota('vault/vault.routes.ts', "app.post('/unlock'", 2), servico('vault/vault.service.ts', 'async unlock(')] },
      { id: 'trancar', label: 'Trancar', kind: 'button', what: 'Encerra a sessão do cofre na hora.', api: { method: 'POST', path: '/api/vault/lock' }, tables: [grava('vault_sessions', 'apaga as sessões do usuário')], code: [tela(VAULT, '/> Trancar', 2), rota('vault/vault.routes.ts', "app.post('/lock'", 4)] },
      { id: 'lista', label: 'Lista de senhas', kind: 'list', what: 'Entradas com selo de validade e força.', api: { method: 'GET', path: '/api/vault/entries' }, tables: le('vault_sessions', 'vault_entries', 'vault_config'), code: [tela(VAULT, 'function VaultOpen(', 40), rota('vault/vault.routes.ts', "app.get('/entries'", 4), servico('vault/vault.service.ts', 'async listEntries(')] },
      { id: 'copiar', label: 'Copiar senha', kind: 'button', what: 'Revela a senha só para copiar; não fica na tela.', api: { method: 'POST', path: '/api/vault/entries/:id/reveal' }, tables: le('vault_sessions', 'vault_entries'), code: [tela(VAULT, 'aria-label={`Copiar senha de', 4), rota('vault/vault.routes.ts', "app.post('/entries/:id/reveal'", 2), servico('vault/vault.service.ts', 'async revealPassword(')] },
      { id: 'nova', label: 'Nova senha', kind: 'button', what: 'Abre a folha de entrada.', code: [tela(VAULT, '/> Nova senha', 2)] },
      {
        id: 'status',
        label: 'Estado do cofre',
        kind: 'kpi',
        what: 'Se o cofre está configurado, bloqueado ou aberto, quantas senhas vencem e quantos códigos de recuperação restam.',
        api: { method: 'GET', path: '/api/vault/status' },
        tables: [...le('vault_config', 'vault_entries', 'vault_recovery_codes'), leNota('vault_sessions', 'confere se a sessão do cofre está aberta')],
        code: [apoio(W('components/vault/vault-state.ts'), "api<VaultStatus>('/vault/status'", 3), rota('vault/vault.routes.ts', "app.get('/status'", 1), servico('vault/vault.service.ts', 'async status(', 14)],
      },
      {
        id: 'codigos',
        label: 'Gerar novos códigos de recuperação',
        kind: 'button',
        what: 'Confirma com a palavra mestre e o 2FA (ou um código) e troca todos os códigos de recuperação; os novos aparecem uma vez.',
        api: { method: 'POST', path: '/api/vault/recovery-codes' },
        tables: [leNota('vault_sessions', 'cofre precisa estar aberto'), leGrava('vault_config', 'confere a palavra mestre e conta tentativas erradas'), grava('vault_recovery_codes', 'apaga os antigos e grava os novos (só o hash)'), grava('notifications', 'aviso de segurança')],
        code: [tela(W('components/vault/RegenerateCodesSheet.tsx'), "'/vault/recovery-codes'", 3), rota('vault/vault.routes.ts', "app.post('/recovery-codes'", 5), servico('vault/vault.service.ts', 'async regenerateRecoveryCodes(', 30)],
      },
      {
        id: 'reset',
        label: 'Apagar o cofre e recomeçar',
        kind: 'button',
        what: 'Com a senha de login e a frase de confirmação, apaga todas as senhas, os códigos e a configuração do cofre.',
        api: { method: 'POST', path: '/api/vault/reset' },
        tables: [leNota('auth.users', 'confere a senha de login no Supabase Auth'), leGrava('vault_config', 'conta tentativas erradas; depois apaga'), grava('vault_entries', 'apaga todas as senhas'), grava('vault_recovery_codes', 'apaga os códigos'), grava('vault_sessions', 'encerra as sessões do cofre'), grava('notifications', 'apaga os avisos de senha vencendo e grava um aviso de segurança')],
        code: [tela(W('components/vault/ResetVaultSheet.tsx'), "'/vault/reset'", 3), rota('vault/vault.routes.ts', "app.post('/reset'", 6), servico('vault/vault.service.ts', 'async reset(', 45)],
      },
    ],
  },
  {
    id: 'senha-form',
    title: 'Senha (criar / editar)',
    route: '/cofre → Nova senha',
    frame: 'sheet',
    summary: 'Entrada do cofre: nome, usuário, categoria, site, senha (ou gerada) e notas.',
    fields: [
      { id: 'nome', label: 'Nome', kind: 'input', what: 'Nome da entrada.', code: [tela(VAULT, '<span>Nome</span>', 4)] },
      { id: 'usuario', label: 'Usuário / e-mail', kind: 'input', what: 'Login do serviço.', code: [tela(VAULT, '<span>Usuário / e-mail</span>', 4)] },
      { id: 'categoria', label: 'Categoria', kind: 'select', what: 'Agrupamento da lista.', code: [tela(VAULT, '<span>Categoria</span>', 5)] },
      { id: 'site', label: 'Site', kind: 'input', what: 'Endereço do serviço.', code: [tela(VAULT, '<span>Site</span>', 4)] },
      { id: 'senha', label: 'Senha', kind: 'input', what: 'Vazio = gerar automaticamente; ao editar, vazio mantém a atual.', api: { method: 'POST', path: '/api/vault/strength' }, tables: [], code: [tela(VAULT, "'Nova senha (deixe vazio para manter)'", 12), tela(VAULT, 'function StrengthMeter(', 30), rota('vault/vault.routes.ts', "app.post('/strength'", 2)] },
      { id: 'gerador', label: 'Gerador', kind: 'card', what: 'Tamanho e tipos de caractere da senha gerada.', api: { method: 'POST', path: '/api/vault/generate' }, tables: [], code: [tela(VAULT, 'function Generator(', 40), rota('vault/vault.routes.ts', "app.post('/generate'", 2), apoio(A('lib/password-generator.ts'), 'export function', 25)] },
      { id: 'notas', label: 'Notas', kind: 'textarea', what: 'Texto livre (cifrado).', code: [tela(VAULT, '<span>Notas</span>', 4)] },
      { id: 'salvar', label: 'Salvar', kind: 'button', what: 'Cifra e grava a entrada.', api: { method: 'POST', path: '/api/vault/entries' }, tables: [leGrava('vault_entries', 'dados cifrados'), ...le('vault_sessions')], code: [tela(VAULT, 'export function EntrySheet(', 40), rota('vault/vault.routes.ts', "app.post('/entries'", 2), servico('vault/vault.service.ts', 'async createEntry(', 26)] },
      { id: 'historico', label: 'Histórico de senhas', kind: 'list', what: 'Senhas anteriores da entrada, com a data de troca.', api: { method: 'GET', path: '/api/vault/entries/:id/history' }, tables: [...le('vault_sessions'), leNota('vault_entries', 'o histórico fica cifrado dentro de data_enc')], code: [tela(VAULT, '`/vault/entries/${entry.id}/history`', 1), rota('vault/vault.routes.ts', "app.get('/entries/:id/history'", 1), servico('vault/vault.service.ts', 'async passwordHistory(', 14)] },
      { id: 'excluir', label: 'Excluir senha', kind: 'button', what: 'Apaga a entrada do cofre.', api: { method: 'DELETE', path: '/api/vault/entries/:id' }, tables: [...le('vault_sessions'), leGrava('vault_entries', 'apaga a entrada')], code: [tela(VAULT, 'const del = useAction(() => api(`/vault/entries/${entry!.id}`', 1), rota('vault/vault.routes.ts', "app.delete('/entries/:id'", 4), servico('vault/vault.service.ts', 'async deleteEntry(', 8)] },
    ],
  },
  {
    id: 'avisos',
    title: 'Avisos',
    route: '/notificacoes',
    frame: 'page',
    summary: 'Avisos gerados de compromissos, hábitos, metas e validade de senhas.',
    fields: [
      { id: 'verificar', label: 'Verificar agora', kind: 'button', what: 'Gera os avisos pendentes na hora.', api: { method: 'POST', path: '/api/notifications/refresh' }, tables: [leGrava('notifications', 'cria só os avisos novos (dedupe_key)'), ...AGENDA, ...HABITOS, ...MES, ...METAS, ...le('vault_config', 'vault_entries')], code: [tela(NOTIF, '/> Verificar agora', 2), rota('notifications/notifications.routes.ts', "app.post('/refresh'", 4), servico('notifications/notifications.service.ts', 'async generate(', 22)] },
      { id: 'lertodos', label: 'Marcar tudo como lido', kind: 'button', what: 'Zera o contador de não lidos.', api: { method: 'POST', path: '/api/notifications/read-all' }, tables: [grava('notifications', 'preenche read_at')], code: [tela(NOTIF, '/> Marcar tudo como lido', 2), rota('notifications/notifications.routes.ts', "app.post('/read-all'", 2), servico('notifications/notifications.service.ts', 'async markAllRead(')] },
      { id: 'lista', label: 'Lista de avisos', kind: 'list', what: 'Últimos 100 avisos, atualizados a cada 30 s.', api: { method: 'GET', path: '/api/notifications' }, tables: le('notifications'), code: [tela(NOTIF, "'/notifications?limit=100'", 10), rota('notifications/notifications.routes.ts', "app.get('/'", 4), servico('notifications/notifications.service.ts', 'async list(')] },
      { id: 'excluir', label: 'Excluir aviso', kind: 'button', what: 'Remove um aviso.', api: { method: 'DELETE', path: '/api/notifications/:id' }, tables: [grava('notifications', 'apaga o aviso')], code: [tela(NOTIF, '`/notifications/${id}`', 2), rota('notifications/notifications.routes.ts', "app.delete('/:id'", 4), servico('notifications/notifications.service.ts', 'async delete(')] },
      { id: 'abrir', label: 'Tocar no aviso', kind: 'button', what: 'Marca como lido e abre a tela do link, sem a query. Avisos de meta (prazo perto ou atrasada) abrem Finanças na seção de metas; os antigos, gravados com /financas/metas/:id, também.', api: { method: 'POST', path: '/api/notifications/:id/read' }, tables: [leGrava('notifications', 'lê o link e preenche read_at')], code: [tela(NOTIF, 'nav(notificationTarget(n.link))', 1), apoio(W('lib/notification-link.ts'), 'export function notificationTarget(', 5), apoio(W('App.tsx'), 'path="/financas/metas/*"', 1), servico('notifications/notifications.service.ts', 'export const GOALS_LINK', 1)] },
      { id: 'lido', label: 'Marcar como lido / não lido', kind: 'toggle', what: 'Liga e desliga o lido de um aviso; o contador do menu acompanha.', api: { method: 'POST', path: '/api/notifications/:id/read' }, tables: [grava('notifications', 'preenche ou limpa read_at')], code: [tela(NOTIF, 'const markRead = useAction', 1), rota('notifications/notifications.routes.ts', "app.post('/:id/read'", 2), servico('notifications/notifications.service.ts', 'async markRead(', 12)] },
    ],
  },
  {
    id: 'caderno',
    title: 'Caderno Preto',
    route: '/caderno',
    frame: 'page',
    summary: 'Caderno pessoal para o que você quer conversar, anotar ou idealizar: lista de páginas, papel preto para escrever, salvamento automático e modo foco em tela cheia.',
    fields: [
      { id: 'resumo', label: 'Subtítulo (contagem)', kind: 'text', what: 'Quantas páginas há fora do arquivo, quantas são para conversar e quantas são ideias.', api: { method: 'GET', path: '/api/notebook/counts' }, tables: le('notebook_notes'), code: [tela(NOTEBOOK, 'const sub = !c', 6), rota('notebook/notebook.routes.ts', "app.get('/counts'", 1), servico('notebook/notebook.service.ts', 'async counts(', 18)] },
      { id: 'nova', label: 'Nova página', kind: 'button', what: 'Cria uma página em branco (do tipo do filtro escolhido) e abre com o cursor no título.', api: { method: 'POST', path: '/api/notebook/notes' }, tables: [grava('notebook_notes', 'cria a página')], code: [tela(NOTEBOOK, 'const createNote = async', 14), rota('notebook/notebook.routes.ts', "app.post('/notes'", 1), servico('notebook/notebook.service.ts', 'async create(', 12)] },
      { id: 'busca', label: 'Buscar no caderno', kind: 'input', what: 'Procura a palavra no título e no texto (espera uma pausa curta na digitação).', api: { method: 'GET', path: '/api/notebook/notes?q=' }, tables: le('notebook_notes'), code: [tela(NOTEBOOK, 'placeholder="Buscar no caderno"', 1), tela(NOTEBOOK, 'const qsText = qs.toString()', 2), servico('notebook/notebook.service.ts', 'async list(', 18)] },
      { id: 'filtro', label: 'Todas / Conversar / Anotações / Ideias', kind: 'select', what: 'Mostra só um tipo de página.', api: { method: 'GET', path: '/api/notebook/notes?kind=' }, tables: le('notebook_notes'), code: [tela(NOTEBOOK, 'label="Tipo de página"', 1), servico('notebook/notebook.service.ts', 'async list(', 18)] },
      { id: 'lista', label: 'Lista de páginas', kind: 'list', what: 'Fixadas primeiro, depois as editadas por último; título (ou a primeira linha), trecho e quando foi editada. Tocar abre a página.', api: { method: 'GET', path: '/api/notebook/notes' }, tables: le('notebook_notes'), code: [tela(NOTEBOOK, '<ul className="nb-list">', 28), rota('notebook/notebook.routes.ts', "app.get('/notes'", 1), servico('notebook/notebook.service.ts', 'async list(', 18), apoio(NB_LIB, 'export function noteTitle(', 8)] },
      { id: 'arquivo', label: 'Arquivo', kind: 'button', what: 'Alterna entre as páginas e as arquivadas.', api: { method: 'GET', path: '/api/notebook/notes?archived=true' }, tables: le('notebook_notes'), code: [tela(NOTEBOOK, 'className="btn ghost sm nb-arch-toggle"', 12)] },
      { id: 'abrir', label: 'Página aberta', kind: 'card', what: 'Lê a página escolhida (o id fica no endereço, ?p=).', api: { method: 'GET', path: '/api/notebook/notes/:id' }, tables: le('notebook_notes'), code: [tela(NOTEBOOK, 'const open = useApi<NotebookNote>', 1), rota('notebook/notebook.routes.ts', "app.get('/notes/:id'", 1), servico('notebook/notebook.service.ts', 'async get(', 8)] },
      { id: 'tipo', label: 'Conversar / Anotação / Ideia', kind: 'select', what: 'Muda o tipo da página; salva na hora.', api: { method: 'PATCH', path: '/api/notebook/notes/:id' }, tables: [leGrava('notebook_notes', 'kind')], code: [tela(NOTEBOOK, 'role="group" aria-label="Tipo da página"', 10), servico('notebook/notebook.service.ts', 'async update(', 28)] },
      { id: 'titulo', label: 'Título', kind: 'input', what: 'Até 200 caracteres; Enter leva ao texto.', api: { method: 'PATCH', path: '/api/notebook/notes/:id' }, tables: [leGrava('notebook_notes', 'title')], code: [tela(NOTEBOOK, 'className="nb-title"', 14), servico('notebook/notebook.service.ts', 'async update(', 28)] },
      { id: 'texto', label: 'Texto', kind: 'textarea', what: 'Área de escrita que cresce com o conteúdo. Salva sozinha 0,7 s depois de parar de digitar e ao sair da página; se falhar, tenta de novo em 4 s.', api: { method: 'PATCH', path: '/api/notebook/notes/:id' }, tables: [leGrava('notebook_notes', 'body e updated_at')], code: [tela(NOTEBOOK, 'className="nb-body"', 10), tela(NOTEBOOK, 'const flush = useCallback', 24), rota('notebook/notebook.routes.ts', "app.patch('/notes/:id'", 1), servico('notebook/notebook.service.ts', 'async update(', 28)] },
      { id: 'fixar', label: 'Fixar no topo', kind: 'toggle', what: 'Fixa ou desafixa a página no topo da lista.', api: { method: 'PATCH', path: '/api/notebook/notes/:id' }, tables: [leGrava('notebook_notes', 'pinned')], code: [tela(NOTEBOOK, 'onClick={() => change({ pinned: !draft.pinned }, true)}', 3)] },
      { id: 'arquivar', label: 'Arquivar / Tirar do arquivo', kind: 'button', what: 'Tira a página da lista sem apagar; no Arquivo, devolve ao caderno.', api: { method: 'PATCH', path: '/api/notebook/notes/:id' }, tables: [leGrava('notebook_notes', 'archived')], code: [tela(NOTEBOOK, 'const archive = async', 4)] },
      { id: 'foco', label: 'Modo foco', kind: 'button', what: 'Abre a página em tela cheia, sem menu nem distrações, com o texto maior; Esc volta.', code: [tela(NOTEBOOK, 'const toggleFocus = ', 4), tela(NOTEBOOK, "{focus ? createPortal(<div className=\"nb-focus-scrim\">", 1)] },
      { id: 'excluir', label: 'Excluir página', kind: 'button', what: 'Pede confirmação numa folha (foco em Cancelar) e apaga a página de vez.', api: { method: 'DELETE', path: '/api/notebook/notes/:id' }, tables: [grava('notebook_notes', 'apaga a página')], code: [tela(NOTEBOOK, 'const remove = async', 16), rota('notebook/notebook.routes.ts', "app.delete('/notes/:id'", 4), servico('notebook/notebook.service.ts', 'async delete(', 7)] },
    ],
  },
  {
    id: 'ajustes',
    title: 'Ajustes',
    route: '/config',
    frame: 'page',
    summary: 'Perfil, aparência, conta, assistente de IA e prazo do cofre.',
    fields: [
      { id: 'perfil', label: 'Nome, e-mail e fuso', kind: 'input', what: 'O fuso define o que é "hoje" na agenda e nos avisos.', api: { method: 'PATCH', path: '/api/auth/me' }, tables: [leGrava('perfis', 'nome e fuso_horario')], code: [tela(SETTINGS, 'function ProfileSection(', 40), rota('auth/auth.routes.ts', "app.patch('/me'", 3), servico('auth/auth.service.ts', 'async updateProfile(')] },
      { id: 'aparencia', label: 'Tema e paleta', kind: 'select', what: 'Fica salvo no aparelho (localStorage).', tables: [], code: [tela(SETTINGS, 'function AppearanceSection(', 46), apoio(W('lib/theme.ts'), 'export function setPalette', 10)] },
      { id: 'menu', label: 'Menu lateral ou superior', kind: 'select', what: 'No computador mostra só o dock ou só as abas no topo. Fica salvo no aparelho (localStorage).', tables: [], code: [tela(SETTINGS, '<span>Menu</span>', 3), apoio(W('lib/nav-layout.ts'), 'export function setNavLayout', 9)] },
      { id: 'conta', label: 'Trocar senha', kind: 'button', what: 'Direto no Supabase Auth, sem passar pela API: confere a senha atual entrando de novo com ela, grava a nova (updateUser) e desconecta os outros aparelhos (signOut "others"); este continua logado. Erros viram mensagem na tela (senha atual errada, nova igual ou fraca, sessão expirada).', tables: [leGrava('auth.users', 'confere a senha atual e grava a nova; encerra as sessões dos outros aparelhos')], code: [tela(SETTINGS, 'function AccountSection(', 48), apoio(W('services/authService.ts'), 'async function trocarSenhaPlanLife(', 35), apoio(W('services/supabaseClient.ts'), 'export const trocarSenhaPlanLife', 1)] },
      { id: 'sair', label: 'Sair', kind: 'button', what: 'Direto no Supabase Auth, sem passar pela API: encerra a sessão deste aparelho (signOut "local", que apaga a sessão salva no navegador e avisa o servidor) e depois limpa o token, o que leva à tela de login. Recarregar não traz a sessão de volta; sem rede, a sessão local é apagada do mesmo jeito.', tables: [leGrava('auth.users', 'encerra a sessão deste aparelho no Supabase Auth')], code: [tela(SETTINGS, '<LogOut size={16} /> Sair', 1), apoio(W('lib/logout.ts'), 'export async function sair(', 9), apoio(W('services/authService.ts'), 'async function logoutPlanLife(', 3), apoio(W('services/authService.ts'), 'async function dropSession(', 7)] },
      { id: 'provedor', label: 'IAs conectadas', kind: 'list', what: 'Gemini, Claude e compatível com OpenAI: cada IA com o seu modelo e a sua chave (ADR 0011); o modelo padrão vem da API.', api: { method: 'GET', path: '/api/ai/providers' }, tables: [...le('ai_connections', 'ai_settings')], code: [tela(SETTINGS, 'function AiConnectionRow(', 30), rota('ai/ai.routes.ts', "app.get('/providers'", 2), servico('ai/ai.service.ts', 'export const AI_PROVIDERS', 40)] },
      { id: 'escolha', label: 'Qual IA responde', kind: 'select', what: 'Automático (simples → Gemini, complexos → Claude, configurável) ou sempre a mesma IA.', api: { method: 'PUT', path: '/api/ai/settings' }, tables: [leGrava('ai_settings', 'modo e IA de cada tipo de pedido'), ...le('ai_connections')], code: [tela(SETTINGS, '<span>Escolha</span>', 14), servico('ai/ai.service.ts', 'private choose(', 10), apoio(A('modules/ai/router.ts'), 'export function classify', 16)] },
      { id: 'desconectar', label: 'Desconectar IA', kind: 'button', what: 'Apaga o modelo e a chave dessa IA.', api: { method: 'DELETE', path: '/api/ai/connections/:provider' }, tables: [grava('ai_connections', 'apaga o modelo e a chave dessa IA'), ...le('ai_settings')], code: [tela(SETTINGS, '`/ai/connections/${meta.id}`', 2), rota('ai/ai.routes.ts', "app.delete('/connections/:provider'", 1), servico('ai/ai.service.ts', 'async deleteConnection(', 5)] },
      { id: 'chave', label: 'Chave de API', kind: 'input', what: 'Cifrada no servidor; a tela só vê os 4 últimos caracteres.', api: { method: 'PUT', path: '/api/ai/settings' }, tables: [leGrava('ai_connections', 'modelo e chave cifrada'), leGrava('ai_settings')], code: [tela(SETTINGS, '<span>Chave de API', 14), rota('ai/ai.routes.ts', "app.put('/settings'", 2), servico('ai/ai.service.ts', 'async saveSettings(', 26)] },
      { id: 'testar', label: 'Testar conexão', kind: 'button', what: 'Manda "Responda apenas: OK" ao provedor; limite de 25 s.', api: { method: 'POST', path: '/api/ai/settings/test' }, tables: IA, code: [tela(SETTINGS, "'/ai/settings/test'", 6), rota('ai/ai.routes.ts', "app.post('/settings/test'", 2), servico('ai/ai.service.ts', 'async testConnection(', 11), apoio(A('modules/ai/providers/http.ts'), 'export async function providerFetch', 21)] },
      { id: 'cofre', label: 'Prazo de troca do cofre', kind: 'select', what: 'Dias até a senha ser marcada como vencida (padrão 90).', api: { method: 'PATCH', path: '/api/vault/settings' }, tables: [leGrava('vault_config', 'rotation_days')], code: [tela(SETTINGS, 'function VaultSection(', 40), rota('vault/vault.routes.ts', "app.patch('/settings'", 2), servico('vault/vault.service.ts', 'async updateSettings(')] },
    ],
  },
  {
    id: 'assistente',
    title: 'Assistente de IA',
    route: 'todas as páginas (Ctrl+K)',
    frame: 'panel',
    summary: 'Chat que executa ações no sistema por function calling: o modelo pede uma ferramenta, a API executa com as mesmas regras das telas e devolve o resultado.',
    fields: [
      { id: 'orbe', label: 'Botão do assistente', kind: 'button', what: 'Abre e fecha o painel; Ctrl/⌘+K faz o mesmo.', code: [tela(AI, 'ai-orb', 3), tela(AI, "e.key.toLowerCase() === 'k'", 6)] },
      { id: 'cabecalho', label: 'IA desta conversa', kind: 'select', what: 'Automático ou uma das IAs conectadas; "usa o Claude" sozinho na conversa faz o mesmo. Só fica fixada a IA que de fato respondeu, com o modelo dela.', api: { method: 'GET', path: '/api/ai/settings' }, tables: IA, code: [tela(AI, 'aria-label="IA desta conversa"', 8), rota('ai/ai.routes.ts', "app.get('/settings'", 2), servico('ai/ai.service.ts', 'async getSettings(', 22), servico('ai/ai.service.ts', 'private pinAfter(', 4)] },
      { id: 'nota', label: 'Qual IA respondeu', kind: 'text', what: 'Abaixo de cada resposta: a IA, o modelo e o motivo da escolha, com atalho para trocar.', code: [tela(AI, 'function ModelNote(', 16), servico('ai/ai.service.ts', 'private modelInfo(', 9)] },
      { id: 'microfone', label: 'Falar com o assistente', kind: 'button', what: 'Reconhecimento de voz do navegador em português; ao terminar a frase, envia e lê a resposta em voz alta.', code: [tela(AI, 'function toggleMic()', 24), apoio(W('lib/voice.ts'), 'export function listen(', 30)] },
      { id: 'voz', label: 'Ler respostas em voz alta', kind: 'button', what: 'Lembrado no aparelho; a resposta falada começa dizendo qual IA foi usada.', code: [tela(AI, 'function toggleVoiceOut(', 9), apoio(W('lib/voice.ts'), 'export function speak(', 13)] },
      { id: 'historico', label: 'Conversas anteriores', kind: 'list', what: 'Lista as conversas e reabre uma delas; a reaberta começa no automático (a IA fixada na conversa anterior não passa para ela).', api: { method: 'GET', path: '/api/ai/conversations' }, tables: le('ai_conversations', 'ai_messages'), code: [tela(AI, 'aria-label="Conversas anteriores"', 3), tela(AI, 'async function loadConversation', 7), rota('ai/ai.routes.ts', "gated.get('/conversations'", 2), servico('ai/ai.service.ts', 'async listConversations(')] },
      { id: 'nova', label: 'Nova conversa', kind: 'button', what: 'Limpa o painel e começa outra conversa.', code: [tela(AI, 'setConversationId(undefined)', 6)] },
      { id: 'sugestoes', label: 'Sugestões', kind: 'list', what: 'Atalhos de pedidos comuns; o clique já envia.', code: [tela(AI, 'SUGGESTIONS.map', 6)] },
      {
        id: 'mensagem',
        label: 'Mensagem',
        kind: 'textarea',
        what: 'Enter envia; o pedido vai ao modelo junto com as ferramentas disponíveis.',
        api: { method: 'POST', path: '/api/ai/chat' },
        tables: [...IA, leGrava('ai_conversations'), leGrava('ai_messages', 'pedido, resposta e ações')],
        code: [tela(AI, 'async function send', 26), rota('ai/ai.routes.ts', "gated.post('/chat'", 2), servico('ai/ai.service.ts', 'async chat(', 70), apoio(A('modules/ai/agent.ts'), 'export async function runAgent', 50)],
      },
      { id: 'prazo', label: 'Prazo do pedido', kind: 'text', what: 'Todas as IAs juntas têm 30 s para começar chamadas; a reserva só entra se ainda houver tempo, para a resposta sair antes dos 60 s da Vercel.', code: [servico('ai/ai.service.ts', 'export const REQUEST_BUDGET_MS', 1), servico('ai/ai.service.ts', 'const left = REQUEST_BUDGET_MS', 6)] },
      { id: 'erro', label: 'Erro quando as IAs falham', kind: 'text', what: 'Se todas as IAs falham, mostra o erro da primeira (a escolhida para o pedido) e cita o da reserva.', code: [servico('ai/ai.service.ts', 'export function allFailed(', 6)] },
      { id: 'qual-ia', label: 'Pergunta "por qual IA?"', kind: 'list', what: 'Quando o pedido cita uma IA no meio da frase (Google, Gemini, Claude, Opus, Sonnet…), o assistente não troca sozinho: pergunta por qual IA fazer e mostra botões; a resposta (tocada, digitada ou falada) executa o pedido nessa IA.', api: { method: 'POST', path: '/api/ai/chat' }, tables: [leGrava('ai_messages', 'guarda a pergunta pendente e lê na resposta')], code: [tela(AI, 'className="ai-choices"', 9), servico('ai/ai.service.ts', 'private askWhichAi(', 9), servico('ai/ai.service.ts', 'private async pendingAiQuestion(', 12), apoio(A('modules/ai/router.ts'), 'export function aiMention(', 14), apoio(A('modules/ai/router.ts'), 'export function choiceOnly(', 20)] },
      { id: 'acoes', label: 'Ações executadas', kind: 'list', what: 'Cada ferramenta que a IA rodou (criar evento, hábito, lançamento…), com ok ou erro.', tables: [grava('events', 'criar, alterar ou excluir evento'), grava('plans', 'criar ou excluir plano'), grava('habits', 'criar hábito'), grava('habit_checkins', 'check-in'), grava('transactions', 'lançamento'), grava('goals', 'meta'), grava('goal_contributions', 'aporte'), grava('budgets', 'orçamento')], code: [tela(AI, 'className="ai-actions"', 12), apoio(A('modules/ai/tools.ts'), 'export function buildTools', 30), apoio(A('modules/ai/tools.ts'), 'export async function executeTool', 16)] },
      { id: 'enviar', label: 'Enviar', kind: 'button', what: 'Mesmo efeito do Enter.', code: [tela(AI, 'aria-label="Enviar"', 3)] },
    ],
  },
  {
    id: 'integracoes',
    title: 'Integrações (chaves de API e apps)',
    route: '/config → Integrações',
    frame: 'page',
    summary:
      'Chaves de API para scripts e agentes (Claude Code) e os apps conectados pelo OAuth (conector do Claude). Tudo fica em planlifedrb.api_keys: a chave inteira nunca vai para o banco, só o hash SHA-256 (key_hash) e o prefixo para reconhecer. Só funciona com a sessão do navegador, nunca com outra chave.',
    fields: [
      { id: 'mcp', label: 'Endereço do conector (MCP)', kind: 'input', what: 'Endereço para cadastrar o PlanLife como conector personalizado no Claude; montado no navegador.', tables: [], code: [tela(INTEG, '<span>Endereço do conector (MCP)</span>', 9)] },
      {
        id: 'apps',
        label: 'Apps conectados',
        kind: 'list',
        what: 'Apps que entraram pelo OAuth (ex.: Claude), com as permissões, a data da conexão e o último uso.',
        api: { method: 'GET', path: '/api/integrations/apps' },
        tables: [leNota('oauth_refresh_tokens', 'uma autorização ativa por app'), leNota('oauth_clients', 'nome do app'), leNota('api_keys', 'último uso dos tokens de acesso do app (source oauth)')],
        code: [tela(INTEG, "useApi<ConnectedApp[]>('/integrations/apps')", 1), tela(INTEG, '<h3 className="settings-subtitle">Apps conectados</h3>', 18), rota('integrations/integrations.routes.ts', "app.get('/apps'", 1), servico('integrations/api-keys.service.ts', 'async listConnectedApps(', 30)],
      },
      {
        id: 'desconectar',
        label: 'Desconectar app',
        kind: 'button',
        what: 'Revoga tudo que o app recebeu: ele perde o acesso na hora e precisa ser autorizado de novo.',
        api: { method: 'DELETE', path: '/api/integrations/apps/:clientId' },
        tables: [grava('oauth_refresh_tokens', 'revoga (revoked_at)'), grava('api_keys', 'revoga os tokens de acesso do app')],
        code: [tela(INTEG, 'const disconnect = useAction', 3), rota('integrations/integrations.routes.ts', "app.delete('/apps/:clientId'", 4), servico('integrations/api-keys.service.ts', 'async revokeConnectedApp(', 5), servico('integrations/api-keys.service.ts', 'export async function revokeOauthGrant(', 20)],
      },
      {
        id: 'chaves',
        label: 'Chaves de API',
        kind: 'list',
        what: 'Chaves criadas aqui, ativas e na validade: nome, prefixo, permissões, validade e último uso. A chave inteira não é guardada.',
        api: { method: 'GET', path: '/api/integrations/keys' },
        tables: [leNota('api_keys', "chaves manuais (source = 'manual'); a chave fica só como hash em key_hash")],
        code: [tela(INTEG, '<h3 className="settings-subtitle">Chaves de API</h3>', 3), tela(INTEG, '{(keys.data ?? []).map((k) => (', 12), rota('integrations/integrations.routes.ts', "app.get('/keys'", 1), servico('integrations/api-keys.service.ts', 'async list(', 14)],
      },
      {
        id: 'gerar',
        label: 'Gerar chave',
        kind: 'button',
        what: 'Cria a chave com nome, validade e permissões (ler sempre; escrever e finanças opcionais) e mostra a chave uma vez só.',
        api: { method: 'POST', path: '/api/integrations/keys' },
        tables: [grava('api_keys', 'grava nome, prefixo, hash (key_hash), escopos e validade; a chave em texto nunca vai para o banco')],
        code: [tela(INTEG, 'const create = useAction(', 14), tela(INTEG, '<span>Nome da chave</span>', 12), rota('integrations/integrations.routes.ts', "app.post('/keys'", 1), servico('integrations/api-keys.service.ts', 'async create(', 20), apoio(KEYS_LIB, 'export function newSecret(', 6)],
      },
      { id: 'revogar', label: 'Revogar chave', kind: 'button', what: 'A chave para de funcionar na hora e some da lista.', api: { method: 'DELETE', path: '/api/integrations/keys/:id' }, tables: [grava('api_keys', 'preenche revoked_at')], code: [tela(INTEG, 'const revoke = useAction', 1), rota('integrations/integrations.routes.ts', "app.delete('/keys/:id'", 4), servico('integrations/api-keys.service.ts', 'async revoke(', 12)] },
      {
        id: 'uso',
        label: 'Uso da chave (Authorization: Bearer)',
        kind: 'text',
        what: 'Em toda chamada com chave ou token, a API procura o hash em api_keys, confere revogação, validade e o vínculo da conta, e anota o último uso.',
        tables: [leGrava('api_keys', 'busca por key_hash; atualiza last_used_at'), leNota('auth.users', 'confere se a conta ainda está ligada ao app (allowed_apps)')],
        code: [tela(INTEG, 'Para o Claude Code, scripts e outros agentes.', 2), apoio(KEYS_LIB, 'export async function authenticateApiKey(', 30)],
      },
    ],
  },
  {
    id: 'oauth',
    title: 'Autorizar app (OAuth do conector)',
    route: '/oauth/authorize',
    frame: 'page',
    summary:
      'Tela que o Claude abre para pedir acesso. Ao aprovar, a API grava um código de uso único que o app troca por tokens (POST /api/oauth/token). Os tokens ficam em api_keys (acesso) e oauth_refresh_tokens (renovação), sempre como hash. O registro do app e as chamadas ao /api/mcp não têm tela, mas aparecem aqui.',
    fields: [
      { id: 'pedido', label: 'Pedido do app', kind: 'title', what: 'Confere o app, o endereço de retorno e as permissões pedidas antes de mostrar a tela.', api: { method: 'GET', path: '/api/integrations/oauth/authorize' }, tables: [leNota('oauth_clients', 'app registrado e endereços de retorno permitidos')], code: [tela(OAUTH_PAGE, 'api<AuthorizeInfo>(`/integrations/oauth/authorize?', 4), rota('integrations/integrations.routes.ts', "app.get('/oauth/authorize'", 1), servico('integrations/oauth.service.ts', 'async authorizeInfo(', 10)] },
      { id: 'permissoes', label: 'O que o app poderá fazer', kind: 'toggle', what: 'Ler sempre; escrever e finanças são escolhidos aqui e vão junto na aprovação.', tables: [], code: [tela(OAUTH_PAGE, 'O que o app poderá fazer', 12)] },
      {
        id: 'aprovar',
        label: 'Aprovar / Recusar',
        kind: 'button',
        what: 'Aprovar grava um código de uso único e volta para o app; recusar só volta, sem gravar nada.',
        api: { method: 'POST', path: '/api/integrations/oauth/authorize' },
        tables: [...le('oauth_clients'), grava('oauth_codes', 'só ao aprovar: hash do código, PKCE, escopos e validade curta')],
        code: [tela(OAUTH_PAGE, 'async function decide(', 12), rota('integrations/integrations.routes.ts', "app.post('/oauth/authorize'", 1), servico('integrations/oauth.service.ts', 'async decide(', 30)],
      },
      { id: 'registro', label: 'Registro do app (sem tela)', kind: 'text', what: 'O app se registra sozinho antes de pedir acesso (POST /api/oauth/register, público, com limite por IP).', api: { method: 'POST', path: '/api/oauth/register' }, tables: [grava('oauth_clients', 'nome e endereços de retorno do app')], code: [rota('integrations/integrations.routes.ts', "app.post('/api/oauth/register'", 7), servico('integrations/oauth.service.ts', 'async register(', 30)] },
      {
        id: 'token',
        label: 'Troca por tokens (sem tela)',
        kind: 'text',
        what: 'O app troca o código por um token de acesso e um de renovação (POST /api/oauth/token); depois renova pelo mesmo endereço.',
        api: { method: 'POST', path: '/api/oauth/token' },
        tables: [leGrava('oauth_codes', 'confere o código e marca used_at'), leGrava('oauth_refresh_tokens', 'grava o token de renovação (hash); ao renovar revoga o antigo e grava outro'), grava('api_keys', "grava o token de acesso como chave source 'oauth' (só o hash)"), ...le('oauth_clients')],
        code: [rota('integrations/integrations.routes.ts', "app.post('/api/oauth/token'", 9), servico('integrations/oauth.service.ts', 'private async exchangeCode(', 25), servico('integrations/oauth.service.ts', 'private async refresh(', 30), servico('integrations/oauth.service.ts', 'private async issue(', 30)],
      },
      { id: 'mcp', label: 'Chamadas do conector (sem tela)', kind: 'text', what: 'O Claude chama as ferramentas por POST /api/mcp com o token; cada ferramenta usa as mesmas tabelas da tela equivalente (agenda, hábitos, finanças), nunca o cofre.', api: { method: 'POST', path: '/api/mcp' }, tables: [leGrava('api_keys', 'valida o token e anota o último uso')], code: [apoio(A('modules/integrations/mcp.ts'), 'export async function mcpRoutes(', 16), apoio(KEYS_LIB, 'export async function authenticateApiKey(', 30)] },
    ],
  },
  {
    id: 'codigo-por-tela',
    title: 'Código por tela (esta página)',
    route: '/docfilescode',
    frame: 'page',
    summary: 'Esta página. Só abre para quem tem a permissão docs_codigo em planlifedrb.permissoes (concedida por SQL, ADR 0008).',
    fields: [
      { id: 'acesso', label: 'Acesso à página', kind: 'text', what: 'A API recusa (403) quem não tem a permissão docs_codigo; o link só aparece para quem tem.', api: { method: 'GET', path: '/api/devdocs/screens' }, tables: [leNota('permissoes', 'docs_codigo do usuário')], code: [tela(W('pages/DocFilesCode.tsx'), "useApi<DocScreenSummary[]>('/devdocs/screens')", 1), rota('devdocs/devdocs.routes.ts', "requirePermission(ctx, 'docs_codigo')", 4), apoio(A('lib/permissions.ts'), 'export async function userPermissions(', 14)] },
    ],
  },
];

/** Arquivos que a página pode abrir inteiros: só os citados no mapa (nunca .env, chaves etc.). */
export const ALLOWED_FILES: ReadonlySet<string> = new Set(SCREENS.flatMap((s) => s.fields.flatMap((f) => f.code.map((c) => c.file))));
