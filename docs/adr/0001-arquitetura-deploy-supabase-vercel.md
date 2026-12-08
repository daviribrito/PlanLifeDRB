# ADR 0001 — Arquitetura de produção: API Fastify na Vercel + Supabase (Postgres + Auth)

- **Data:** 2026-11-30 (atualizado em 2026-12-01 com as respostas do dono — ver §10)
- **Status:** aceito
- **ADRs relacionados:** 0002 (sessões do Cofre sem memória, proposto), 0003 (notificações sem scheduler, proposto),
  0006 (reset do Cofre — a rota de reset usa a senha de login via GoTrue, §3)

## Contexto

O PlanLifeDRB vai para produção em **Supabase Free** (Postgres + Auth) e **Vercel Hobby** (front + API).
Situação atual:

- `apps/api`: Fastify + Zod sobre `node:sqlite` **síncrono** (`Database.get/all/run/transaction` sem `await`),
  auth própria (tabelas `users`/`sessions`, rate limit de login em memória), sessões do Cofre em memória
  (`VaultSessionStore` guarda a DEK num `Map`), scheduler de notificações via `setInterval`,
  `APP_SECRET` gerado e gravado em `data/app-secret.key` se ausente. 100 testes vitest com SQLite `:memory:`.
- `supabase/migrations`: modelo já convertido para Postgres (schemas `ecossistema` e `planlifedrb`,
  19 tabelas com RLS `auth.uid() = user_id AND allowed_apps ? 'planlifedrb'`, triggers em `auth.users`,
  escrita em `vault_*` e `ai_settings` revogada de `authenticated`). 34 testes PGlite.
- `apps/web`: já tem `authService.ts` (signUp/signIn no Supabase) e `supabaseClient.ts`; o resto do front
  chama a API em `${VITE_API_URL}/api/*` com `Authorization: Bearer` e `X-Vault-Token`.

Nada disso roda em serverless como está: o filesystem da Vercel é efêmero, não há memória entre
invocações e não há processo de longa duração para o `setInterval`.

## Decisão

### 1. Onde a API roda — Opção A (Fastify na Vercel), não Opção B

- **Um único projeto Vercel** a partir da raiz do monorepo: o build publica `apps/web/dist` como estático e
  expõe a API como **uma** Vercel Function Node (`api/index.ts` na raiz) que reaproveita `buildApp()`
  (instância cacheada no escopo do módulo, `await app.ready()` e `app.server.emit('request', req, res)`).
- `vercel.json`: rewrite `/api/(.*)` → função; fallback SPA `/(.*)` → `/index.html`; `maxDuration` explícito.
- **Mesma origem** para front e API: `VITE_API_URL` vazio em produção, CORS deixa de ser necessário em prod.
- Região da função = região do projeto Supabase (ex.: `gru1` ↔ `sa-east-1`). Latência função↔banco domina o tempo de resposta.
- O front fala com o Supabase **só para Auth** (signUp, signIn, refresh, logout, troca/recuperação de senha,
  RPC `vincular_usuario_existente`). **Todos os dados passam pela API.** O front não lê tabelas via PostgREST.

### 2. Banco: driver `pg` + pooler do Supabase em transaction mode

- Driver **`pg` (node-postgres)** com `Pool` pequeno por instância (`max: 3`, `idleTimeoutMillis` curto).
  Justificativa: padrão de mercado, sem prepared statements nomeados por padrão (compatível com o
  Supavisor em transaction mode), API de `types.setTypeParser` para manter o contrato atual (strings ISO).
- `DATABASE_URL` = **Supavisor transaction mode, porta 6543**
  (`postgres://postgres.<ref>:<senha>@aws-0-<região>.pooler.supabase.com:6543/postgres`).
  Nunca a conexão direta (5432/IPv6) a partir da Vercel.
- Consequência de transaction mode: estado de sessão (`SET`, `LISTEN`, prepared statements, advisory locks
  de sessão) **não sobrevive** entre transações. Todo estado por request vai em `SET LOCAL` dentro de uma transação.
- A camada `Database` vira **assíncrona**: `get/all/run/transaction` retornam `Promise`. Isso propaga
  `async/await` por todos os serviços, ferramentas da IA e rotas — é o maior custo da migração e é aceito.
- Duas formas de executar, ambas em transação curta:
  - `db.asUser(claims, fn)` — `SET LOCAL ROLE authenticated` + `set_config('request.jwt.claims', <claims do JWT>, true)`.
    **O RLS vale também no servidor** (defesa em profundidade; o filtro `user_id = $1` no código continua).
    É o modo padrão de todo serviço.
  - `db.asService(fn)` — sem troca de role. Usado **só** onde as migrations proíbem `authenticated` de
    escrever (`vault_config`, `vault_entries`, `vault_recovery_codes`, `vault_sessions`, `ai_settings`) e nos
    jobs que varrem vários usuários (limpeza diária). Todo uso de `asService` filtra por `user_id` explicitamente e tem teste.
