# Backlog — PlanLifeDRB

Dono: **CTO**. Modelo de item: `docs/time/templates/tarefa.md`.
Épico atual: **Produção em Supabase + Vercel** — ver `docs/adr/0001-arquitetura-deploy-supabase-vercel.md`,
`0002-sessoes-do-cofre-sem-memoria.md` (proposto), `0003-notificacoes-sem-scheduler.md` (proposto) e
`0004-idempotencia-e-requisicoes-unicas.md` (aceito).
Versionamento, release e feature flags: `0005-versionamento-release-e-feature-flags.md` (aceito) — versão atual
**0.1.1**, histórico em `CHANGELOG.md` (raiz). Próximo corte previsto: **0.2.0** (PL-024, PL-025, PL-026).
**Regra do ADR 0005:** toda entrega aprovada pelo QA atualiza a seção `[Não lançado]` do `CHANGELOG.md`.
Reset do Cofre e regeneração de códigos: `0006-reset-do-cofre-e-regeneracao-de-codigos.md` (aceito) — PL-027/PL-028.

**Respostas do dono (2026-12-01):** (1) reset do Cofre + novos códigos: **sim** (ADR 0006, PL-027/PL-028);
(2) recuperação da senha de login por e-mail: **na 1.0.0, pelo Supabase Auth** (ADR 0001 §10, PL-029);
(3) deploy: **Vercel ligada a repositório GitHub**, build com SHA do commit (ADR 0001 §10, ADR 0005, PL-035);
(4) `/version` e `/guide` visíveis para **qualquer usuário logado** — projeto-base de portfólio (ADR 0005 §7).
Não há perguntas abertas ao dono neste momento (PL-015 segue com a recomendação "começar zerado").

## Ordem de execução (dependências)

```
PL-010 (dono: criar projeto Supabase) ──────────────────────────────┐
PL-007 (migration vault_sessions + throttle) ─┐                     │
PL-016 (migration idempotency_keys) ──────────┤                     │
PL-006 (Database async + tx ambiente) ────────┼─► PL-017 (helper idempotent)
                                              ├─► PL-002 (JWT) ─► PL-001a (padrão + routine/vault/ai)
                                              │     + PL-018a (idempotência routine/vault, MESMO PR)
                                              │     + PL-019  (idempotência /ai/chat, logo após)
                                              │        └─► PL-001b (finance/habits/notifications)
                                              │              + PL-018b (idempotência finance/habits, MESMO PR)
                                              └─► PL-008 (Cofre sem memória, após PL-001a)
                                                  PL-003 (notificações sob demanda + limpeza de chaves, após PL-001b)
PL-035 (repositório git + GitHub) ─► PL-009
PL-009 (deploy Vercel) ◄── PL-001a/b, PL-002, PL-003, PL-008, PL-018a/b, PL-019, PL-035
PL-029 (recuperação de senha por e-mail, 1.0.0) ◄── PL-004, PL-010
PL-011 (env Vercel) ◄── PL-009, PL-010        PL-004 (LoginPage) ◄── PL-002, PL-010
PL-021 (retry do cadastro) ── junto com PL-004   PL-020 (front: Idempotency-Key + botões) ◄── PL-004, PL-018a/b, PL-019
PL-022 (QA concorrência/retry) ◄── PL-018a/b, PL-019, PL-020, PL-021
PL-012 (QA smoke em produção) ◄── tudo acima  PL-013 (docs de dev) ◄── PL-009

Trilha paralela (não bloqueia a produção, usa o SQLite atual):
PL-024 (versão/build/flags) ─► PL-025 (páginas /version e /guide)
PL-023 (layout na conta, em QA) + PL-024 (flag) ─► PL-026 (widgets móveis no Início)
PL-017/PL-020 passam a ser ligados pela flag idempotencia_obrigatoria (PL-024); PL-003 pela notificacoes_sob_demanda
PL-027 (API reset/regeneração do Cofre, sobre o SQLite atual) ─► PL-028 (front + spec)
   └─ portado junto no PL-001a/PL-008; verificador de senha via GoTrue no PL-002
Melhorias pequenas (P2, qualquer momento): PL-030, PL-031, PL-032, PL-033
```

PL-006, PL-007, PL-016 e PL-010 podem andar em paralelo. Toda tarefa passa pelo **qa** antes de "Feito".
**Regra do ADR 0004:** a idempotência entra no mesmo PR do porte de cada módulo — ninguém porta uma rota de
criação para Postgres sem o helper `idempotent()`.

## A fazer

### [PL-010] Criar e configurar o projeto Supabase (passo manual do dono)

- **Prioridade:** P0
- **Responsável:** dono do projeto (guia e conferência: dev-senior)
- **Área:** infra
- **Status:** a fazer

**Contexto** — Só o dono tem a conta. Sem o projeto criado não há `DATABASE_URL`, JWKS nem Auth para testar fim a fim. Passo a passo base em `supabase/README.md`.

**Critérios de aceite**
- [ ] Projeto criado no plano Free na região **São Paulo (sa-east-1)** (ou a decidida pelo dono — anotar aqui).
- [ ] Migrations 001, 002 e 003 aplicadas na ordem; a consulta de conferência do README retorna 19 tabelas com `rowsecurity = true` e `planlifedrb | 2026-11-28` em `ecossistema.apps`.
- [ ] `planlifedrb` adicionado em *Exposed schemas*; `ecossistema` **não** exposto.
- [ ] Auth → Email: *Confirm email* ligado, senha mínima 8. *Site URL* e *Redirect URLs* com a URL da Vercel (preencher após PL-009), incluindo a rota de redefinição de senha do PL-029.
- [ ] Template de e-mail "Reset password" em PT-BR (texto do PL-029) e limite atual de envio do SMTP padrão anotado aqui.
- [ ] Anotado (fora do repositório, em gerenciador de senhas): Project URL, anon key, senha do banco, connection string do **Transaction pooler (porta 6543)**.
- [ ] Anotado aqui qual esquema de assinatura de JWT o projeto usa (Project Settings → JWT: *signing keys* assimétricas ou segredo HS256 legado).
- [ ] Depois do primeiro cadastro do dono em produção: **desligar "Allow new users to sign up"** (substitui o `REGISTRATION=first-user`).
- [ ] Migration de PL-007 aplicada quando estiver pronta.

**Fora do escopo** — Colar senhas/chaves no repositório, no chat ou em issues. Criar a `service_role` em qualquer env da Vercel.

---

### [PL-006] Camada `Database` assíncrona para Postgres (`pg`) + harness de testes em PGlite

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer

**Contexto** — Base de todo o porte (ADR 0001 §2, §7, §8). Define o padrão que o resto do time copia.

**Critérios de aceite**
- [ ] Interface `Database` assíncrona (`get`, `all`, `run`, `transaction`, `asUser(claims, fn)`, `asService(fn)`) com duas implementações: `pg.Pool` (produção) e PGlite (testes).
- [ ] `asUser` executa `SET LOCAL ROLE authenticated` e `set_config('request.jwt.claims', ..., true)` dentro da transação; teste prova que uma query sem filtro de `user_id` sob `asUser` só enxerga linhas do próprio usuário.
- [ ] Teste prova que `asUser` **não** consegue escrever em `vault_config` / `ai_settings` (erro `42501`) e `asService` consegue.
- [ ] Pool com `max` configurável (padrão 3) e timeouts curtos; nenhuma conexão é criada no import do módulo.
- [ ] Type parsers idênticos nas duas implementações: `date` → `'YYYY-MM-DD'`, `time` → `'HH:MM'`, `timestamptz` → ISO 8601 UTC, `int8` → `number`, `numeric` → `number`. Teste unitário por tipo.
- [ ] `parseJson` aceita objeto já desserializado (jsonb) além de string.
- [ ] **Transação ambiente (ADR 0004 §6):** `transaction`/`asUser`/`asService` chamados dentro de uma transação ativa reutilizam a mesma (via `AsyncLocalStorage`), sem nova conexão nem savepoint. Teste: serviço chamado dentro de `asUser` externo faz rollback junto quando o externo falha; duas requisições concorrentes não compartilham transação.
- [ ] Método interno para executar SQL com o role da conexão dentro de uma transação `asUser` (para `idempotency_keys`); teste prova que o restante da transação continua sob `authenticated`/RLS.
- [ ] **Corridas (BUG-QA-I1, G1, H1, E1, PL-036):** "conferir e gravar sem `await` no meio" só protege no SQLite síncrono em um processo. No Postgres (e com várias instâncias) cada ponto desses precisa de trava na transação, restrição ou `UPDATE` condicional no banco. Em especial, se o modo "só o primeiro usuário" sobreviver ao porte (o ADR 0001 §3 prevê substituí-lo pela configuração do Supabase), `SELECT` + `INSERT` na mesma transação **não** basta em `READ COMMITTED`: usar `pg_advisory_xact_lock` ou equivalente, com teste concorrente.
- [ ] Error handler traduz `22P02`→404/400, `23505`→409, `23503`→404/400, `23514`→400, `42501`→404, sem vazar mensagem do Postgres.
- [ ] Harness de teste: cria PGlite, aplica `supabase/tests/supabase-emulation.sql` + **todas** as `supabase/migrations/*.sql` em ordem (lendo os arquivos, sem cópia do SQL), uma instância por arquivo de teste com limpeza entre testes.
- [ ] Helper de teste cria usuário em `auth.users` (com `origin_app`, `termos_aceitos`, `versao_termos`) e assina JWT local com `jose` (par de chaves gerado no teste).
- [ ] `apps/api/src/db/migrations.ts` e o uso de `node:sqlite` removidos ao final de PL-001b (não antes, para a suíte não ficar quebrada no meio).
- [ ] Dependências novas listadas no PR com referência ao ADR 0001: `pg`, `@types/pg`, `jose`, `@electric-sql/pglite` (dev).

