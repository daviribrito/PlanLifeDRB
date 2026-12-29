# Validação de testes — Supabase (ecossistema + PlanLifeDRB)

> Gerado automaticamente por `npm run validate -w supabase` em **29/12/2026, 10:28:32** a partir do resultado do Vitest. Não edite à mão.

## Resumo

| Métrica | Valor |
|---|---|
| Casos catalogados | 48 |
| Passaram | 48 |
| Falharam | 0 |
| Não executados | 0 |
| **Nota geral (média)** | **9.7 / 10.0** |

| Grupo | Casos | Nota média |
|---|---|---|
| Estrutura e permissões | 4 | 10.0 |
| Trigger de cadastro (auth.users) | 5 | 10.0 |
| RPC vincular_usuario_existente | 3 | 10.0 |
| Row Level Security | 5 | 10.0 |
| Endurecimento | 2 | 10.0 |
| Layout da tela de Início | 2 | 10.0 |
| Integridade | 3 | 10.0 |
| Endurecimento (PL-007) | 3 | 10.0 |
| Estrutura (PL-007) | 1 | 10.0 |
| Endurecimento (PL-016) | 2 | 10.0 |
| Integridade (PL-016) | 2 | 10.0 |
| Estrutura (PL-016) | 1 | 10.0 |
| authService — cadastro | 7 | 9.0 |
| authService — login | 4 | 9.0 |
| authService — robustez | 1 | 9.0 |
| authService — troca de senha | 3 | 9.0 |

## Critério de nota (0.0 a 10.0)

| Nota | Significado |
|---|---|
| **10.0** | Passou, e a regra é garantida pelo próprio PostgreSQL executando o SQL de produção (triggers, RPC, RLS, constraints, grants). |
| **9.0** | Passou, mas depende de comportamento do Supabase reproduzido localmente (respostas do GoTrue/Auth e do PostgREST). A lógica está validada; o comportamento externo deve ser reconfirmado no projeto real. |
| **0.0** | Falhou ou não executou. |

## Ambiente

- **Banco:** PGlite (PostgreSQL rodando em WebAssembly dentro do Node; versão reportada 19.0). O Supabase usa PostgreSQL 15/17. Nenhum recurso exclusivo de versões novas é usado; `ON DELETE SET NULL (coluna)` exige PG15+.
- **Emulação do Supabase** (`supabase/tests/supabase-emulation.sql`): papéis `anon`, `authenticated` e `service_role` (este com BYPASSRLS), tabela `auth.users` e as funções `auth.uid()` e `auth.jwt()`, que leem `request.jwt.claims` como no Supabase.
- **Migrações testadas:** os mesmos arquivos de `supabase/migrations/` que vão para produção, aplicados em ordem num banco limpo.
- **Contexto de execução:** `SET ROLE` + `request.jwt.claims` por transação, igual ao PostgREST.
- **authService:** testado de ponta a ponta com um cliente Supabase falso (`tests/fakeSupabase.ts`). O Auth imita o GoTrue, com os mesmos códigos de erro e a resposta "ofuscada" com `identities: []` quando a confirmação de e-mail está ligada. As chamadas `rpc()` e `from()` executam SQL real sob RLS.

## Controles negativos (prova de que os testes detectam falhas)

Executados manualmente em 29/12/2026:

| Mutação aplicada temporariamente | Testes que falharam (esperado) | Após restaurar |
|---|---|---|
| Remover a condição `allowed_apps ? 'planlifedrb'` das políticas de RLS | DB-03, DB-14 | 34/34 passaram |
| Remover o `signOut()` do login negado no `authService` | AUTH-09, AUTH-10 | 34/34 passaram |

## Casos de teste


### Estrutura e permissões

#### DB-01 — Migrações aplicam do zero sem erro

- **Passos:**
  1. Subir Postgres limpo
  2. Aplicar emulação do Supabase (papéis, auth.users, auth.uid/jwt)
  3. Aplicar todas as migrações de supabase/migrations em ordem