- **Nenhuma transação fica aberta durante chamada externa** (LLM da IA, fetch). O fluxo da IA abre unidades
  de trabalho curtas antes e depois da chamada ao provedor. Motivo: o pool do Free é pequeno.
- Tradução de erros Postgres → HTTP centralizada no error handler: `22P02` (uuid inválido) → 404/400,
  `23505` → 409, `23503` → 404/400, `23514` → 400, `42501` (RLS) → 404.

### 3. Autenticação: Supabase Auth; o módulo `auth` atual é desmontado

- A API **não emite nem guarda sessões**. Valida o **access token (JWT) do Supabase** em todo `/api/*` privado:
  - Verificação local com a lib **`jose`** (sem dependências, padrão para JWT/JWKS): busca o JWKS em
    `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` (cache em memória da instância, é só otimização).
    Se o projeto ainda usar o segredo HS256 legado, aceita `SUPABASE_JWT_SECRET` como alternativa (configurável, nunca os dois sem querer).
  - Checa `exp`, `iss = <SUPABASE_URL>/auth/v1`, `aud = authenticated`, `role = authenticated`, `sub` uuid e
    `app_metadata.allowed_apps` contendo `planlifedrb` (senão **403 `APP_NOT_LINKED`**).
  - Não chama `auth.getUser()` por request (evita um round-trip). Aceita-se a janela de até 1 h (expiração do
    access token) para logout/revogação; o Cofre tem sessão própria e curta.
- O que acontece com `apps/api/src/modules/auth`:
  - **Sai:** `register`, `login`, `logout`, `changePassword`, `createSession`, rate limit de login em memória,
    `REGISTRATION`, `SESSION_TTL_DAYS`, tabelas `users`/`sessions`. Tudo isso passa a ser do Supabase Auth
    (inclusive rate limit de login, confirmação de e-mail e recuperação de senha).
  - **Fica:** `GET /api/auth/me` e `PATCH /api/auth/me`, lendo/escrevendo `planlifedrb.perfis`
    (`nome`, `fuso_horario`) + e-mail vindo do JWT. O path é mantido para não quebrar o front.
  - `listUsers()` → `select user_id from planlifedrb.perfis where ativo`; `userTimezone()` → `perfis.fuso_horario`.
- O controle "só o primeiro usuário cadastra" (`REGISTRATION=first-user`) é substituído pela configuração do
  Supabase: após o dono se cadastrar, **desligar "Allow new users to sign up"** no painel (ver PL-010).
- A senha mestre do Cofre continua independente da senha de login.

### 4. Sessões do Cofre sem memória

A DEK não pode mais viver num `Map`. Decisão detalhada no **ADR 0002 (proposto)**: tabela
`planlifedrb.vault_sessions` com a DEK cifrada por uma chave derivada de **token do cliente + APP_SECRET**;
o banco sozinho, o env sozinho ou o token sozinho não abrem o Cofre. Expiração deslizante e "trancar"
continuam funcionando (delete da linha).

### 5. Scheduler de notificações

O `setInterval` sai. Decisão detalhada no **ADR 0003 (proposto)**: notificações são só in-app e o front já
consulta `/notifications/count` a cada 30 s, então a geração passa a ser **sob demanda** (com throttle por
usuário persistido no banco). Um **Vercel Cron diário** faz apenas limpeza (prune de notificações lidas,
sessões de cofre expiradas).

Sobre limites da Vercel Hobby (**incerto, conferir na documentação antes de PL-008**): pelo que sei, no Hobby
os cron jobs só podem rodar **uma vez por dia** e o horário não é preciso (pode disparar em qualquer momento
dentro da hora configurada). Isso inviabiliza um cron por minuto na Vercel. Se no futuro houver push/e-mail,
a alternativa é `pg_cron` + `pg_net` no Supabase chamando um endpoint protegido — fica para um ADR próprio.

### 6. Segredos e variáveis de ambiente

- Segredos ficam **só** em Environment Variables da Vercel, marcadas como *Sensitive*:
  `DATABASE_URL`, `APP_SECRET`, `CRON_SECRET`, (`SUPABASE_JWT_SECRET` apenas se HS256 legado).