**Fora do escopo** — Portar os serviços de negócio (PL-001). ORM/query builder.

---

### [PL-007] Migration: `vault_sessions` + throttle de notificações

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** supabase
- **Status:** a fazer

**Contexto** — ADR 0002 e 0003 precisam de estado persistido que hoje vive em memória.

**Critérios de aceite**
- [ ] Nova migration `supabase/migrations/2026120100000x_vault_sessions.sql` (sem editar as já publicadas).
- [ ] Tabela `planlifedrb.vault_sessions` conforme ADR 0002 (`user_id` PK → `auth.users` on delete cascade, `token_hash`, `dek_enc`, `expires_at`, `created_at`), com RLS habilitado e política `_owner` igual às demais.
- [ ] `revoke all` em `vault_sessions` de `anon` e `authenticated` (nem `select`).
- [ ] Coluna `planlifedrb.perfis.notificacoes_geradas_em timestamptz` (nullable); `authenticated` continua só com `update (nome, fuso_horario)`.
- [ ] Testes PGlite novos: `authenticated` não lê nem escreve `vault_sessions`; não altera `notificacoes_geradas_em`; a consulta de conferência passa a retornar 20 tabelas todas com RLS.
- [ ] `supabase/README.md` atualizado (arquivo novo na lista e contagem de tabelas) e `TESTVALIDATIONS.md` regenerado.

**Fora do escopo** — Lógica da API que usa as colunas (PL-008, PL-003).

---

### [PL-002] Autenticação da API via JWT do Supabase (e desmontar a auth própria)

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-006

**Contexto** — ADR 0001 §3. A API deixa de emitir sessões; o Supabase Auth é a única fonte de identidade.

**Critérios de aceite**
- [ ] Hook `requireAuth` valida o Bearer com `jose`: assinatura (JWKS de `SUPABASE_URL` ou `SUPABASE_JWT_SECRET` se configurado), `exp`, `iss`, `aud = authenticated`, `role = authenticated`, `sub` uuid.
- [ ] Token sem `planlifedrb` em `app_metadata.allowed_apps` → **403 `APP_NOT_LINKED`**; ausente/inválido/expirado → 401. Um teste para cada caso (inclusive assinatura de outra chave e `alg: none`).
- [ ] `req.user` = `{ id: sub, email, name, timezone }` com `name`/`timezone` vindos de `planlifedrb.perfis`; usuário sem perfil → 403.
- [ ] As claims verificadas são repassadas a `db.asUser` em toda rota privada.
- [ ] Removidos: rotas `register`, `login`, `logout`, `change-password`; `AuthService.createSession`, rate limit em memória; config `REGISTRATION`, `SESSION_TTL_DAYS`; tabelas `users`/`sessions` deixam de ser usadas.
- [ ] Mantidos com o mesmo contrato de resposta: `GET /api/auth/me` e `PATCH /api/auth/me` (`name`, `timezone` → `perfis.nome`, `perfis.fuso_horario`, Zod igual ou mais restrito que o `CHECK` do banco).
- [ ] `homeLayout` (PL-023) mapeado para `perfis.layout_inicio` no `GET`/`PATCH /api/auth/me` (hoje em `users.home_layout` no SQLite); validação continua em `lib/home-layout.ts`.
- [ ] `userTimezone()` lê `perfis.fuso_horario`; `listUsers()` lê `perfis where ativo`.
- [ ] Nenhum token aparece em log (teste ou verificação do `redact`).
- [ ] `LoginPasswordVerifier` (ADR 0006 §1) ganha a implementação Supabase: GoTrue `grant_type=password` com a anon key e o e-mail do JWT, exige `user.id === sub`, revoga a sessão criada (`logout?scope=local`), sem transação aberta; testes com fetch fake (senha certa, errada, `sub` diferente, GoTrue fora do ar → 502 sem apagar nada). A implementação SQLite sai junto com `users.password_hash`.
- [ ] `POST /vault/setup` compara a palavra mestre com `users.password_hash`, que deixa de existir. Decidir com o CTO como manter a regra **sem** enviar a palavra mestre ao GoTrue (ex.: pedir a senha de login no setup, verificá-la e comparar os dois textos na API) e sem reabrir o PL-036.

**Fora do escopo** — Telas de login/cadastro (PL-004). Revogação imediata de token.

---

### [PL-001a] Portar serviços para Postgres — padrão + Rotina, Cofre, IA e Dashboard

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-006, PL-002

**Contexto** — ADR 0001 §2 e §9. Serviços ficam `async`; SQL reescrito para Postgres. O dev-senior faz os módulos mais críticos e deixa o padrão documentado para o PL-001b.

**Critérios de aceite**
- [ ] `routine`, `vault`, `ai` (service, agent, tools) e `dashboard` usam a nova `Database`, todos os métodos `async`, sem `?`/`@nome`, `INSERT OR`, `rowid`, `COLLATE NOCASE`.
- [ ] Tabelas-filhas (`event_exceptions`, `event_completions`, `ai_messages`) gravam `user_id` explicitamente.
- [ ] `jsonb` (`meta`, `recurrence`, `kdf`, `actions`) gravado com `JSON.stringify` explícito; `weekdays` como array.
- [ ] Booleanos tratados como `boolean` (sem `=== 1` / `= 0`).
- [ ] Params de rota com id usam `z.string().uuid()`; id malformado → 404/400, nunca 500 (teste).
- [ ] Zod de entrada igual ou mais restrito que os `CHECK` do banco (título ≤ 200, `end_time > start_time`, `reminder_minutes ≤ 10080`, `temperature 0..2`); violação → 400 (teste por constraint).
- [ ] **Fluxo da IA não mantém transação aberta durante a chamada ao provedor** (teste com fetch fake lento verificando que nenhuma transação está ativa durante o fetch).
- [ ] Cofre: escritas em `vault_*` e `ai_settings` via `asService` com filtro explícito por `user_id`; teste de isolamento entre dois usuários.
- [ ] Segredos do Cofre nunca vão para a IA nem para log (testes atuais mantidos e verdes).
- [ ] Reset e regeneração de códigos (PL-027, se já entregue) portados: efeitos numa transação `asService` com `where user_id`, incluindo `delete` em `idempotency_keys` (`route = 'POST /vault/entries'`); testes do PL-027 verdes sobre PGlite, inclusive isolamento entre dois usuários.
- [ ] Testes dos módulos portados verdes rodando sobre PGlite + migrations reais.
- [ ] Nota curta de padrão para o júnior no handoff (exemplo de service portado + checklist de conversão), **incluindo o uso do helper `idempotent()` em rota de criação** (PL-018a é entregue no mesmo PR).

**Fora do escopo** — Sessão do Cofre sem memória (PL-008; até lá o `VaultSessionStore` em memória continua só para os testes passarem).

---

### [PL-001b] Portar serviços para Postgres — Finanças, Hábitos, Notificações

- **Prioridade:** P0
- **Responsável:** dev-junior (revisão obrigatória: dev-senior)
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-001a

**Contexto** — Mesmo padrão do PL-001a, módulos com menos risco.

**Critérios de aceite**
- [ ] `finance`, `habits`, `notifications` portados seguindo o checklist do PL-001a.
- [ ] `goal_contributions` e `habit_checkins` gravam `user_id`.
- [ ] `COUNT`/`SUM` retornam `number` (cast `::int` ou parser); relatórios financeiros batem com os valores esperados dos testes atuais.
- [ ] `INSERT OR IGNORE` de notificações → `ON CONFLICT (user_id, dedupe_key) DO NOTHING`; ordenação sem `rowid`.
- [ ] Buscas textuais que dependiam de `LIKE` case-insensitive usam `ILIKE`.
- [ ] Suíte inteira da API verde (alvo: os 100 testes atuais, adaptados) e `npm run typecheck` limpo.
- [ ] `node:sqlite` e `apps/api/src/db/migrations.ts` removidos; `DB_PATH` some do config.
- [ ] PL-018b (idempotência de finanças/hábitos) entregue no mesmo PR.
- [ ] **Consultas consolidadas no porte** (sugestão da revisão da 0.1.1): o fluxo de caixa (`/finance/reports/cashflow`) sai em **uma** consulta agregada por mês (`date_trunc` + `sum ... filter`), não uma por mês; estatísticas/lista de hábitos buscam os check-ins de todos os hábitos do intervalo numa consulta só (sem N+1). Testes comparam o resultado com os valores atuais e contam as queries (ou o número de round-trips) no caso de 12 meses / 10 hábitos.

**Fora do escopo** — Mudar regra de negócio; scheduler (PL-003).

---

### [PL-008] Sessões do Cofre persistidas e cifradas (sem memória)

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-007, PL-001a (e ADR 0002 aceito)

**Contexto** — ADR 0002. Em serverless, a DEK em `Map` some entre requests.

**Critérios de aceite**
- [ ] `VaultSessionStore` reimplementado sobre `vault_sessions` conforme ADR 0002 (chave = HMAC(subKey(APP_SECRET), token); AAD com `user_id`).
- [ ] Teste: unlock numa instância de `buildApp` e uso do `X-Vault-Token` em **outra** instância (mesmo banco, mesmo `APP_SECRET`) funciona.
- [ ] Teste: com `APP_SECRET` diferente, o mesmo token não abre; com token adulterado, não abre (401/423 conforme contrato atual).
- [ ] Teste: expiração deslizante (clock fake) e expiração após `VAULT_SESSION_MINUTES` sem uso.
- [ ] Teste: trancar, trocar senha mestre e novo unlock invalidam a sessão anterior (uma por usuário).
- [ ] Banco nunca contém a DEK em claro (teste lê a linha e confirma que `dek_enc` não contém os bytes da DEK).
- [ ] Buffer da DEK zerado após o uso no request.
- [ ] Reset do Cofre (ADR 0006) apaga a linha de `vault_sessions` na mesma transação dos `vault_*` (teste: token antigo → 423 após o reset, em outra instância de `buildApp`); regenerar códigos mantém a sessão (teste).

