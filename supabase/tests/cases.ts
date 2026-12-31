/**
 * Catálogo dos casos de teste: fonte única para os testes (nomes) e para o relatório
 * TESTVALIDATIONS.md (passos, resultado esperado, critério de nota).
 *
 * confianca:
 *  - 'sql'      → regra garantida pelo motor PostgreSQL executando o SQL de produção.
 *  - 'emulacao' → depende de comportamento do Supabase reproduzido localmente
 *                 (GoTrue/PostgREST); deve ser reconfirmado no projeto real.
 */
export interface Caso {
  id: string;
  grupo: string;
  titulo: string;
  passos: string[];
  esperado: string;
  confianca: 'sql' | 'emulacao';
}

export const CASOS: Caso[] = [
  // ---------------------------------------------------------------- Estrutura
  {
    id: 'DB-01',
    grupo: 'Estrutura e permissões',
    titulo: 'Migrações aplicam do zero sem erro',
    passos: ['Subir Postgres limpo', 'Aplicar emulação do Supabase (papéis, auth.users, auth.uid/jwt)', 'Aplicar todas as migrações de supabase/migrations em ordem'],
    esperado: 'Todas aplicadas; schemas ecossistema e planlifedrb criados com 29 tabelas no planlifedrb',
    confianca: 'sql',
  },
  {
    id: 'DB-02',
    grupo: 'Estrutura e permissões',
    titulo: 'Nenhuma tabela de negócio no schema public',
    passos: ['Listar tabelas de public', 'Listar tabelas de planlifedrb'],
    esperado: 'public vazio; tabelas do app só em planlifedrb',
    confianca: 'sql',
  },
  {
    id: 'DB-03',
    grupo: 'Estrutura e permissões',
    titulo: 'Toda tabela do planlifedrb tem RLS + política com as duas condições',
    passos: ['Ler pg_tables.rowsecurity de cada tabela', 'Ler pg_policies e conferir auth.uid() = user_id e allowed_apps ? planlifedrb em USING e WITH CHECK'],
    esperado:
      '100% das tabelas com RLS ativo; tabelas normais com política para authenticated; permissoes só com política de SELECT (ADR 0008); vault_sessions, idempotency_keys, rate_limits, api_keys e oauth_* (ADR 0010) e ai_connections (ADR 0011) sem política (REVOKE ALL — só service_role)',
    confianca: 'sql',
  },
  {
    id: 'DB-04',
    grupo: 'Estrutura e permissões',
    titulo: 'GRANT USAGE e default privileges para anon/authenticated/service_role',
    passos: ['has_schema_privilege para os 3 papéis', 'Criar tabela nova no schema e checar privilégio herdado'],
    esperado: 'USAGE nos 3 papéis; tabela nova já nasce com privilégios (default privileges)',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- Triggers
  {
    id: 'DB-05',
    grupo: 'Trigger de cadastro (auth.users)',
    titulo: 'Cenário A no banco: origin_app grava allowed_apps e cria perfil',
    passos: ['Inserir em auth.users com raw_user_meta_data {origin_app: planlifedrb, nome, versao_termos, termos_aceitos}', 'Ler raw_app_meta_data e planlifedrb.perfis'],
    esperado: 'allowed_apps = ["planlifedrb"], chaves existentes preservadas (provider), perfil com nome, versão e termos_aceitos_em = now()',
    confianca: 'sql',
  },
  {
    id: 'DB-06',
    grupo: 'Trigger de cadastro (auth.users)',
    titulo: 'Usuário sem origin_app não ganha acesso a nada',
    passos: ['Inserir usuário sem origin_app (ex.: criado pelo painel)'],
    esperado: 'allowed_apps = [] e nenhum perfil criado',
    confianca: 'sql',
  },
  {
    id: 'DB-07',
    grupo: 'Trigger de cadastro (auth.users)',
    titulo: 'origin_app desconhecido é rejeitado',
    passos: ['Inserir usuário com origin_app = "hacker_app"'],
    esperado: 'INSERT falha (APP_DESCONHECIDO); nenhum usuário criado',
    confianca: 'sql',
  },
  {
    id: 'DB-08',
    grupo: 'Trigger de cadastro (auth.users)',
    titulo: 'Sem aceite de termos ou com versão errada o cadastro é rejeitado',
    passos: ['Inserir com termos_aceitos = false', 'Inserir com versao_termos antiga', 'Inserir sem nome'],
    esperado: 'Os três INSERTs falham (TERMOS_NAO_ACEITOS / TERMOS_VERSAO_INVALIDA / NOME_OBRIGATORIO)',
    confianca: 'sql',
  },
  {
    id: 'DB-09',
    grupo: 'Trigger de cadastro (auth.users)',
    titulo: 'Escala: segundo sistema (estoque) usa a mesma trigger',
    passos: ['Registrar app "estoque" com estoque.perfis no contrato', 'Cadastrar usuário com origin_app = estoque'],
    esperado: 'allowed_apps = ["estoque"], perfil só em estoque.perfis, nada em planlifedrb.perfis',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- RPC
  {
    id: 'DB-10',
    grupo: 'RPC vincular_usuario_existente',
    titulo: 'Vincula usuário de outro sistema (LINKED)',
    passos: ['Usuário cadastrado pelo estoque', 'Chamar planlifedrb.vincular_usuario_existente como authenticated (JWT dele)'],
    esperado: 'Retorna {status: LINKED}; allowed_apps = ["estoque","planlifedrb"]; perfil criado em planlifedrb.perfis',
    confianca: 'sql',
  },
  {
    id: 'DB-11',
    grupo: 'RPC vincular_usuario_existente',
    titulo: 'Segunda chamada é idempotente (ALREADY_ACTIVE)',
    passos: ['Chamar a RPC duas vezes para o mesmo usuário'],
    esperado: '2ª chamada retorna ALREADY_ACTIVE; 1 perfil; planlifedrb aparece uma vez em allowed_apps',
    confianca: 'sql',
  },
  {
    id: 'DB-12',
    grupo: 'RPC vincular_usuario_existente',
    titulo: 'RPC negada para anon e com versão de termos errada',
    passos: ['Chamar como anon', 'Chamar autenticado com versão de termos antiga'],
    esperado: 'anon: sem permissão de execução; versão errada: TERMOS_VERSAO_INVALIDA e nada gravado',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- RLS
  {
    id: 'DB-13',
    grupo: 'Row Level Security',
    titulo: 'Isolamento entre usuários (select/update/delete/insert)',
    passos: ['Usuário A e B ativos no app, cada um com um evento', 'A tenta ler, alterar e apagar o evento de B', 'A tenta inserir linha com user_id de B'],
    esperado: 'A só vê o próprio; update/delete em B afetam 0 linhas; insert com user_id alheio é bloqueado',
    confianca: 'sql',
  },
  {
    id: 'DB-14',
    grupo: 'Row Level Security',
    titulo: 'JWT sem "planlifedrb" em allowed_apps não acessa nada',
    passos: ['Usuário com dados no app', 'Consultar com JWT cujo allowed_apps não tem planlifedrb (ex.: token antigo antes do refresh)'],
    esperado: '0 linhas visíveis e insert bloqueado, mesmo com auth.uid() correto',
    confianca: 'sql',
  },
  {
    id: 'DB-15',
    grupo: 'Row Level Security',
    titulo: 'anon não lê nem grava',
    passos: ['Consultar e inserir como anon'],
    esperado: '0 linhas e insert bloqueado',
    confianca: 'sql',
  },
  {
    id: 'DB-16',
    grupo: 'Row Level Security',
    titulo: 'FK composta impede apontar para registro de outro usuário',
    passos: ['A tenta criar check-in (com o próprio user_id) no hábito de B'],
    esperado: 'Violação de chave estrangeira; nada gravado',
    confianca: 'sql',
  },
  {
    id: 'DB-17',
    grupo: 'Row Level Security',
    titulo: 'user_id é preenchido automaticamente com auth.uid()',
    passos: ['Inserir evento sem informar user_id'],
    esperado: 'Linha criada com user_id = auth.uid()',
    confianca: 'sql',
  },
  {
    id: 'DB-18',
    grupo: 'Endurecimento',
    titulo: 'Cofre e chave de IA não podem ser escritos pelo cliente',
    passos: ['Como authenticated, tentar UPDATE em vault_config (zerar tentativas)', 'Tentar INSERT em vault_entries e ai_settings', 'Ler o próprio vault_config'],
    esperado: 'Escritas negadas (permission denied); leitura do próprio registro permitida',
    confianca: 'sql',
  },
  {
    id: 'DB-19',
    grupo: 'Endurecimento',
    titulo: 'Usuário não consegue se dar acesso nem forjar perfil',
    passos: ['Tentar UPDATE em auth.users.raw_app_meta_data', 'Tentar INSERT direto em planlifedrb.perfis', 'Tentar alterar termos_aceitos_em do próprio perfil'],
    esperado: 'Tudo negado; apenas nome, fuso_horario e layout_inicio são editáveis',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- Layout do Início
  {
    id: 'DB-23',
    grupo: 'Layout da tela de Início',
    titulo: 'Usuário grava o próprio layout_inicio e não o de outro',
    passos: [
      'Usuários A e B ativos; layout_inicio começa NULL (padrão)',
      'A faz UPDATE do próprio layout_inicio para "1:A0B5C1D4"',
      'A tenta alterar o layout_inicio de B; A com JWT sem planlifedrb tenta alterar o próprio; anon tenta alterar',
      'A volta o próprio layout para NULL',
    ],
    esperado: 'Update próprio aplicado; update em B e com JWT antigo afetam 0 linhas; anon sem permissão; NULL aceito',
    confianca: 'sql',
  },
  {
    id: 'DB-24',
    grupo: 'Layout da tela de Início',
    titulo: 'CHECK de layout_inicio rejeita formato inválido',
    passos: [
      'Gravar valores válidos: "1:", "1:A0", "1:A0B5C1D4", "1:Af", 26 widgets distintos',
      'Gravar inválidos: versão 2, letra repetida, hex maiúsculo, comprimento ímpar, código minúsculo, espaço, quebra de linha, sem versão, 27 pares, vazio',
    ],
    esperado: 'Válidos aceitos; todos os inválidos rejeitados pela constraint perfis_layout_inicio_formato',
    confianca: 'sql',
  },
  {
    id: 'DB-20',
    grupo: 'Integridade',
    titulo: 'Exclusão da conta remove perfil e dados em cascata',
    passos: ['Usuário com perfil, evento, hábito e check-in', 'DELETE em auth.users'],
    esperado: 'Nenhuma linha restante do usuário em planlifedrb',
    confianca: 'sql',
  },
  {
    id: 'DB-21',
    grupo: 'Integridade',
    titulo: 'Restrições de domínio (horários, valores, frequência)',
    passos: ['Evento com fim antes do início', 'Lançamento com valor 0', 'Hábito "dias da semana" sem dias'],
    esperado: 'Os três rejeitados por CHECK',
    confianca: 'sql',
  },
  {
    id: 'DB-22',
    grupo: 'Integridade',
    titulo: 'updated_at/atualizado_em atualizam sozinhos e excluir conta mantém lançamentos',
    passos: ['Atualizar evento e perfil', 'Excluir conta financeira com lançamentos'],
    esperado: 'Timestamps avançam; lançamentos ficam com account_id NULL (user_id preservado)',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- PL-007: vault_sessions + notificacoes_geradas_em
  {
    id: 'DB-25',
    grupo: 'Endurecimento (PL-007)',
    titulo: 'vault_sessions bloqueada para authenticated (SELECT)',
    passos: ['Como authenticated, tentar SELECT em planlifedrb.vault_sessions'],
    esperado: 'Erro "permission denied" — REVOKE ALL impede acesso antes mesmo do RLS',
    confianca: 'sql',
  },
  {
    id: 'DB-26',
    grupo: 'Endurecimento (PL-007)',
    titulo: 'vault_sessions bloqueada para authenticated (INSERT)',
    passos: ['Como authenticated, tentar INSERT em planlifedrb.vault_sessions'],
    esperado: 'Erro "permission denied"',
    confianca: 'sql',
  },
  {
    id: 'DB-27',
    grupo: 'Endurecimento (PL-007)',
    titulo: 'notificacoes_geradas_em não pode ser atualizada pelo cliente',
    passos: ['Como authenticated, tentar UPDATE planlifedrb.perfis set notificacoes_geradas_em = now()'],
    esperado: 'Erro "permission denied for column notificacoes_geradas_em"; coluna permanece NULL',
    confianca: 'sql',
  },
  {
    id: 'DB-28',
    grupo: 'Estrutura (PL-007)',
    titulo: 'Após PL-007: 20 tabelas em planlifedrb, todas com rowsecurity',
    passos: ['Aplicar migrações até vault_sessions inclusive (exclusive PL-016)', 'Contar tabelas em planlifedrb e verificar rowsecurity'],
    esperado: '20 tabelas; rowsecurity = true em todas',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- PL-016: idempotency_keys
  {
    id: 'DB-29',
    grupo: 'Endurecimento (PL-016)',
    titulo: 'idempotency_keys bloqueada para authenticated (SELECT)',
    passos: ['Como authenticated, tentar SELECT em planlifedrb.idempotency_keys'],
    esperado: 'Erro "permission denied" — REVOKE ALL impede acesso',
    confianca: 'sql',
  },
  {
    id: 'DB-30',
    grupo: 'Endurecimento (PL-016)',
    titulo: 'idempotency_keys bloqueada para authenticated (INSERT)',
    passos: ['Como authenticated, tentar INSERT em planlifedrb.idempotency_keys'],
    esperado: 'Erro "permission denied"',
    confianca: 'sql',
  },
  {
    id: 'DB-31',
    grupo: 'Integridade (PL-016)',
    titulo: 'Exclusão do usuário apaga as idempotency_keys em cascata',
    passos: ['Inserir idempotency_key para um usuário (como service)', 'DELETE em auth.users'],
    esperado: 'Nenhuma idempotency_key restante para o usuário excluído',
    confianca: 'sql',
  },
  {
    id: 'DB-32',
    grupo: 'Integridade (PL-016)',
    titulo: 'status inválido em idempotency_keys é rejeitado pelo CHECK',
    passos: ["Tentar INSERT com status = 'pending' (inválido)", "INSERT com status = 'in_progress' (válido)"],
    esperado: "Inválido: violação de CHECK; válido: aceito sem erro",
    confianca: 'sql',
  },
  {
    id: 'DB-33',
    grupo: 'Estrutura (PL-016)',
    titulo: 'Após PL-016, ADRs 0008/0009/0010/0011 e o Caderno Preto: 29 tabelas em planlifedrb, todas com rowsecurity',
    passos: ['Aplicar todas as migrações', 'Contar tabelas em planlifedrb e verificar rowsecurity'],
    esperado: '29 tabelas; bool_and(rowsecurity) = true',
    confianca: 'sql',
  },
  // ---------------------------------------------------------------- authService
  {
    id: 'AUTH-01',
    grupo: 'authService — cadastro',
    titulo: 'Cenário A: e-mail novo (confirmação desligada)',
    passos: ['cadastrarPlanLife com e-mail novo e termos aceitos'],
    esperado: 'SIGNUP_OK, cenário A, sessão ativa, perfil criado e allowed_apps com planlifedrb',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-02',
    grupo: 'authService — cadastro',
    titulo: 'Cenário A com "Confirm email" ligado (padrão do plano Free)',
    passos: ['cadastrarPlanLife com e-mail novo, Supabase exigindo confirmação'],
    esperado: 'SIGNUP_PENDING_CONFIRMATION, sem sessão; perfil e aceite já registrados pela trigger',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-03',
    grupo: 'authService — cadastro',
    titulo: 'Cenário B: conta do ecossistema + senha correta → vínculo',
    passos: ['Usuário existente vindo do estoque', 'cadastrarPlanLife com o mesmo e-mail e a mesma senha'],
    esperado: 'ECOSYSTEM_LINKED (ok), cenário B; RPC chamada; refreshSession; JWT novo com planlifedrb; perfil legível sob RLS',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-04',
    grupo: 'authService — cadastro',
    titulo: 'Cenário B com "Confirm email" ligado (resposta ofuscada sem erro)',
    passos: ['Usuário existente do estoque', 'signUp devolve usuário com identities = [] e sem erro', 'Serviço deve detectar e seguir o vínculo'],
    esperado: 'ECOSYSTEM_LINKED, cenário B',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-05',
    grupo: 'authService — cadastro',
    titulo: 'Cenário B com senha diferente',
    passos: ['Usuário existente do estoque', 'cadastrarPlanLife com senha errada'],
    esperado: 'ECOSYSTEM_PASSWORD_MISMATCH com a mensagem exata da especificação; nenhuma sessão; nenhum perfil criado',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-06',
    grupo: 'authService — cadastro',
    titulo: 'Cenário C: já ativo no PlanLifeDRB',
    passos: ['Usuário já cadastrado no PlanLifeDRB', 'cadastrarPlanLife de novo com a senha correta'],
    esperado: 'ALREADY_ACTIVE com a mensagem exata; sessão encerrada; nenhum perfil duplicado',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-07',
    grupo: 'authService — cadastro',
    titulo: 'Validações antes de chamar o Supabase',
    passos: ['Sem aceite de termos', 'E-mail inválido', 'Senha com menos de 8 caracteres'],
    esperado: 'TERMS_NOT_ACCEPTED / INVALID_INPUT / WEAK_PASSWORD sem nenhuma chamada ao Supabase',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-08',
    grupo: 'authService — login',
    titulo: 'Login de usuário ativo',
    passos: ['Usuário cadastrado no PlanLifeDRB', 'loginPlanLife com senha correta'],
    esperado: 'LOGIN_OK e sessão mantida',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-09',
    grupo: 'authService — login',
    titulo: 'Login de conta do ecossistema sem o módulo ativado',
    passos: ['Usuário só do estoque', 'loginPlanLife com senha correta'],
    esperado: 'MODULE_NOT_ACTIVATED, signOut executado imediatamente (sem sessão), banner do ecossistema',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-10',
    grupo: 'authService — login',
    titulo: 'Login com allowed_apps correto mas perfil desativado',
    passos: ['Usuário ativo cujo perfil foi marcado ativo = false', 'loginPlanLife'],
    esperado: 'MODULE_NOT_ACTIVATED e signOut',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-11',
    grupo: 'authService — login',
    titulo: 'Senha errada e e-mail não confirmado',
    passos: ['loginPlanLife com senha errada', 'loginPlanLife de conta ainda não confirmada'],
    esperado: 'INVALID_CREDENTIALS e EMAIL_NOT_CONFIRMED, sem sessão',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-12',
    grupo: 'authService — robustez',
    titulo: 'Falha de rede não quebra a UI',
    passos: ['Simular fetch falhando no login e no cadastro'],
    esperado: 'Retorna ERROR com mensagem amigável, sem exceção e sem sessão',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-13',
    grupo: 'authService — troca de senha',
    titulo: 'Trocar senha pelo Supabase Auth (BUG-001)',
    passos: ['Usuário logado no PlanLifeDRB', 'trocarSenhaPlanLife com a senha atual certa e uma nova', 'Login com a senha antiga e com a nova'],
    esperado: 'PASSWORD_CHANGED; confere a atual, grava com updateUser e encerra as outras sessões; a antiga deixa de valer e a nova entra',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-14',
    grupo: 'authService — troca de senha',
    titulo: 'Trocar senha com dados errados',
    passos: ['Senha atual errada', 'Nova senha igual à atual', 'Nova senha com menos de 8 caracteres', 'Sem sessão'],
    esperado: 'WRONG_CURRENT_PASSWORD / SAME_PASSWORD / WEAK_PASSWORD / SESSION_MISSING, sem gravar senha nova',
    confianca: 'emulacao',
  },
  {
    id: 'AUTH-15',
    grupo: 'authService — troca de senha',
    titulo: 'Falhas do Supabase na troca de senha',
    passos: ['Supabase pede reautenticação', 'Supabase não encerra as outras sessões', 'Falha de rede'],
    esperado: 'ERROR sem trocar a senha / senha trocada com aviso sem citar os outros aparelhos / ERROR sem exceção',
    confianca: 'emulacao',
  },
];

export const caso = (id: string): Caso => {
  const c = CASOS.find((x) => x.id === id);
  if (!c) throw new Error(`Caso não catalogado: ${id}`);
  return c;
};

/** Nome do teste no Vitest = "<ID> — <título>" (o relatório casa por ID). */
export const nome = (id: string) => `${id} — ${caso(id).titulo}`;