- Não sensíveis: `SUPABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (é pública por design),
  `VAULT_SESSION_MINUTES`, `VAULT_MAX_ATTEMPTS`, `VAULT_LOCK_MINUTES`, `NOTIFICATION_INTERVAL_SECONDS`, `LOG_LEVEL`.
- **A `service_role` key do Supabase não vai para a Vercel**: a API fala com o Postgres pela `DATABASE_URL`
  e não precisa do PostgREST administrativo. Menos um segredo poderoso exposto.
- `APP_SECRET` é **obrigatório em produção**: `loadConfig` falha no boot se ausente quando `VERCEL=1` ou
  `NODE_ENV=production` (nada de gerar arquivo — o filesystem é efêmero e cada instância geraria um segredo
  diferente, corrompendo as chaves de IA e as sessões do Cofre). Mínimo 32 bytes aleatórios.
- Logger do Fastify com `redact` de `authorization`, `x-vault-token`, `cookie` e corpo das rotas do Cofre/IA.
- Preview deployments da Vercel **não** recebem `DATABASE_URL` de produção (com o deploy via GitHub, variáveis sensíveis só no ambiente Production — §10): no Free
  só há um banco "de verdade", e um preview com código não revisado escrevendo em produção é inaceitável.

### 7. Testes

- Os testes da API passam a rodar em **PGlite** (já usado em `supabase/tests`), aplicando
  **as mesmas migrations de `supabase/migrations`** + `supabase/tests/supabase-emulation.sql` (emula `auth.*`,
  `auth.uid()`, `auth.jwt()` e os roles). A `Database` tem duas implementações finas atrás da mesma interface:
  `pg` (produção) e PGlite (testes/dev offline). Parsers de tipo idênticos nas duas.
- Usuários de teste são criados inserindo em `auth.users` (as triggers criam o perfil), e os testes assinam
  JWTs com um par de chaves local (`jose`), configurando o verificador com esse JWKS. **Zero rede nos testes.**
- RLS passa a ser exercitado pela suíte da API (o `asUser` roda de verdade sob `authenticated`).
- Desempenho: uma instância PGlite por arquivo de teste, com limpeza entre testes (`truncate`), não uma por teste.

### 8. Fonte única de schema

- **`supabase/migrations/` é a fonte única de schema.** `apps/api/src/db/migrations.ts` e o `node:sqlite` são removidos.
- Mudança de schema = nova migration em `supabase/migrations` (com teste PGlite), aplicada no Supabase via
  `supabase db push` ou SQL Editor. A API nunca roda DDL no boot.
- Primeira migration nova prevista: `vault_sessions` + coluna de throttle de notificações (PL-007).

### 9. Mapeamento SQLite → Postgres (divergências que o porte precisa tratar)

| Tema | SQLite (API hoje) | Postgres (migrations) | O que fazer |
|---|---|---|---|
| Usuários | `users` (email, name, password_hash, timezone), `sessions` | `auth.users` + `planlifedrb.perfis` (`nome`, `fuso_horario`) | Remover; perfil vem de `perfis`, e-mail do JWT |
| IDs | `TEXT` | `uuid` | Zod de params com `.uuid()`; sem isso o PG lança `22P02` → 500 |
| Booleanos | `INTEGER 0/1` (`archived`, `important`, `totp_confirmed`) | `boolean` | Revisar `=== 1`, `= 0` em SQL e mapeadores |
| Datas | `TEXT` ISO | `date`, `time`, `timestamptz` | Type parsers: `date` → string crua; `timestamptz` → ISO (`toISOString`); `time` → `HH:MM` (PG devolve `HH:MM:SS`) |
| Dinheiro | `INTEGER` | `bigint` | Parser `int8` → `Number` (centavos cabem em 2^53) |
| `COUNT/SUM` | número | `bigint`/`numeric` (string no `pg`) | `::int` no SQL ou parser |
| Temperatura IA | `REAL` | `numeric(3,2)` (string no `pg`) | `parseFloat` no parser `numeric` |
| JSON | `TEXT` (`meta`, `recurrence`, `kdf`, `actions`) | `jsonb` | `parseJson` aceitar objeto; **arrays JS viram array PG no `pg`** → `JSON.stringify` explícito ao gravar `jsonb` |
| `weekdays` | `TEXT` (JSON) | `smallint[]` | Passar array JS; ler array |
| Filhas | sem `user_id` (`habit_checkins`, `event_exceptions`, `event_completions`, `goal_contributions`, `ai_messages`) | `user_id NOT NULL` + FK composta | Gravar `user_id` explicitamente |
| SQL específico | `?`/`@nome`, `INSERT OR IGNORE`, `rowid`, `COLLATE NOCASE`, `LIKE` case-insensitive | `$n`, `ON CONFLICT DO NOTHING`, sem `rowid`, `ILIKE` | Reescrever queries |
| Constraints novas | quase nenhuma | `CHECK` de tamanho (título 200, nome 120/80), enums, `end_time > start_time`, `temperature 0..2`, `reminder_minutes ≤ 10080` | Zod precisa ser **igual ou mais restrito** que o banco; violação vira 400, nunca 500 |
| AAD da criptografia | `ai:${userId}`, `aad.dek(userId)`, `aad.entry(id)` | IDs mudam (uuid do `auth.users`) | Dados cifrados do SQLite **não abrem** com IDs novos — migrar dados exige preservar IDs ou recifrar (ver perguntas) |

### 10. Respostas do dono (2026-12-01)

- **Deploy via GitHub:** o projeto da Vercel será **ligado a um repositório GitHub** (o dono cria o repositório e
  o projeto). Consequências: deploy de produção a cada push no branch principal; deploy de preview por branch/PR;
  o identificador de build usa o **SHA do commit** (ADR 0005 §2, item 1). **A pasta ainda não é repositório git**:
  inicializar o repositório (com `.gitignore` cobrindo `node_modules`, `.tools/`, `data/`, `.env*` exceto
  `.env.example`, `build-info.json`, `apps/web/dist`) é pré-requisito do PL-009 (tarefa PL-035).
  As variáveis sensíveis da Vercel ficam restritas ao ambiente **Production**; previews não recebem a
  `DATABASE_URL` de produção (§6).
- **Recuperação da senha de login por e-mail:** fica para a **1.0.0** e usa o fluxo nativo do **Supabase Auth**
  (`resetPasswordForEmail` com `redirectTo` para uma rota do app + `updateUser({ password })` no evento
  `PASSWORD_RECOVERY`). **Nenhuma implementação própria na API** (tarefa PL-029). Redefinir a senha de login
  **não** afeta o Cofre (a palavra mestre é independente, §3). O SMTP padrão do Supabase tem limite baixo de
  envios por hora (**conferir o valor atual na documentação** antes da 1.0.0); SMTP próprio fica fora do escopo.
- **Reautenticação na API:** a única rota que verifica a senha de login no servidor é `POST /vault/reset`
  (ADR 0006), via GoTrue `grant_type=password` com a anon key (pública). Isso é exceção pontual à regra "a API
  não fala com o Auth"; não abre transação durante a chamada.

## Alternativas consideradas

- **Opção B — front direto no Supabase (RLS) + Edge Functions para Cofre/IA/notificações.**
  Prós: sem API própria para CRUD; RLS já pronto. Contras: reescrever ~100 testes e toda a regra de negócio
  (recorrência, estatísticas de hábitos, relatórios financeiros, ferramentas da IA) para o front ou para Deno;
  as ferramentas da IA precisam chamar a mesma regra de negócio das rotas, o que força duplicar ou mover tudo
  para Edge Functions; Cofre e IA em Deno com outra stack de crypto; dois runtimes para manter. **Rejeitada.**
- **Opção A' — API fora da Vercel (Fly/Render/Railway) com processo contínuo.** Manteria `setInterval` e
  memória. Contras: mais um provedor/conta, planos gratuitos que hibernam, foge do pedido do dono. **Rejeitada.**
- **Driver `postgres` (porsager)** — ótimo, mas exige `prepare: false` no pooler e tem API de template tag que
  muda mais o código. **`pg` escolhido.**
- **Conexão como `postgres` sem RLS no servidor** (só filtro por `user_id` no código) — mais simples, mas joga
  fora a proteção que as migrations já dão de graça. **Rejeitada** como padrão; usada só no `asService`.
- **Validar o token com `supabase.auth.getUser()`** — detecta revogação na hora, mas custa um round-trip por
  request. **Rejeitada**; reavaliar se precisarmos de revogação imediata.
- **Manter auth própria** — duplicaria credenciais e quebraria o modelo de conta única do ecossistema. **Rejeitada.**

## Consequências

- Mais fácil: um deploy, uma origem, schema único, RLS em toda leitura/escrita comum, sem servidor para manter.
- Mais difícil: toda a camada de serviço vira `async`; testes ficam mais lentos (PGlite); dev local passa a
  depender de um projeto Supabase para Auth (ou do PGlite + JWT de teste).
- Dependências novas (justificadas aqui): `pg` + `@types/pg`, `jose`, `@electric-sql/pglite` (devDependency na API; já existe no workspace `supabase`).
- Dependências removidas: `node:sqlite` (built-in), tabelas `users`/`sessions`.
- Limites do Free a monitorar: banco de 500 MB, pausa do projeto após ~7 dias sem atividade (**incerto se o
  cron diário conta como atividade**), conexões do pooler.
- Tarefas: PL-001, PL-002, PL-006..PL-012 no `docs/backlog.md`.