**Fora do escopo** — Mudar senha mestre/2FA/códigos de recuperação (o reset e a regeneração são o PL-027).

---

### [PL-016] Migration: `planlifedrb.idempotency_keys`

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** supabase
- **Status:** a fazer

**Contexto** — ADR 0004 §2. Pode ir no mesmo PR do PL-007, em arquivo de migration próprio.

**Critérios de aceite**
- [ ] Nova migration `supabase/migrations/2026120100000x_idempotency_keys.sql` (sem editar as publicadas) com as colunas do ADR 0004 §2, PK `(user_id, key)`, FK `user_id → auth.users on delete cascade`, `check` de `status` e índice em `created_at` (para a limpeza).
- [ ] RLS habilitado, **nenhuma** política para `authenticated`, `revoke all` de `anon` e `authenticated`.
- [ ] Testes PGlite: `authenticated` não lê, não insere, não atualiza; apagar o usuário apaga as chaves; `status` inválido é recusado; consulta de conferência passa a contar a tabela nova com RLS.
- [ ] `supabase/README.md` (lista de arquivos e contagem de tabelas) e `TESTVALIDATIONS.md` atualizados.

**Fora do escopo** — Lógica da API (PL-017).

---

### [PL-017] Helper `idempotent()` na API (HMAC, replay, 422, concorrência)

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-006, PL-016

**Contexto** — ADR 0004 §1, §3, §5. Define o padrão que o PL-018a/b copiam.

**Critérios de aceite**
- [ ] `idempotent(req, reply, { route, storeResponse? }, fn)` abre uma transação `asUser`, reserva a chave com `insert ... on conflict do nothing returning`, executa `fn` na **mesma** transação (transação ambiente do PL-006) e grava `completed` + `status_code` + `response` + `resource_id` antes do commit.
- [ ] Header ausente ou não-UUID → 400 `IDEMPOTENCY_KEY_REQUIRED` (teste).
- [ ] Mesma chave, mesmo corpo → mesmo status e corpo, header `Idempotency-Replayed: true`, e **nenhuma** linha nova no banco (teste conta linhas).
- [ ] Mesma chave com corpo diferente **ou** rota diferente → 422 `IDEMPOTENCY_KEY_REUSED` (teste para cada caso).
- [ ] Mesma chave usada por **outro usuário** → executa normalmente (escopo por usuário; teste).
- [ ] Erro em `fn` (ex.: 400 do Zod) → rollback, nenhuma linha em `idempotency_keys`; retry com corpo corrigido e mesma chave executa (teste).
- [ ] Concorrência: duas requisições simultâneas com a mesma chave (duas conexões reais no teste) resultam em **um** recurso criado e duas respostas iguais (teste).
- [ ] `request_hash` = HMAC-SHA256 com subchave de `APP_SECRET` sobre rota + JSON canônico (chaves ordenadas); teste confirma que o hash muda com `APP_SECRET` diferente e que não é o SHA-256 puro do corpo.
- [ ] `storeResponse: false` grava só `resource_id` (modo Cofre); teste garante `response is null`.
- [ ] Header `Idempotency-Key` adicionado ao `allowedHeaders` do CORS de dev e `Idempotency-Replayed` ao `exposedHeaders`.
- [ ] Helper de teste (`withKey()`/`authedPost`) que gera a chave, para os testes de rota não repetirem boilerplate.

**Fora do escopo** — `/ai/chat` (PL-019); ligar nas rotas (PL-018a/b).

---

### [PL-018a] Idempotência nas rotas de criação de Rotina e Cofre (mesmo PR do PL-001a)

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-017 (executar dentro do PL-001a)

**Critérios de aceite**
- [ ] `POST /routine/events` e `POST /routine/plans/study` usam `idempotent()`; teste: repetir com a mesma chave não cria evento novo (para `plans/study`, a contagem de eventos gerados não muda).
- [ ] `POST /vault/entries` usa `idempotent()` com `storeResponse: false`; o replay relê a entrada mascarada via `getEntry` e **não** contém `generatedPassword` (teste).
- [ ] Teste: nenhuma coluna de `idempotency_keys` contém a senha nem o corpo do Cofre em claro (busca pelo valor da senha na linha).
- [ ] Replay do Cofre sem `X-Vault-Token` válido → 423/401 conforme contrato atual (não vaza a entrada).
- [ ] Rotas da lista do ADR 0004 §1 deste módulo sem a chave → 400 (teste por rota).

---

### [PL-018b] Idempotência nas rotas de criação de Finanças e Hábitos (mesmo PR do PL-001b)

- **Prioridade:** P0
- **Responsável:** dev-junior (revisão obrigatória: dev-senior)
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-017, PL-018a (padrão), executar dentro do PL-001b

**Critérios de aceite**
- [ ] `POST /finance/accounts`, `/finance/transactions`, `/finance/goals`, `/finance/goals/:id/contributions` e `POST /habits` usam `idempotent()` seguindo o exemplo do PL-018a.
- [ ] Um teste de replay por rota (mesma chave → mesma resposta, contagem de linhas inalterada) e um de 400 sem chave.
- [ ] Saldo de conta/meta não muda no replay de transação/aporte (teste compara saldo antes e depois).
- [ ] `POST /finance/budgets/copy`: confirmado no porte que é upsert por `(user_id, month, category)`; se não for, entra no helper. Decisão anotada no PR.

---

### [PL-019] Idempotência do `POST /ai/chat` (reserva com lease + ações parciais)

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-017, PL-001a (executar logo após o porte do módulo `ai`)

**Contexto** — ADR 0004 §4. O LLM roda fora de transação e as tools escrevem entre chamadas; o objetivo é "no máximo uma vez" e, se interrompido, mostrar exatamente o que foi feito.

**Critérios de aceite**
- [ ] Reserva em transação curta com `status='in_progress'` e `locked_until = now() + AI_IDEMPOTENCY_LEASE` (config, padrão `maxDuration` + 30 s).
- [ ] Cada tool com `mutates: true` grava a escrita do serviço **e** o append em `partial_actions` na mesma transação (teste: forçar erro após a escrita e confirmar que nenhum dos dois persistiu).
- [ ] Conclusão grava `ai_messages` + conversa + chave `completed` numa transação; replay devolve a mesma resposta sem chamar o provedor (teste com provedor fake que conta chamadas = 1).
- [ ] Mesma chave durante o processamento (provedor fake lento) → 409 `IDEMPOTENCY_IN_PROGRESS`, e nenhuma tool executada em dobro (teste).
- [ ] Lease vencido (clock fake) com linha `in_progress` → 409 `IDEMPOTENCY_INTERRUPTED` com `partial_actions`; provedor **não** é chamado de novo (teste simula "processo morto": reserva + 1 tool, sem conclusão).
- [ ] Erro do provedor sem ação mutante → reserva apagada, retry com a mesma chave executa (teste). Com ação mutante já feita → `interrupted`, 502 com `partial_actions`, retry → 409 `INTERRUPTED` (teste).
- [ ] Nenhuma transação aberta durante o fetch ao provedor (teste do PL-001a continua verde).
- [ ] Corpo com chave diferente de mensagem → 422 (herdado do helper; teste).

**Fora do escopo** — Reexecutar automaticamente uma mensagem interrompida.

---

### [PL-020] Front: `Idempotency-Key` no client, retry seguro e botões travados

- **Prioridade:** P0 (o header é obrigatório no servidor; sem isto o deploy quebra as criações)
- **Responsável:** dev-junior (revisão dev-senior) + designer-ux-ui (estados do chat e dos formulários)
- **Área:** web
- **Status:** a fazer
- **Depende de:** PL-004 (mesmo arquivo `client.ts`), PL-018a/b, PL-019

**Critérios de aceite**
- [ ] `api()` aceita `idempotencyKey` e envia `Idempotency-Key`; todas as chamadas às rotas da lista do ADR 0004 §1 passam a chave (verificação por busca no código + teste/roteiro).
- [ ] Chave gerada com `crypto.randomUUID()` **uma vez por intenção** (abrir formulário / enviar mensagem), reutilizada em retry, descartada no sucesso, ao fechar o formulário ou ao editar o conteúdo.
- [ ] Mutações com chave fazem 1 retry automático em `status === 0`; mutações sem chave continuam sem retry.
- [ ] Botões de envio (formulários de criação e chat) desabilitados com indicador de carregamento enquanto a mutação está pendente; Enter repetido não dispara segundo envio.
- [ ] Chat: 409 `IDEMPOTENCY_IN_PROGRESS` → estado "processando" e nova tentativa automática com a mesma chave (até ~3 vezes, intervalo crescente); 409 `IDEMPOTENCY_INTERRUPTED`/502 com `partial_actions` → estado "interrompido" listando as ações executadas e liberando nova mensagem (nova chave). Textos e visual conforme spec do designer em `docs/design/`.
- [ ] `DELETE` que retorna 404 numa repetição após falha de rede é tratado como sucesso (lista atualizada, sem toast de erro).
- [ ] Roteiro de QA manual: DevTools offline/throttling em criação de transação, evento, entrada do Cofre e mensagem da IA.

**Fora do escopo** — Fila offline/sincronização posterior.

---

### [PL-021] Cadastro: retry após resposta perdida vira login (não "já está ativo")