- **Resultado esperado:** Todas aplicadas; schemas ecossistema e planlifedrb criados com 29 tabelas no planlifedrb
- **Resultado obtido:** ✅ passou (5 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-02 — Nenhuma tabela de negócio no schema public

- **Passos:**
  1. Listar tabelas de public
  2. Listar tabelas de planlifedrb
- **Resultado esperado:** public vazio; tabelas do app só em planlifedrb
- **Resultado obtido:** ✅ passou (5 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-03 — Toda tabela do planlifedrb tem RLS + política com as duas condições

- **Passos:**
  1. Ler pg_tables.rowsecurity de cada tabela
  2. Ler pg_policies e conferir auth.uid() = user_id e allowed_apps ? planlifedrb em USING e WITH CHECK
- **Resultado esperado:** 100% das tabelas com RLS ativo; tabelas normais com política para authenticated; permissoes só com política de SELECT (ADR 0008); vault_sessions, idempotency_keys, rate_limits, api_keys e oauth_* (ADR 0010) e ai_connections (ADR 0011) sem política (REVOKE ALL — só service_role)
- **Resultado obtido:** ✅ passou (32 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-04 — GRANT USAGE e default privileges para anon/authenticated/service_role

- **Passos:**
  1. has_schema_privilege para os 3 papéis
  2. Criar tabela nova no schema e checar privilégio herdado
- **Resultado esperado:** USAGE nos 3 papéis; tabela nova já nasce com privilégios (default privileges)
- **Resultado obtido:** ✅ passou (19 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Trigger de cadastro (auth.users)

#### DB-05 — Cenário A no banco: origin_app grava allowed_apps e cria perfil

- **Passos:**
  1. Inserir em auth.users com raw_user_meta_data {origin_app: planlifedrb, nome, versao_termos, termos_aceitos}
  2. Ler raw_app_meta_data e planlifedrb.perfis
- **Resultado esperado:** allowed_apps = ["planlifedrb"], chaves existentes preservadas (provider), perfil com nome, versão e termos_aceitos_em = now()
- **Resultado obtido:** ✅ passou (13 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-06 — Usuário sem origin_app não ganha acesso a nada

- **Passos:**
  1. Inserir usuário sem origin_app (ex.: criado pelo painel)
- **Resultado esperado:** allowed_apps = [] e nenhum perfil criado
- **Resultado obtido:** ✅ passou (2 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-07 — origin_app desconhecido é rejeitado

- **Passos:**
  1. Inserir usuário com origin_app = "hacker_app"
- **Resultado esperado:** INSERT falha (APP_DESCONHECIDO); nenhum usuário criado
- **Resultado obtido:** ✅ passou (4 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-08 — Sem aceite de termos ou com versão errada o cadastro é rejeitado

- **Passos:**
  1. Inserir com termos_aceitos = false
  2. Inserir com versao_termos antiga
  3. Inserir sem nome
- **Resultado esperado:** Os três INSERTs falham (TERMOS_NAO_ACEITOS / TERMOS_VERSAO_INVALIDA / NOME_OBRIGATORIO)
- **Resultado obtido:** ✅ passou (4 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-09 — Escala: segundo sistema (estoque) usa a mesma trigger

- **Passos:**
  1. Registrar app "estoque" com estoque.perfis no contrato
  2. Cadastrar usuário com origin_app = estoque
- **Resultado esperado:** allowed_apps = ["estoque"], perfil só em estoque.perfis, nada em planlifedrb.perfis
- **Resultado obtido:** ✅ passou (3 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### RPC vincular_usuario_existente

#### DB-10 — Vincula usuário de outro sistema (LINKED)

- **Passos:**
  1. Usuário cadastrado pelo estoque
  2. Chamar planlifedrb.vincular_usuario_existente como authenticated (JWT dele)
- **Resultado esperado:** Retorna {status: LINKED}; allowed_apps = ["estoque","planlifedrb"]; perfil criado em planlifedrb.perfis
- **Resultado obtido:** ✅ passou (14 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-11 — Segunda chamada é idempotente (ALREADY_ACTIVE)

- **Passos:**
  1. Chamar a RPC duas vezes para o mesmo usuário
- **Resultado esperado:** 2ª chamada retorna ALREADY_ACTIVE; 1 perfil; planlifedrb aparece uma vez em allowed_apps
- **Resultado obtido:** ✅ passou (6 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-12 — RPC negada para anon e com versão de termos errada

- **Passos:**
  1. Chamar como anon
  2. Chamar autenticado com versão de termos antiga
- **Resultado esperado:** anon: sem permissão de execução; versão errada: TERMOS_VERSAO_INVALIDA e nada gravado
- **Resultado obtido:** ✅ passou (10 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Row Level Security

#### DB-13 — Isolamento entre usuários (select/update/delete/insert)

- **Passos:**
  1. Usuário A e B ativos no app, cada um com um evento
  2. A tenta ler, alterar e apagar o evento de B
  3. A tenta inserir linha com user_id de B
- **Resultado esperado:** A só vê o próprio; update/delete em B afetam 0 linhas; insert com user_id alheio é bloqueado
- **Resultado obtido:** ✅ passou (39 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-14 — JWT sem "planlifedrb" em allowed_apps não acessa nada

- **Passos:**
  1. Usuário com dados no app
  2. Consultar com JWT cujo allowed_apps não tem planlifedrb (ex.: token antigo antes do refresh)
- **Resultado esperado:** 0 linhas visíveis e insert bloqueado, mesmo com auth.uid() correto
- **Resultado obtido:** ✅ passou (9 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-15 — anon não lê nem grava

- **Passos:**
  1. Consultar e inserir como anon
- **Resultado esperado:** 0 linhas e insert bloqueado
- **Resultado obtido:** ✅ passou (9 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-16 — FK composta impede apontar para registro de outro usuário

- **Passos:**
  1. A tenta criar check-in (com o próprio user_id) no hábito de B
- **Resultado esperado:** Violação de chave estrangeira; nada gravado
- **Resultado obtido:** ✅ passou (10 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-17 — user_id é preenchido automaticamente com auth.uid()

- **Passos:**
  1. Inserir evento sem informar user_id
- **Resultado esperado:** Linha criada com user_id = auth.uid()
- **Resultado obtido:** ✅ passou (6 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Endurecimento

#### DB-18 — Cofre e chave de IA não podem ser escritos pelo cliente

- **Passos:**
  1. Como authenticated, tentar UPDATE em vault_config (zerar tentativas)
  2. Tentar INSERT em vault_entries e ai_settings
  3. Ler o próprio vault_config
- **Resultado esperado:** Escritas negadas (permission denied); leitura do próprio registro permitida
- **Resultado obtido:** ✅ passou (11 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-19 — Usuário não consegue se dar acesso nem forjar perfil

- **Passos:**
  1. Tentar UPDATE em auth.users.raw_app_meta_data
  2. Tentar INSERT direto em planlifedrb.perfis
  3. Tentar alterar termos_aceitos_em do próprio perfil
- **Resultado esperado:** Tudo negado; apenas nome, fuso_horario e layout_inicio são editáveis
- **Resultado obtido:** ✅ passou (5 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Layout da tela de Início

#### DB-23 — Usuário grava o próprio layout_inicio e não o de outro

- **Passos:**
  1. Usuários A e B ativos; layout_inicio começa NULL (padrão)
  2. A faz UPDATE do próprio layout_inicio para "1:A0B5C1D4"
  3. A tenta alterar o layout_inicio de B; A com JWT sem planlifedrb tenta alterar o próprio; anon tenta alterar
  4. A volta o próprio layout para NULL
- **Resultado esperado:** Update próprio aplicado; update em B e com JWT antigo afetam 0 linhas; anon sem permissão; NULL aceito
- **Resultado obtido:** ✅ passou (17 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-24 — CHECK de layout_inicio rejeita formato inválido

- **Passos:**
  1. Gravar valores válidos: "1:", "1:A0", "1:A0B5C1D4", "1:Af", 26 widgets distintos
  2. Gravar inválidos: versão 2, letra repetida, hex maiúsculo, comprimento ímpar, código minúsculo, espaço, quebra de linha, sem versão, 27 pares, vazio
- **Resultado esperado:** Válidos aceitos; todos os inválidos rejeitados pela constraint perfis_layout_inicio_formato
- **Resultado obtido:** ✅ passou (24 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Integridade

#### DB-20 — Exclusão da conta remove perfil e dados em cascata

- **Passos:**
  1. Usuário com perfil, evento, hábito e check-in
  2. DELETE em auth.users
- **Resultado esperado:** Nenhuma linha restante do usuário em planlifedrb
- **Resultado obtido:** ✅ passou (17 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-21 — Restrições de domínio (horários, valores, frequência)

- **Passos:**
  1. Evento com fim antes do início
  2. Lançamento com valor 0
  3. Hábito "dias da semana" sem dias
- **Resultado esperado:** Os três rejeitados por CHECK
- **Resultado obtido:** ✅ passou (7 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-22 — updated_at/atualizado_em atualizam sozinhos e excluir conta mantém lançamentos

- **Passos:**
  1. Atualizar evento e perfil
  2. Excluir conta financeira com lançamentos
- **Resultado esperado:** Timestamps avançam; lançamentos ficam com account_id NULL (user_id preservado)
- **Resultado obtido:** ✅ passou (33 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Endurecimento (PL-007)

#### DB-25 — vault_sessions bloqueada para authenticated (SELECT)

- **Passos:**
  1. Como authenticated, tentar SELECT em planlifedrb.vault_sessions
- **Resultado esperado:** Erro "permission denied" — REVOKE ALL impede acesso antes mesmo do RLS
- **Resultado obtido:** ✅ passou (12 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-26 — vault_sessions bloqueada para authenticated (INSERT)

- **Passos:**
  1. Como authenticated, tentar INSERT em planlifedrb.vault_sessions
- **Resultado esperado:** Erro "permission denied"
- **Resultado obtido:** ✅ passou (3 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-27 — notificacoes_geradas_em não pode ser atualizada pelo cliente

- **Passos:**
  1. Como authenticated, tentar UPDATE planlifedrb.perfis set notificacoes_geradas_em = now()
- **Resultado esperado:** Erro "permission denied for column notificacoes_geradas_em"; coluna permanece NULL
- **Resultado obtido:** ✅ passou (3 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Estrutura (PL-007)

#### DB-28 — Após PL-007: 20 tabelas em planlifedrb, todas com rowsecurity

- **Passos:**
  1. Aplicar migrações até vault_sessions inclusive (exclusive PL-016)
  2. Contar tabelas em planlifedrb e verificar rowsecurity
- **Resultado esperado:** 20 tabelas; rowsecurity = true em todas
- **Resultado obtido:** ✅ passou (2 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Endurecimento (PL-016)

#### DB-29 — idempotency_keys bloqueada para authenticated (SELECT)

- **Passos:**
  1. Como authenticated, tentar SELECT em planlifedrb.idempotency_keys
- **Resultado esperado:** Erro "permission denied" — REVOKE ALL impede acesso
- **Resultado obtido:** ✅ passou (15 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-30 — idempotency_keys bloqueada para authenticated (INSERT)

- **Passos:**
  1. Como authenticated, tentar INSERT em planlifedrb.idempotency_keys
- **Resultado esperado:** Erro "permission denied"
- **Resultado obtido:** ✅ passou (4 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Integridade (PL-016)

#### DB-31 — Exclusão do usuário apaga as idempotency_keys em cascata

- **Passos:**
  1. Inserir idempotency_key para um usuário (como service)
  2. DELETE em auth.users
- **Resultado esperado:** Nenhuma idempotency_key restante para o usuário excluído
- **Resultado obtido:** ✅ passou (14 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

#### DB-32 — status inválido em idempotency_keys é rejeitado pelo CHECK

- **Passos:**
  1. Tentar INSERT com status = 'pending' (inválido)
  2. INSERT com status = 'in_progress' (válido)
- **Resultado esperado:** Inválido: violação de CHECK; válido: aceito sem erro
- **Resultado obtido:** ✅ passou (4 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### Estrutura (PL-016)

#### DB-33 — Após PL-016, ADRs 0008/0009/0010/0011 e o Caderno Preto: 29 tabelas em planlifedrb, todas com rowsecurity

- **Passos:**
  1. Aplicar todas as migrações
  2. Contar tabelas em planlifedrb e verificar rowsecurity
- **Resultado esperado:** 29 tabelas; bool_and(rowsecurity) = true
- **Resultado obtido:** ✅ passou (2 ms)
- **Tipo de garantia:** motor PostgreSQL (SQL de produção)
- **Nota:** **10.0**

### authService — cadastro

#### AUTH-01 — Cenário A: e-mail novo (confirmação desligada)

- **Passos:**
  1. cadastrarPlanLife com e-mail novo e termos aceitos
- **Resultado esperado:** SIGNUP_OK, cenário A, sessão ativa, perfil criado e allowed_apps com planlifedrb
- **Resultado obtido:** ✅ passou (29 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-02 — Cenário A com "Confirm email" ligado (padrão do plano Free)

- **Passos:**
  1. cadastrarPlanLife com e-mail novo, Supabase exigindo confirmação
- **Resultado esperado:** SIGNUP_PENDING_CONFIRMATION, sem sessão; perfil e aceite já registrados pela trigger
- **Resultado obtido:** ✅ passou (3 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-03 — Cenário B: conta do ecossistema + senha correta → vínculo

- **Passos:**
  1. Usuário existente vindo do estoque
  2. cadastrarPlanLife com o mesmo e-mail e a mesma senha
- **Resultado esperado:** ECOSYSTEM_LINKED (ok), cenário B; RPC chamada; refreshSession; JWT novo com planlifedrb; perfil legível sob RLS
- **Resultado obtido:** ✅ passou (11 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-04 — Cenário B com "Confirm email" ligado (resposta ofuscada sem erro)

- **Passos:**
  1. Usuário existente do estoque
  2. signUp devolve usuário com identities = [] e sem erro
  3. Serviço deve detectar e seguir o vínculo
- **Resultado esperado:** ECOSYSTEM_LINKED, cenário B
- **Resultado obtido:** ✅ passou (6 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-05 — Cenário B com senha diferente

- **Passos:**
  1. Usuário existente do estoque
  2. cadastrarPlanLife com senha errada
- **Resultado esperado:** ECOSYSTEM_PASSWORD_MISMATCH com a mensagem exata da especificação; nenhuma sessão; nenhum perfil criado
- **Resultado obtido:** ✅ passou (3 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-06 — Cenário C: já ativo no PlanLifeDRB

- **Passos:**
  1. Usuário já cadastrado no PlanLifeDRB
  2. cadastrarPlanLife de novo com a senha correta
- **Resultado esperado:** ALREADY_ACTIVE com a mensagem exata; sessão encerrada; nenhum perfil duplicado
- **Resultado obtido:** ✅ passou (4 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-07 — Validações antes de chamar o Supabase

- **Passos:**
  1. Sem aceite de termos
  2. E-mail inválido
  3. Senha com menos de 8 caracteres
- **Resultado esperado:** TERMS_NOT_ACCEPTED / INVALID_INPUT / WEAK_PASSWORD sem nenhuma chamada ao Supabase
- **Resultado obtido:** ✅ passou (0 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

### authService — login

#### AUTH-08 — Login de usuário ativo

- **Passos:**
  1. Usuário cadastrado no PlanLifeDRB
  2. loginPlanLife com senha correta
- **Resultado esperado:** LOGIN_OK e sessão mantida
- **Resultado obtido:** ✅ passou (3 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-09 — Login de conta do ecossistema sem o módulo ativado

- **Passos:**
  1. Usuário só do estoque
  2. loginPlanLife com senha correta
- **Resultado esperado:** MODULE_NOT_ACTIVATED, signOut executado imediatamente (sem sessão), banner do ecossistema
- **Resultado obtido:** ✅ passou (2 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-10 — Login com allowed_apps correto mas perfil desativado

- **Passos:**
  1. Usuário ativo cujo perfil foi marcado ativo = false
  2. loginPlanLife
- **Resultado esperado:** MODULE_NOT_ACTIVATED e signOut
- **Resultado obtido:** ✅ passou (16 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-11 — Senha errada e e-mail não confirmado

- **Passos:**
  1. loginPlanLife com senha errada
  2. loginPlanLife de conta ainda não confirmada
- **Resultado esperado:** INVALID_CREDENTIALS e EMAIL_NOT_CONFIRMED, sem sessão
- **Resultado obtido:** ✅ passou (9 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

### authService — robustez

#### AUTH-12 — Falha de rede não quebra a UI

- **Passos:**
  1. Simular fetch falhando no login e no cadastro
- **Resultado esperado:** Retorna ERROR com mensagem amigável, sem exceção e sem sessão
- **Resultado obtido:** ✅ passou (1 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

### authService — troca de senha

#### AUTH-13 — Trocar senha pelo Supabase Auth (BUG-001)

- **Passos:**
  1. Usuário logado no PlanLifeDRB
  2. trocarSenhaPlanLife com a senha atual certa e uma nova
  3. Login com a senha antiga e com a nova
- **Resultado esperado:** PASSWORD_CHANGED; confere a atual, grava com updateUser e encerra as outras sessões; a antiga deixa de valer e a nova entra
- **Resultado obtido:** ✅ passou (14 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-14 — Trocar senha com dados errados

- **Passos:**
  1. Senha atual errada
  2. Nova senha igual à atual
  3. Nova senha com menos de 8 caracteres
  4. Sem sessão
- **Resultado esperado:** WRONG_CURRENT_PASSWORD / SAME_PASSWORD / WEAK_PASSWORD / SESSION_MISSING, sem gravar senha nova
- **Resultado obtido:** ✅ passou (11 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

#### AUTH-15 — Falhas do Supabase na troca de senha

- **Passos:**
  1. Supabase pede reautenticação
  2. Supabase não encerra as outras sessões
  3. Falha de rede
- **Resultado esperado:** ERROR sem trocar a senha / senha trocada com aviso sem citar os outros aparelhos / ERROR sem exceção
- **Resultado obtido:** ✅ passou (24 ms)
- **Tipo de garantia:** emulação do Supabase Auth/PostgREST
- **Nota:** **9.0**

## O que estes testes NÃO cobrem (validar no projeto Supabase real)

1. **Envio real de e-mails.** Confirmação de cadastro, redefinição de senha e o limite de envio do plano Free.
2. **Configuração "Exposed schemas".** O schema `planlifedrb` precisa estar na lista da API para o PostgREST responder; isso é feito no painel do Supabase.
3. **Dono das funções `SECURITY DEFINER` no Supabase.** Ao rodar as migrações pelo SQL Editor (papel `postgres`), as funções conseguem atualizar `auth.users`. Teste o fluxo B uma vez no projeto real.
4. **Back-end do PlanLifeDRB (Fastify).** Ele ainda usa SQLite; a portabilidade dos serviços para o Postgres é a próxima etapa.