- **Prioridade:** P1
- **Responsável:** dev-junior (revisão obrigatória: dev-senior — é fluxo de auth)
- **Área:** web
- **Status:** a fazer
- **Depende de:** — (executar junto com PL-004, que mexe no mesmo arquivo)

**Contexto** — ADR 0004 §9. `apps/web/src/services/authService.ts`, ramo `status === 'ALREADY_ACTIVE'` faz `dropSession` mesmo com a senha já conferida.

**Critérios de aceite**
- [ ] Em `cadastrarPlanLife`, se `signInWithPassword` deu certo e a RPC devolve `ALREADY_ACTIVE`: mantém a sessão e retorna `LOGIN_OK` (`scenario: 'C'`, `session`, `user`), **sem** `dropSession`, desde que o usuário tenha `planlifedrb` em `allowed_apps`; se não tiver, um `refreshSession`; persistindo, `ERROR` + `dropSession`.
- [ ] Caso "RPC vinculou e `refreshSession` falhou": retry seguinte cai no item acima e resulta em `LOGIN_OK` (teste).
- [ ] Senha errada continua `ECOSYSTEM_PASSWORD_MISMATCH`; `EMAIL_NOT_CONFIRMED` continua igual (teste).
- [ ] Testes vitest no `apps/web` com cliente Supabase fake injetado em `createAuthService` (primeiro teste do front: adicionar `vitest` como devDependency do web e o script `test`, justificado por este ADR).
- [ ] `ALREADY_ACTIVE` continua existindo para o caso sem sessão (não usado neste ramo) — ou removido se ficar sem uso, com o `BANNER_CODES` ajustado.

**Fora do escopo** — Mudar o fluxo de vínculo do cenário B; recuperação de senha.

---

### [PL-022] QA: concorrência e retry de ponta a ponta

- **Prioridade:** P1
- **Responsável:** qa
- **Área:** api + web
- **Status:** a fazer
- **Depende de:** PL-018a, PL-018b, PL-019, PL-020, PL-021

**Critérios de aceite**
- [ ] Conferir que cada rota da lista do ADR 0004 §1 tem teste de replay, de 422 e de 400 sem chave; faltando, escrever.
- [ ] Teste de carga leve: 10 requisições simultâneas com a mesma chave em `POST /finance/transactions` → 1 transação, 10 respostas iguais.
- [ ] Cenário "função morta" do `/ai/chat` reproduzido em teste e no front (estado "interrompido" correto).
- [ ] Roteiro manual do PL-020 executado em navegador com rede lenta/offline; cadastro com resposta perdida (PL-021) validado com *Confirm email* desligado num projeto de dev.
- [ ] Resultado registrado; bugs em `docs/bugs/`.

---

### [PL-003] Notificações sem `setInterval`: geração sob demanda + Vercel Cron diário

- **Prioridade:** P1
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer
- **Depende de:** PL-001b, PL-007 (e ADR 0003 aceito)

**Contexto** — ADR 0003. Não há processo contínuo na Vercel; o front já faz polling a cada 30 s.

**Critérios de aceite**
- [ ] `GET /notifications/count`, `GET /notifications` e `GET /dashboard` chamam `generate(userId)` com throttle de `NOTIFICATION_INTERVAL_SECONDS` usando `perfis.notificacoes_geradas_em` (update condicional com `returning`).
- [ ] Teste: duas chamadas dentro do intervalo geram uma vez; após o intervalo (clock fake) gera de novo; chamadas concorrentes não duplicam.
- [ ] `POST /api/cron/daily` (ou `GET`, conforme o Vercel Cron) protegido por `Authorization: Bearer ${CRON_SECRET}` com comparação em tempo constante; sem/errado → 401 (teste). Faz `prune()`, apaga `vault_sessions` expiradas e apaga `idempotency_keys` com `created_at` há mais de 24 h (ADR 0004 §7; teste com clock fake: linha de 25 h some, de 23 h fica).
- [ ] `startScheduler` não é mais chamado em produção; `START_SCHEDULER` removido ou ignorado.
- [ ] Antes de entregar: confirmar na documentação atual da Vercel o limite de cron no Hobby e registrar no ADR 0003.

**Fora do escopo** — Push/e-mail; `pg_cron`.

---

### [PL-009] Deploy na Vercel (função da API + front estático)

- **Prioridade:** P0
- **Responsável:** dev-senior
- **Área:** infra
- **Status:** a fazer
- **Depende de:** PL-001a, PL-001b, PL-002, PL-003, PL-008, PL-018a, PL-018b, PL-019, PL-035

**Contexto** — ADR 0001 §1, §6 e §10 (projeto Vercel ligado ao repositório GitHub).

**Critérios de aceite**
- [ ] `api/index.ts` na raiz reaproveita `buildApp()` (instância cacheada por módulo) e encaminha o request ao Fastify.
- [ ] `vercel.json`: build do web, output `apps/web/dist`, rewrite `/api/(.*)` → função, fallback SPA, `maxDuration` explícito (verificar o máximo do Hobby), região igual à do Supabase, cron diário de PL-003.
- [ ] `engines.node` definido na raiz compatível com o runtime da Vercel.
- [ ] `loadConfig` falha no boot se `APP_SECRET` (≥ 32 bytes), `DATABASE_URL` ou `SUPABASE_URL` faltarem em produção (`VERCEL=1` ou `NODE_ENV=production`); nunca grava arquivo em produção (teste).
- [ ] Logger com `redact` de `authorization`, `x-vault-token`, `cookie`.
- [ ] Headers de segurança atuais mantidos; CORS só ativo se `CORS_ORIGIN` definido (dev).
- [ ] `GET /api/health` responde em produção e confirma conexão com o banco (sem expor detalhes).
- [ ] Preview deployments **não** usam o banco de produção: variáveis sensíveis cadastradas só no ambiente Production.
- [ ] Projeto da Vercel ligado ao repositório GitHub (PL-035): push no branch principal publica produção; `/version` mostra o build com os 7 primeiros caracteres do SHA do commit (ADR 0005 §2) e canal `beta`/`estável` em produção, `preview` nos previews.

**Fora do escopo** — Domínio próprio; CI além do build da Vercel.

---

### [PL-011] Variáveis de ambiente (Vercel + `.env.example`)

- **Prioridade:** P0
- **Responsável:** dev-junior (documentação) + dono do projeto (cadastro no painel da Vercel)
- **Área:** infra
- **Status:** a fazer
- **Depende de:** PL-009, PL-010

**Contexto** — ADR 0001 §6. Segredos só no painel da Vercel.

**Critérios de aceite**
- [ ] `.env.example` da raiz atualizado: entram `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET` (opcional, comentado), `APP_SECRET` (obrigatório em prod), `CRON_SECRET`; saem `DB_PATH`, `REGISTRATION`, `SESSION_TTL_DAYS`, `HOST`/`PORT` como opcionais de dev.
- [ ] `apps/web/.env.example`: `VITE_API_URL` vazio em produção (mesma origem), comentário explicando.
- [ ] Dono cadastra na Vercel (Production): `DATABASE_URL`, `APP_SECRET`, `CRON_SECRET` como *Sensitive*; `SUPABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e os `VAULT_*` normais.
- [ ] `APP_SECRET` e `CRON_SECRET` gerados com 48 bytes aleatórios e guardados também no gerenciador de senhas do dono (perder o `APP_SECRET` invalida chaves de IA salvas).
- [ ] Confirmado que a `service_role` key **não** está em nenhuma variável da Vercel.

**Fora do escopo** — Valores reais em qualquer arquivo do repositório.

---

### [PL-004] Ligar Login/Cadastro ao Supabase (`authService.ts`) e o client da API ao token do Supabase

- **Prioridade:** P1
- **Responsável:** dev-junior (revisão dev-senior; estados de tela com designer-ux-ui)
- **Área:** web
- **Status:** a fazer
- **Depende de:** PL-002, PL-010

**Contexto** — A API passa a aceitar só o JWT do Supabase (PL-002). O front precisa obter o token da sessão do Supabase.

**Critérios de aceite**
- [ ] LoginPage usa `loginPlanLife`; cadastro usa `cadastrarPlanLife` com aceite de termos e exibição do `ECOSYSTEM_NOTICE` (cenários A, B e C do `authService`).
- [ ] Estado "confirme seu e-mail" (`SIGNUP_PENDING_CONFIRMATION`) e erro de credenciais com mensagens em PT-BR (spec do designer em `docs/design/`).
- [ ] `apps/web/src/api/client.ts` envia `Authorization: Bearer <access_token da sessão Supabase>` (lido de `supabase.auth.getSession()`, com refresh automático); remove o token próprio do `localStorage`.
- [ ] Resposta 401 da API → tenta `refreshSession()` uma vez; persistindo, desloga e volta ao login. 403 `APP_NOT_LINKED` → fluxo de vínculo (`vincular_usuario_existente` + `refreshSession`).
- [ ] Logout chama `logoutPlanLife` e limpa o token do Cofre em memória.
- [ ] Testes do front (se existirem) ou roteiro de QA manual cobrindo login, cadastro, logout, token expirado.

**Fora do escopo** — Recuperação de senha por e-mail (PL-029, na 1.0.0); redesign da tela.

---

### [PL-012] Smoke test de produção

- **Prioridade:** P0
- **Responsável:** qa
- **Área:** infra
- **Status:** a fazer
- **Depende de:** PL-009, PL-011, PL-004, PL-020, PL-022

**Critérios de aceite**
- [ ] Cadastro + confirmação de e-mail + login na URL da Vercel; perfil criado em `planlifedrb.perfis`.
- [ ] CRUD básico em Rotina, Hábitos e Finanças persiste após recarregar (e após novo deploy).
- [ ] Cofre: configurar senha mestre + 2FA, abrir, criar entrada, trancar, reabrir; sessão sobrevive a requests em sequência (instâncias diferentes) e expira após o TTL.
- [ ] IA: salvar chave, conversar; chave não aparece em resposta nem em log da Vercel.
- [ ] Notificações aparecem com o app aberto; cron diário executa (log da Vercel) e rejeita chamada sem `CRON_SECRET`.
- [ ] Segundo usuário de teste não vê dados do primeiro (API e PostgREST direto com a anon key).
- [ ] Após desligar *Allow new users to sign up*, cadastro novo é recusado.
- [ ] Idempotência em produção: com a rede do navegador em modo offline logo após enviar (DevTools), criar transação e mandar mensagem à IA que cria evento; ao reenviar, nada é duplicado.
- [ ] Resultado registrado; bugs em `docs/bugs/`.

---

### [PL-013] Atualizar fluxo de desenvolvimento local e documentação

- **Prioridade:** P1
- **Responsável:** dev-junior
- **Área:** infra
- **Status:** a fazer
- **Depende de:** PL-009

**Critérios de aceite**
- [ ] `dev.ps1`, `README.md` e `CLAUDE.md` (seção Estrutura/Comandos) refletem: API sobre Postgres, testes em PGlite, Auth via Supabase, como apontar o dev local para o projeto Supabase de dev (conforme decisão do dono).
- [ ] `supabase/README.md` "Próxima etapa" marcada como concluída/atualizada.

---

### [PL-035] Repositório git + GitHub (pré-requisito do deploy)

- **Prioridade:** P0
- **Responsável:** dono do projeto (criar o repositório no GitHub e o projeto na Vercel) + dev-senior (preparar o repositório)
- **Área:** infra
- **Status:** a fazer

**Contexto** — ADR 0001 §10 / ADR 0005 §2: a Vercel será ligada a um repositório GitHub e o build usa o SHA do commit. A pasta ainda não é repositório git.

**Critérios de aceite**
- [ ] `git init` na raiz com `.gitignore` cobrindo: `node_modules/`, `.tools/`, `data/`, `.env` e `.env.*` (exceto `*.env.example`), `build-info.json`, `apps/web/dist/`, `supabase/.temp` (se existir), arquivos de chave locais (`*.key`).
- [ ] Antes do primeiro commit, varredura confirma que nenhum segredo entra (busca por `APP_SECRET`, `sk-`, `AIza`, `postgres://`, `data/app-secret.key`); resultado anotado no handoff.
- [ ] Repositório criado pelo dono (privado ou público — decisão dele; se público, rever `docs/produto/version.md` e ADRs: nada sensível, já é regra) e primeiro push do branch principal.
- [ ] Projeto da Vercel importado do repositório (passo do dono); o build local continua funcionando sem git (hash de conteúdo, ADR 0005 §2).
- [ ] `CLAUDE.md` e `README.md` mencionam o repositório e o fluxo branch → preview → produção (PL-013 pode absorver).

**Fora do escopo** — CI além do build da Vercel; proteção de branch (dono decide depois).

---

### [PL-027] API: reset do Cofre e regeneração dos códigos de recuperação

- **Prioridade:** P1
- **Responsável:** dev-senior (segurança do Cofre) · validação: qa
- **Área:** api
- **Status:** feito (aprovado no QA em 2026-12-02)
- **Depende de:** — (implementar sobre o SQLite atual; o porte entra no PL-001a/PL-008 e o verificador Supabase no PL-002)

**Contexto** — ADR 0006. Hoje quem esquece a palavra mestre fica preso a um Cofre que não abre, e não há como emitir novos códigos de recuperação. Decisão do dono em 2026-12-01.

**Critérios de aceite — `POST /api/vault/reset` (acesso: login; Cofre pode estar trancado)**
- [ ] Zod `.strict()`: `{ loginPassword: z.string().min(1).max(1024), confirmation: z.literal('APAGAR COFRE') }`. Frase errada/ausente ou campo extra → 400 (teste por caso).
- [ ] Senha de login verificada pela porta `LoginPasswordVerifier` (implementação SQLite com `verifyPassword` sobre `users.password_hash`; fake injetável nos testes). Errada → 401 `INVALID_LOGIN_PASSWORD` e **nada** é apagado (teste conta linhas).
- [ ] Erro de senha incrementa `vault_config.failed_attempts`; no limite (`VAULT_MAX_ATTEMPTS`) grava `locked_until`; com bloqueio ativo, reset → 423 `VAULT_TEMP_LOCKED` mesmo com a senha certa (teste com clock fake, inclusive liberação após `VAULT_LOCK_MINUTES`).
- [ ] Sucesso apaga, numa única transação e só do usuário: `vault_entries`, `vault_recovery_codes`, `vault_config` e os avisos `vault_expired`/`vault_expiring`; revoga a sessão do Cofre (`revokeUser`). Teste com **dois usuários**: o Cofre do outro continua intacto e abrindo.
- [ ] Falha no meio (erro forçado após o primeiro `delete`) → rollback completo (teste).
- [ ] Grava um aviso `vault_security` (severidade `warning`, link `/vault`, `dedupe_key` `vault-reset:<ISO>`) com o texto "Seu Cofre foi apagado. Configure uma nova palavra mestre para voltar a usar." (teste lê o aviso).
- [ ] Resposta 200 = corpo de `GET /vault/status` com `configured: false`, `unlocked: false`, `recoveryCodesLeft: 0`.
- [ ] Idempotente: segunda chamada com senha certa e Cofre já vazio → 200 com o mesmo corpo e **sem** novo aviso (teste). Sem `Idempotency-Key`; a rota **não** entra na lista do ADR 0004 §1.
- [ ] Sessões abertas: o `X-Vault-Token` emitido antes do reset passa a receber 423 `VAULT_LOCKED` em `GET /vault/entries` (teste); a sessão de login continua válida (teste `GET /auth/me` → 200).
- [ ] Depois do reset, `setup` → `setup/confirm` → `unlock` funcionam do zero e o segredo TOTP é **diferente** do anterior (teste).

**Critérios de aceite — `POST /api/vault/recovery-codes` (acesso: Cofre)**
- [ ] Exige `X-Vault-Token` válido (sem ele → 423 `VAULT_LOCKED`, teste) **e** corpo Zod `.strict()`: `{ masterPassword: z.string().min(1).max(512), totpCode?: /^\d{6}$/, recoveryCode?: z.string().min(8).max(64) }` com `refine` de **exatamente um** dos dois códigos (400 com nenhum ou os dois, teste).
- [ ] Palavra mestre errada, TOTP inválido, TOTP já usado (`step <= last_totp_step`) ou código de recuperação já usado → 401, contam no limite de tentativas e bloqueiam como o unlock (teste por caso; o TOTP aceito atualiza `last_totp_step`).
- [ ] Sucesso, numa transação: apaga **todos** os códigos do usuário (usados e não usados), insere 8 novos no formato atual (`XXXXX-XXXXX-...`) com o mesmo hash; resposta 200 `{ recoveryCodes: string[8], recoveryCodesLeft: 8 }`. Geração extraída para `issueRecoveryCodes()`, usada também pelo `confirmSetup` (testes atuais do setup continuam verdes).
- [ ] Teste: um código antigo **não** destranca mais; um novo destranca e passa `recoveryCodesLeft` a 7.
- [ ] Aviso `vault_security` "Novos códigos de recuperação foram gerados; os anteriores deixaram de valer." (`dedupe_key` `vault-recovery-regen:<ISO>`).
- [ ] A sessão do Cofre continua aberta após a regeneração (teste: `GET /vault/entries` com o mesmo token → 200).
- [ ] Reenvio com o mesmo corpo (mesmo TOTP) → 401, sem gerar outro conjunto (teste confirma que os códigos da 1ª resposta continuam válidos).
- [ ] Rota fora do `idempotent()`: nenhum código em claro é persistido em lugar nenhum (teste busca os 8 códigos nas tabelas `vault_recovery_codes` e `notifications` e não encontra).

**Critérios comuns**
- [ ] Nenhum segredo em log: teste captura a saída do logger durante reset e regeneração e não encontra `loginPassword`, `masterPassword`, o TOTP, o código de recuperação nem os códigos gerados; `redact` atualizado com esses campos. Só os eventos `vault.reset` / `vault.recovery_codes_regenerated` com `user_id`.
- [ ] IA: nenhuma tool nova; teste existente "o assistente não tem ferramentas do Cofre" continua verde e cobre os nomes novos.
- [ ] Supabase/RLS: nenhuma migration; registrar no handoff que no porte as escritas usam `asService` com `where user_id = $1` e incluem `vault_sessions` (PL-008) e `idempotency_keys` com `route = 'POST /vault/entries'` (PL-016/PL-001a).
- [ ] `docs/produto/version.md`: duas linhas novas na tabela do Cofre (`POST /vault/reset` — "Apaga o Cofre inteiro e permite configurar do zero (exige a senha de login e confirmação digitada)." — Login; `POST /vault/recovery-codes` — "Gera 8 novos códigos de recuperação e invalida os anteriores (exige palavra mestre e código)." — Cofre) e um item em **Segurança → Cofre** sobre reset/regeneração e o aviso in-app.
- [ ] `CHANGELOG.md` `[Não lançado]` → **Adicionado** (MINOR) após aprovação do QA.
- [ ] `npm test` e `npm run typecheck` limpos.

**Fora do escopo** — Telas (PL-028). Trocar o app autenticador (PL-034). Reset por link de e-mail. Tabela de auditoria.

---

### [PL-028] Front: telas do reset do Cofre e dos novos códigos de recuperação + guia

- **Prioridade:** P1
- **Responsável:** designer-ux-ui (spec em `docs/design/cofre-reset-e-codigos.md`) → dev-senior (implementação no `apps/web`, é Cofre) · validação: qa
- **Área:** web
- **Status:** feito (aprovado no QA em 2026-12-02; pendências menores: BUG-QA-F1 e F2)
- **Depende de:** PL-027

**Critérios de aceite**
- [ ] Spec do designer com fluxos, estados (padrão, enviando, erro de senha, bloqueado com horário, sucesso) e textos, seguindo `apps/web/DESIGN.md` (zona de perigo com `--danger`; Cofre com a cor laranja queimado aprovada).
- [ ] **Tela do Cofre trancado:** link "Esqueci a palavra mestre" abre uma folha que explica: "Não é possível recuperar a palavra mestre. Você pode apagar o Cofre e configurar de novo — **todas as senhas guardadas serão apagadas para sempre**."; campo "Senha de login"; campo "Digite APAGAR COFRE para confirmar"; botão destrutivo "Apagar Cofre" habilitado só com a frase exata.
- [ ] **Ajustes → Cofre de senhas:** mesma ação em zona de perigo ("Apagar Cofre e começar de novo") e "Gerar novos códigos de recuperação" (com o Cofre trancado, o botão leva a destrancar primeiro). A regeneração pede palavra mestre + código do app (ou um código de recuperação) e avisa antes: "Os códigos atuais deixarão de funcionar."
- [ ] Sucesso do reset: limpa o token do Cofre em memória, volta para a configuração e mostra: "Cofre apagado. Remova a conta antiga do PlanLifeDRB no app autenticador antes de configurar de novo."
- [ ] Novos códigos exibidos **uma vez**, com Copiar e "Já guardei", no mesmo componente do setup (reaproveitar, não duplicar); nunca gravados em `localStorage`/`sessionStorage`.
- [ ] Sem retry automático nas duas mutações; se a resposta da regeneração se perder (`status === 0`): "Não confirmamos a geração. Os códigos anteriores podem ter deixado de valer — gere de novo com um código novo do app."
- [ ] Outra aba com o Cofre aberto: após o reset, a próxima ação recebe 423 e a tela vai para trancado/configuração sem erro genérico.
- [ ] Botões travados enquanto a requisição está pendente; Enter repetido não envia duas vezes; acessibilidade (rótulos, foco no primeiro campo, erro anunciado).
- [ ] `docs/produto/guia.md` atualizado: seção **Cofre de Senhas** (novos passos), **Ajustes** (as duas ações), FAQ "Esqueci a palavra mestre do Cofre. Como recupero?" → "Não dá para recuperar a palavra mestre, mas dá para recomeçar: no Cofre trancado toque em **Esqueci a palavra mestre** (ou **Ajustes → Cofre de senhas → Apagar Cofre**), confirme com a senha de login e digite APAGAR COFRE. Todas as senhas guardadas são apagadas para sempre." e FAQ "Usei todos os códigos de recuperação. E agora?" → "Com o Cofre aberto, vá em **Ajustes → Cofre de senhas → Gerar novos códigos**, confirme com a palavra mestre e o código do app. Os códigos antigos deixam de valer."
- [ ] Teste vitest do web para a habilitação do botão pela frase exata e para o componente de códigos; roteiro de QA manual no navegador.

**Fora do escopo** — Trocar o app autenticador (PL-034).

---

### [PL-029] Recuperação da senha de login por e-mail (Supabase Auth) — entra na 1.0.0

- **Prioridade:** P1 (bloqueia a 1.0.0)
- **Responsável:** dev-senior (fluxo de auth) + designer-ux-ui (telas e e-mail) · validação: qa
- **Área:** web
- **Status:** a fazer
- **Depende de:** PL-004, PL-010

**Contexto** — Decisão do dono (2026-12-01), ADR 0001 §10: usar o reset nativo do Supabase, sem implementação própria na API.

**Critérios de aceite**
- [ ] Login: link "Esqueci a senha" → informa o e-mail → `supabase.auth.resetPasswordForEmail(email, { redirectTo: <origem>/redefinir-senha })`; resposta sempre neutra ("Se houver uma conta com esse e-mail, enviamos um link") para não revelar se o e-mail existe.
- [ ] Rota `/redefinir-senha`: ao receber o evento `PASSWORD_RECOVERY`, pede a nova senha (mínimo 8, confirmação) e chama `updateUser({ password })`; link expirado/inválido → mensagem e opção de pedir outro.
- [ ] Redefinir a senha de login não altera o Cofre (texto explícito na tela de sucesso e no guia).
- [ ] *Redirect URLs* do Supabase incluem a rota (PL-010); template de e-mail em PT-BR.
- [ ] `docs/produto/guia.md` FAQ "Esqueci a senha de login." reescrita com o passo a passo; `docs/produto/version.md` (tabela de arquitetura: "Login e contas" inclui recuperação por e-mail).
- [ ] Testes do `authService` com cliente Supabase fake (pedido enviado, erro de rede, atualização de senha); smoke no PL-012.

**Fora do escopo** — SMTP próprio; rota de API própria.

---

### [PL-030] Isolar erro por registro em `range()` da rotina e na lista de hábitos

- **Prioridade:** P2
- **Responsável:** dev-junior (revisão dev-senior)
- **Área:** api
- **Status:** a fazer

**Contexto** — BUG-QA-A1: um evento/hábito com dado corrompido derruba a agenda ou a listagem inteira (500).

**Critérios de aceite**
- [ ] `range()` (e quem depende dele: semana, dia, Início, avisos) e a listagem/estatística de hábitos tratam erro **por registro**: o registro ruim é pulado e logado (id + mensagem, sem dados do usuário), o resto responde 200.
- [ ] Testes: um evento com `until` inválido e um hábito com frequência corrompida não impedem os demais de aparecer.

**Fora do escopo** — Corrigir os dados corrompidos; mudar regra de recorrência.

---

### [PL-031] Higiene: `apps/web` no typecheck da raiz + comentário do `docs-access.ts`

- **Prioridade:** P2
- **Responsável:** dev-junior
- **Área:** infra
- **Status:** a fazer

**Critérios de aceite**
- [ ] `npm run typecheck` da raiz passa a checar também o `apps/web` (hoje só a API); limpo.
- [ ] Comentário de `apps/web/src/lib/docs-access.ts` deixa de citar "pergunta pendente" e referencia a decisão do dono (ADR 0005 §7: qualquer usuário logado).
- [ ] `CLAUDE.md` (Comandos) atualizado se o comando mudar.

---

### [PL-032] Início: salvar layout pendente no `pagehide` com `keepalive`

- **Prioridade:** P2
- **Responsável:** dev-junior (revisão dev-senior)
- **Área:** web
- **Status:** a fazer

**Contexto** — `useHomeLayout` salva com debounce; fechar a aba dentro da janela do debounce perde a última alteração.

**Critérios de aceite**
- [ ] Listener de `pagehide` (e `visibilitychange` → `hidden`) envia o `PATCH /api/auth/me` pendente com `fetch(..., { keepalive: true })` e o mesmo `Authorization`; sem alteração pendente, não envia nada.
- [ ] Corpo respeita o limite do `keepalive` (64 KB) — o layout é bem menor; documentado no código.
- [ ] Teste vitest do hook (listener registrado/removido, envio só quando há pendência).

---

### [PL-033] TTL/limpeza do rate limit de login em memória

- **Prioridade:** P2
- **Responsável:** dev-junior
- **Área:** api
- **Status:** a fazer (**descartar** se o PL-002 for entregue antes — ele remove esse rate limit)

**Critérios de aceite**
- [ ] Entradas de `loginAttempts` vencidas (`LOGIN_WINDOW_MS`) são removidas também sem nova tentativa da mesma chave (varredura oportunista a cada N inserções ou ao passar de um tamanho máximo), sem `setInterval`.
- [ ] Teste com clock fake: entradas antigas somem; limite de tentativas continua igual.

---

### [PL-034] Trocar o app autenticador do Cofre (celular novo)

- **Prioridade:** P2
- **Responsável:** dev-senior (a especificar pelo CTO antes de iniciar)
- **Área:** api + web
- **Status:** a fazer (precisa de spec)

**Contexto** — Lacuna registrada no ADR 0006: quem perde o celular e gasta os códigos só tem o reset como saída. Ideia inicial: com o Cofre aberto + palavra mestre + código (TOTP atual ou de recuperação), gerar novo segredo TOTP e confirmar com o novo app, como no setup.

---

### [PL-014] Role Postgres de menor privilégio para a API

- **Prioridade:** P2
- **Responsável:** dev-senior
- **Área:** supabase
- **Status:** a fazer

**Contexto** — Hoje a `DATABASE_URL` usa o usuário `postgres` (pode tudo, inclusive DDL). Um role dedicado (`planlife_api`) com `GRANT` só no schema `planlifedrb`, permissão de `SET ROLE authenticated` e sem DDL reduz o estrago de um vazamento da `DATABASE_URL`.

**Critérios de aceite**
- [ ] Migration cria o role sem senha no SQL (senha definida pelo dono no painel).
- [ ] Testes PGlite: o role não executa DDL nem lê `auth.users` além do necessário; a suíte da API passa com ele.

---

### [PL-015] Migração dos dados do SQLite local (só se o dono quiser)

- **Prioridade:** P2
- **Responsável:** dev-senior
- **Área:** api
- **Status:** a fazer (bloqueada pela resposta do dono)

**Contexto** — A criptografia usa `userId`/`entryId` no AAD; IDs mudam para os do `auth.users`. Migrar exige recifrar com a senha mestre do dono ou preservar IDs. Recomendação do CTO: **começar zerado em produção**.

---

### [PL-005] Revisão final de design (último lote não revisado)

- **Prioridade:** P2
- **Responsável:** designer-ux-ui
- **Área:** web
- **Status:** a fazer

**Contexto** — Último lote de telas sem revisão. Entra depois do backend em produção (regra do dono: backend primeiro).

**Critérios de aceite**
- [ ] Lista das telas do lote registrada em `docs/design/` com achados por tela (hierarquia, estados vazio/carregando/erro, acessibilidade, responsivo).
- [ ] Achados classificados (bloqueante / melhoria) e convertidos em tarefas P1/P2 neste backlog.
- [ ] Telas de Login/Cadastro (PL-004) incluídas na revisão.

**Fora do escopo** — Mudar a direção visual ("Apple Calendário/Saúde fiel").

### [PL-036] `POST /vault/setup` responde se um palpite é a senha de login, sem limite

- **Prioridade:** P1
- **Responsável:** dev-senior
- **Área:** api
- **Status:** corrigido, **verificado pelo QA em 2026-12-03** (achado no BUG-QA-H1; confirmado pelo QA em 2026-12-03)

**Verificação do QA (2026-12-03, independente)** — `apps/api/test/qa-j-vault-limits.test.ts` (9 testes de PL-036) mais o
fluxo no navegador (instância isolada). Rajada sequencial de 5 palavras: 200; 6ª, palavra igual à senha, a palavra
"certa" e o login: 429 com o mesmo corpo. Rajada paralela de 15 palpites (um é a senha): no máximo 5 avaliados, 1 só
configuração pendente. Palavra igual à senha de login: 400 e conta. Alternar A,B,A,B conta toda vez (200 x5, depois 429).
Pendente repetida em paralelo com palpites: só os palpites contam. Pendente igual à senha depois de trocar a senha de login:
400 e conta, até o 429. Setup em voo + confirmação: confirmação 200, setup 409, o Cofre confirmado segue abrindo. Outra
conta não é afetada. Repetir a pendente responde igual a um palpite novo, sem oráculo.
Login certo no meio zera o contador (herdado do login): só o dono consegue isso, quem tem só a sessão não; efeito real
é cada login do dono devolver 5 palpites ao atacante, limitado pela atividade do dono. Aceito, sem bug.
Navegador: configurar, errar o código, recarregar ("configuração anterior não foi concluída"), refazer com a mesma
palavra, confirmar, "Guardei", trancar e abrir: ok. 429 na tela, desktop escuro e celular (375 px) claro: texto próprio e
legível ("Muitas tentativas. Espere até 15 minutos… entrar e trocar a senha de login também ficam bloqueados").

**Correção (dev-senior, 2026-12-03)** — O setup usa o contador e as 5 vagas do login, com reavaliação após o scrypt. Cada
palavra nova conta, coincida ou não, e nada na rota zera o contador. Repetir a palavra da configuração pendente não conta
(já foi comparada e contada). Todo o scrypt da rota fica dentro da vaga. O upsert só substitui configuração não confirmada.
Testes: `vault-setup-limit.test.ts` e `qa-i-password-change.test.ts`. Sozinho não fechava toda a brecha: o caminho pelo
`POST /vault/reset` é o PL-037 (corrigido em seguida, aguardando QA).

**Evidência (QA, antes da correção)** — Teste `apps/api/test/qa-i-password-change.test.ts` ("PL-036"), banco em memória: 12 `POST /vault/setup`
com palpites diferentes respondem 200 (nenhum 429, cada um regrava `vault_config`); o palpite igual à senha de login
responde 400 "A palavra mestre não pode ser igual à senha de login", resposta distinta das demais. O contador do
login não se mexe (o login seguinte com a senha certa dá 200). O teste já foi ajustado ao comportamento novo.

**Contexto** — O setup recusa com 400 a palavra mestre igual à senha de login. Quem tem uma sessão roubada e o Cofre não
configurado pode usar a rota para testar senhas (de 12 ou mais caracteres) fora do contador do login.

**Critérios de aceite**
- [x] Palpites nessa rota contam no limite do login, ou a comparação deixa de revelar a senha; teste com mais de 5 palpites.

---

### [PL-037] `POST /vault/reset` pode permitir palpites sem limite na senha de login

- **Prioridade:** P1
- **Responsável:** dev-senior (depois da decisão do dono/CTO)
- **Área:** api
- **Status:** corrigido, **verificado pelo QA em 2026-12-03 (rodada K)** (confirmado pelo QA e decidido pelo dono em 2026-12-03)

**Verificação do QA (rodada K, 2026-12-03, API isolada, scrypt real)** — Ataque refeito: sessão sem Cofre cria Cofre próprio
(1 no limite do login), alterna palpites no reset com unlock e novos códigos: 4 palpites avaliados (401), depois 429 mesmo
com unlock/novos códigos 200 no meio; a senha certa recebe o mesmo 429 (corpo idêntico) e nada é apagado. Sem Cofre: 5 em
sequência, o 6º (senha certa) e o login dão 429. Paralelo de 20 (1 certa): 5 avaliados sem Cofre, 4 com Cofre, resto 429,
Cofre intacto. Sessão de login segue válida durante o 429. Reset normal e reconfiguração: ok.

**Correção (dev-senior, 2026-12-03)** — O reset usa sempre o limite do login (contador, vagas e reavaliação após a
verificação), com ou sem Cofre, além do contador do Cofre quando houver. Unlock e novos códigos zeram só o contador do
Cofre. ADR 0006 §1 atualizado. Testes: `qa-j-vault-limits.test.ts` (bloco PL-037, reescrito para o comportamento novo),
`vault-master-confirm-limits.test.ts` e `vault-lock-race.test.ts`.

**Evidência (QA, 2026-12-03)** — `apps/api/test/qa-j-vault-limits.test.ts` ("PL-037"), banco em memória, só usuário e
senhas de teste. Sessão de login sem Cofre cria Cofre próprio (setup + confirm). Quatro ciclos de 4 palpites errados em
`POST /vault/reset` + 1 `unlock` válido: os 16 palpites responderam 401 `INVALID_LOGIN_PASSWORD`, nenhum 429/423, e
`failed_attempts` voltou a 0. Mesmo resultado zerando com `POST /vault/recovery-codes` (12 palpites, 3 ciclos). O acerto
é distinguível (200, e apaga só o Cofre próprio do atacante). Os palpites do reset com Cofre contam só no contador do
Cofre; o contador do login não se mexe (login do dono segue livre), então nada os limita por conta. Custo para o atacante:
um TOTP novo por ciclo (ou um código de recuperação). Severidade confirmada P1.

**Contexto** — Com Cofre configurado, o reset conta erros só no contador do Cofre. Quem tem uma sessão roubada e encontra o
Cofre não configurado pode configurá-lo com palavra mestre e autenticador próprios, errar no reset e zerar o contador com um
unlock válido ou gerando novos códigos, repetindo sem limite. O PL-036 não cobre este caminho.

**Conflito com o ADR 0006** — O §1 manda o reset usar o contador do Cofre quando há `vault_config` (reafirmado no BUG-QA-H1).
A correção provável, contar **também** no limite do login, muda essa decisão.

**Critérios de aceite**
- [ ] Reproduzir em teste (ou descartar com evidência).
- [ ] Decisão do dono/CTO registrada no ADR 0006.
- [ ] Um unlock ou a geração de novos códigos não devolve palpites da senha de login; teste com mais de 5 palpites.

---

### [PL-038] Palavra mestre sem limite de palpites em `POST /vault/master` e `POST /vault/setup/confirm`

- **Prioridade:** P2 (proposta; o CTO confirma)
- **Responsável:** dev-senior (depois da decisão do dono/CTO)
- **Área:** api
- **Status:** corrigido, **verificado pelo QA em 2026-12-03 (rodada K)** (confirmado pelo QA, incluindo a corrida do `setup/confirm`, e decidido pelo dono em 2026-12-03)

**Verificação do QA (rodada K, 2026-12-03, API isolada, scrypt real)** — Corrida real do `setup/confirm` (setup concorrente,
deslocamentos de -60 a 420 ms, ~110 rodadas): 52 respostas 409 `VAULT_SETUP_CHANGED`, todas sem token nem códigos, sem contar
erro (`attemptsLeft` 4 depois), a configuração nova confirma e a entrada gravada abre; nas demais, confirmação 200 e o setup
recebe 409 "já configurado", Cofre abre com a palavra digitada. 30 palpites paralelos em `/master` e em `setup/confirm`: 5
avaliados (401), 25 com 423; o bloqueio fecha o Cofre aberto. Palavra errada e palavra certa com código errado: mesmo status,
corpo idêntico byte a byte exceto `attemptsLeft`. Tempo (n=12 cada): `/master` 169 ms x 173 ms, confirm 157 ms x 166 ms
(medianas, faixas sobrepostas): sem sinal grosseiro. `/master` com nova palavra igual à senha de login: só depois de palavra e
2FA válidos (400), conta no limite do login. 3 trocas simultâneas, 3 rodadas: uma só vale; a palavra resultante abre o Cofre
e a entrada, a antiga não. Navegador: fluxo completo de configuração e a corrida real na tela (volta à etapa 1 com aviso).
Riscos aceitos pelo dev: considerados aceitáveis, sem bug (ver relatório da rodada K).

**Correção (dev-senior, 2026-12-03)** — `/master` e `setup/confirm` contam no contador do Cofre (o bloqueio fecha o Cofre
aberto) e respondem igual para palavra ou código errados. `/master` recusa nova palavra igual à senha de login, só depois
de palavra e código atuais aceitos, contando no limite do login, e só grava se a chave ainda for a conferida.
`setup/confirm` relê a configuração e grava com `WHERE wrapped_dek = ?`; se mudou, 409 `VAULT_SETUP_CHANGED`, e o front
volta à etapa 1. ADR 0006 §3 atualizado. Testes: `qa-j-vault-limits.test.ts` (bloco PL-038), `qa-j-confirm-stale.test.ts`
(reescritos), `vault-master-confirm-limits.test.ts`.

**Evidência (QA, 2026-12-03)** — `qa-j-vault-limits.test.ts` ("PL-038") e `qa-j-confirm-stale.test.ts`, banco em memória.
(1) `/vault/master` com Cofre aberto: 12 palpites errados, todos 401 "Palavra mestre atual incorreta", `failed_attempts`
em 0, sem 429/423; a palavra certa com TOTP errado responde outra mensagem ("Código 2FA inválido"), o que revela o acerto.
(2) `/vault/setup/confirm` com configuração pendente: 12 palpites errados sem limite; palavra certa + código errado
responde "Código 2FA inválido" (distinguível). (3) `/vault/master` aceita nova palavra igual à senha de login (200).
(4) Corrida: com o scrypt da confirmação segurado, um `setup` com outra palavra troca salt, chave e segredo TOTP; ao
soltar, a confirmação responde 200 (sessão e códigos da configuração antiga) e grava `totp_confirmed = 1` sobre a
configuração nova: o `wrapped_dek` do banco é o da palavra B, a sessão devolvida abre com a chave A (entrada criada
com ela) e depois o unlock com a palavra A, que o usuário digitou, falha com 401: perda de acesso aos dados gravados nessa
sessão. Impacto do (1)/(2) limitado: nenhuma das duas revela a senha de login; (4) é perda de dados, mas exige um
`setup` simultâneo na mesma conta. Severidade P2 mantida; (4) justifica sozinho a correção (reler a config e atualizar
com `WHERE wrapped_dek = ?`).

**Contexto** — As duas rotas respondem se a palavra mestre está certa, sem contar tentativas. `/master` exige o Cofre aberto;
`setup/confirm` alcança só a configuração pendente. Nenhuma revela a senha de login. Também: `/master` não aplica a regra
"palavra mestre diferente da senha de login", e `setup/confirm` não relê a configuração depois da espera (um setup
simultâneo pode trocar a chave antes de ela ser confirmada).

**Conflito com o ADR 0006** — Usar o contador do Cofre em `/master` faria o bloqueio fechar o Cofre aberto também nessa
origem; o §3 (decisão do dono) só cita unlock, reset e novos códigos.

**Critérios de aceite**
- [ ] Decisão do dono/CTO registrada no ADR 0006.
- [ ] Palpites limitados nas duas rotas, inclusive em paralelo; se `/master` passar a comparar com a senha de login, a
  comparação conta no limite do login (PL-036).
- [ ] `setup/confirm` só confirma a configuração que conferiu (teste com setup simultâneo).

### [PL-039] (proposta do designer, numeração a confirmar pelo CTO) Reformulação visual: o que falta de backend
**Origem** — Etapa 1 da reformulação "Vidro calmo" (`docs/design/reformulacao-visual.md`). Nada disso bloqueia a etapa 1,
que usa só rotas existentes.
- [ ] **Tema e paleta na conta**: campos opcionais em `GET/PATCH /api/auth/me` (`theme`: system|light|dark;
  `palette`: mono|pastel|ocean|sage), coluna com `CHECK` no Supabase. Hoje ficam no `localStorage` do aparelho.
- [x] **Histórico agregado de check-ins por semana** — `GET /api/habits/weekly` (dev-senior, 2026-12-04; **verificado
  pelo QA em 2026-12-04**). Testes: `apps/api/test/habits-weekly.test.ts`, `apps/api/test/qa-n-habits-weekly.test.ts`.
- [x] **BUG-QA-N1** (baixa): "x vezes por semana" com início numa semana futura conta meta x no Início (`stats.thisWeek`)
  e 0 em `/habits/weekly`. **Corrigido pelo dev-senior em 2026-12-04, verificado pelo QA em 2026-12-04**: regra única `weekCount` em
  `habit-stats.ts` (semana inteira antes do início = 0/0 em qualquer frequência; "x vezes" com meta x cheia a partir da
  semana do início); "Hábitos de hoje" do Início deixa de listar "x vezes" não começado. Testes em
  `apps/api/test/habits-weekly.test.ts` (bloco BUG-QA-N1) e "RISCO item 5" exigindo igualdade.
- [ ] (proposta, a decidir pelo dono) **"x vezes" começando no fim da semana**: com a meta cheia, um 3x criado no sábado
  não consegue 100% na primeira semana. Alternativa: meta = min(x, dias restantes) nessa semana, mudando junto a
  sequência em semanas e a comparação semanal. Fora do escopo do BUG-QA-N1.
- [x] **Hora do check-in** de hábitos — `time` em `GET /api/habits/:id/history` e grade em `GET /api/habits/checkin-times`
  (dev-senior, 2026-12-04; **verificado pelo QA em 2026-12-04**). **Decisão:** sem coluna nova; a hora vem de `habit_checkins.created_at`, que já
  existe no SQLite e no Supabase (`timestamptz not null default now()`), então check-ins antigos já têm hora e nenhuma
  migração foi necessária. A hora só vale quando o registro foi feito no próprio dia do check-in (marcação retroativa
  fica sem hora) e é calculada no fuso atual do usuário. **Cuidado no porte (PL-001b):** o upsert do check-in não pode
  atualizar `created_at` (hoje o `ON CONFLICT` só toca `value`/`note`), e desfazer + refazer gera hora nova.
- [ ] **Bundle**: dividir o chunk principal (543 kB / 167 kB gzip; o aviso de > 500 kB já existia antes da etapa 1).
- [ ] **BUG-QA-N2** (baixa, web): tela Hábitos conta "x vezes" que ainda não começou em "Faltam N hoje" (Início e
  menu não contam). `docs/bugs/BUG-QA-N2-...md`.
- [ ] **BUG-QA-N3** (baixa, acessibilidade): foco perdido ao arquivar/restaurar, "Restaurar" sem nome do hábito, foco
  inicial em "Personalizado" na folha de modelos. `docs/bugs/BUG-QA-N3-...md`.
- [ ] **BUG-QA-N4** (baixa, acessibilidade): tons 1 e 2 do mapa de calor e "não feito" abaixo de 3:1 contra o cartão.
  `docs/bugs/BUG-QA-N4-...md`.
- [ ] (etapa 3, designer) **Limpar só os minutos de um check-in**: `PUT /api/habits/:id/checkins/:date` usa COALESCE
  em `value`, então mandar `null` mantém o valor antigo (a nota pode ser limpa com `""`). Proposta: aceitar
  `value: null` explícito como "limpar". Hoje a folha Registrar contorna com "Desmarcar o dia" e marcar de novo.
- [ ] (etapa 3, designer) **Pílula ao vivo do Início** ainda renova a cada 60 s sem alinhar ao minuto; aplicar o
  mesmo `msToNextMinute` + `visibilitychange` da Rotina (só front).

---

## Fazendo

## Em QA

## Feito
- Backend completo (Fastify + Zod, 100 testes)
- Front construído (React + Vite, direção "Apple Calendário/Saúde fiel")
- Estrutura Supabase (migrations, RLS, 34 testes PGlite)
- ADR 0001 (arquitetura de produção) aceito; ADRs 0002 e 0003 propostos
- ADR 0004 (idempotência e requisições únicas) aceito — tarefas PL-016 a PL-022
- **Release 0.1.1** (2026-12-01): refatoração de desempenho/memória (112 testes), correção do pop-up da IA,
  paleta refinada + ícones (`apps/web/DESIGN.md`). Bump do `package.json` dentro do PL-024.
- ADR 0005 (versionamento, release e feature flags) aceito; `CHANGELOG.md`, `docs/produto/version.md` e
  `docs/produto/guia.md` escritos — tarefas PL-024 a PL-026
- **PL-023, PL-024, PL-025, PL-026 aprovadas no QA (2026-12-01)**: layout do Início salvo na conta, versão/build/flags (ADR 0005),
  páginas `/version` e `/guide` e widgets móveis do Início. Suítes: API 198, web 51, supabase 36 testes passando; typecheck e build limpos.
  Pendências menores (não bloqueiam): `docs/bugs/BUG-QA-C1..C3` (texto do guia e conteúdo no bundle público). Próximo corte previsto: 0.2.0.
- **PL-027 e PL-028 aprovadas no QA (2026-12-02)**: reset do Cofre, novos códigos de recuperação (API e telas), bloqueio por tentativas
  que fecha o Cofre aberto (ADR 0006) e correção do BUG-QA-E1 (contagem atômica). Suítes: API 255, web 88, supabase 36 passando; typecheck
  (API e web) e build limpos. Pendências menores (não bloqueiam): `docs/bugs/BUG-QA-F1` (Voltar do navegador perde códigos novos não
  confirmados; corrigir antes do 0.2.0) e `BUG-QA-F2` (aba desatualizada abre entrada sem tratar 423).
- **Decisões do dono (2026-12-01)** registradas: ADR 0006 (reset do Cofre + novos códigos), ADR 0001 §10 (recuperação
  de senha por e-mail na 1.0.0 via Supabase; deploy via GitHub), ADR 0005 §2/§7 (build com SHA do commit; `/version`
  e `/guide` para qualquer usuário logado) e `padraoPorAmbiente` documentado no ADR 0005 §5.
- **Design aprovado pelo dono (2026-12-01):** cor **laranja queimado** do Cofre (`vault`/`vault-solid` no
  `apps/web/DESIGN.md`) e o ícone **`CalendarRange`** do plano de estudos. Registrado em `docs/design-brief.md`.
