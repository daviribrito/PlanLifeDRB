# PL-010 — Plano de Migração para Supabase/Postgres

**CTO:** 2026-12-08 | **Status:** em execução

## Contexto rápido

Situação atual: API Fastify com `node:sqlite` síncrono, auth própria (`users`/`sessions`), `VaultSessionStore` em memória, `setInterval` para notificações. Já existe: migrations Supabase em `supabase/migrations/`, `authService.ts` e `supabaseClient.ts` no front. PL-035 e PL-027/028 concluídos.

Objetivo: fazer `https://plan-life-drb.vercel.app/` funcionar de ponta a ponta com dados persistidos no Supabase.

---

## Passos manuais do dono (PL-010 propriamente dito)

Nenhum código pode ser testado fim a fim sem o projeto Supabase criado. Fazer **antes** do deploy em produção:

### 1. Criar o projeto Supabase
- Acesse supabase.com → New project
- Região: **São Paulo (sa-east-1)** → `gru1` na Vercel
- Plano: Free

### 2. Aplicar as migrations na ordem
SQL Editor → New query, um arquivo por vez:
1. `supabase/migrations/20261128000001_ecossistema.sql`
2. `supabase/migrations/20261128000002_planlifedrb_schema.sql`
3. `supabase/migrations/20261128000003_planlifedrb_tabelas.sql`
4. `supabase/migrations/20261201000001_perfis_layout_inicio.sql`
5. (após o PR do PL-007) `supabase/migrations/2026120100000x_vault_sessions.sql`
6. (após o PR do PL-016) `supabase/migrations/2026120100000x_idempotency_keys.sql`

Conferir após cada migration:
```sql
select tablename, rowsecurity from pg_tables where schemaname = 'planlifedrb';
-- deve ter 19 tabelas após migration 004; 20 após PL-007; 21 após PL-016 — todas true
select slug, versao_termos_atual from ecossistema.apps;
-- planlifedrb | 2026-11-28
```

### 3. Expor schema
Project Settings → API → **Exposed schemas**: adicionar `planlifedrb`. **Não expor** `ecossistema`.

### 4. Configurar Auth
Authentication → Providers → Email:
- **Confirm email:** ligado
- **Minimum password length:** 8

Authentication → URL Configuration:
- **Site URL:** `https://plan-life-drb.vercel.app`
- **Redirect URLs:** `https://plan-life-drb.vercel.app/**` (inclui rota de redefinição de senha do PL-029)

Verificar (Project Settings → JWT): se o projeto usa JWKS assimétrico ou segredo HS256 legado. Anotar aqui:
- [ ] JWKS assimétrico (padrão em projetos novos) — nenhuma variável extra
- [ ] HS256 legado — adicionar `SUPABASE_JWT_SECRET` na Vercel (Sensitive)

### 5. Anotar (no gerenciador de senhas — NUNCA no repositório)
- Project URL → `SUPABASE_URL`
- anon key → `VITE_SUPABASE_ANON_KEY`
- Senha do banco
- **Connection string do Transaction pooler (porta 6543)** → `DATABASE_URL`
  Formato: `postgres://postgres.<ref>:<senha>@aws-0-<região>.pooler.supabase.com:6543/postgres`

### 6. Variáveis na Vercel (após PL-009 estar pronto)
Painel da Vercel → Settings → Environment Variables → **Production only**:

| Variável | Tipo | Como gerar |
|---|---|---|
| `DATABASE_URL` | Sensitive | Do Transaction pooler (passo 5) |
| `APP_SECRET` | Sensitive | `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` |
| `CRON_SECRET` | Sensitive | Mesmo comando acima |
| `SUPABASE_URL` | Normal | Do passo 5 |
| `VITE_SUPABASE_URL` | Normal | Igual ao `SUPABASE_URL` |
| `VITE_SUPABASE_ANON_KEY` | Normal | Do passo 5 |
| `VAULT_SESSION_MINUTES` | Normal | `30` (padrão) |
| `VAULT_MAX_ATTEMPTS` | Normal | `5` (padrão) |
| `VAULT_LOCK_MINUTES` | Normal | `15` (padrão) |

**Confirmar que `service_role` key NÃO está em nenhuma variável da Vercel.**

### 7. Após o primeiro cadastro em produção
Authentication → Settings → **desligar "Allow new users to sign up"**

---

## Fases de implementação (dev-senior + dev-junior)

### Fase 1 — Fundação do banco (paralela, sem credenciais Supabase)

Podem andar ao mesmo tempo:

**PL-006** (dev-senior) — `Database` assíncrona
- Interface `Database` com `get/all/run/transaction/asUser/asService` async
- Implementação `PgDatabase` (pg.Pool) e `PGliteDatabase` (testes)
- `AsyncLocalStorage` para transação ambiente
- Type parsers: date, time, timestamptz, int8, numeric, jsonb
- Harness de teste: aplica migrations reais, helper de usuário + JWT local
- **Sem** rodar DDL no boot; `DB_PATH` some

**PL-007** (dev-senior) — Migration vault_sessions + throttle
- `planlifedrb.vault_sessions` (PK user_id, token_hash, dek_enc, expires_at)
- `planlifedrb.perfis.notificacoes_geradas_em timestamptz`
- RLS: revoke all em vault_sessions de authenticated
- Testes PGlite: 20 tabelas, todas com RLS

**PL-016** (dev-senior) — Migration idempotency_keys
- `planlifedrb.idempotency_keys` (PK user_id+key, route, request_hash, status, response, resource_id)
- RLS: revoke all de authenticated
- Testes PGlite: 21 tabelas, todas com RLS

### Fase 2 — Auth JWT (após PL-006)

**PL-002** (dev-senior)
- Hook `requireAuth` com `jose` (JWKS ou HS256)
- Checagem: exp, iss, aud, role, sub uuid, `app_metadata.allowed_apps ∋ 'planlifedrb'` → 403 APP_NOT_LINKED
- `req.user = { id, email, name, timezone }` lendo `perfis`
- Remover: `register`, `login`, `logout`, `changePassword`, rate limit em memória, `users`/`sessions`
- Manter: `GET/PATCH /api/auth/me` → `perfis.nome`/`fuso_horario`/`layout_inicio`
- `LoginPasswordVerifier` → GoTrue grant_type=password com anon key

### Fase 3 — Helper idempotência (após PL-006 + PL-016)

**PL-017** (dev-senior)
- `idempotent(req, reply, { route, storeResponse? }, fn)`
- Transação ambiente (PL-006), reserva + completar/rollback
- Hash: HMAC-SHA256 com subchave de APP_SECRET
- Concorrência: duas req simultâneas → 1 recurso criado

### Fase 4 — Porte módulos principais (após PL-002 + PL-017) — MESMO PR

**PL-001a + PL-018a** (dev-senior)
- `routine`, `vault`, `ai`, `dashboard`, `auth`: todos async, Postgres SQL, sem `?`/`@nome`
- Tabelas-filhas com `user_id` explícito
- jsonb com `JSON.stringify`; weekdays como array; booleanos como boolean
- params id com `z.string().uuid()`; Zod ≥ CHECKs do banco
- IA sem transação aberta durante fetch ao provedor
- vault_* e ai_settings via `asService` com filtro por user_id
- PL-027 portado: reset e regeneração via asService + where user_id
- Idempotência: `POST /routine/events`, `POST /routine/plans/study`, `POST /vault/entries`

### Fase 5 — Idempotência da IA (logo após PL-001a)

**PL-019** (dev-senior)
- Reserva com `status='in_progress'` e `locked_until`
- partial_actions para ações mutantes
- Lease vencido → 409 IDEMPOTENCY_INTERRUPTED

### Fase 6 — Sessões do Cofre sem memória (após PL-007 + PL-001a)

**PL-008** (dev-senior)
- `VaultSessionStore` → `vault_sessions`
- DEK cifrada: HMAC(subKey(APP_SECRET), token) como chave de envelope
- Expiração deslizante, tranca, troca de senha mestre

### Fase 7 — Porte módulos restantes (após PL-001a) — MESMO PR

**PL-001b + PL-018b** (dev-junior, revisão dev-senior)
- `finance`, `habits`, `notifications`: async, Postgres SQL
- goal_contributions e habit_checkins com user_id
- COUNT/SUM: `::int` ou parser; cashflow em 1 query agregada; hábitos sem N+1
- `ON CONFLICT DO NOTHING` em vez de `INSERT OR IGNORE`; `ILIKE` em vez de `LIKE`
- Idempotência: POST /finance/accounts, /finance/transactions, /finance/goals, /habits

### Fase 8 — Notificações sem setInterval (após PL-001b + PL-007)

**PL-003** (dev-senior)
- Throttle em `perfis.notificacoes_geradas_em`
- `POST /api/cron/daily`: prune + apaga vault_sessions expiradas + limpa idempotency_keys > 24 h
- `startScheduler` removido; Vercel Cron 1×/dia
- Confirmar limite de cron no Hobby e anotar no ADR 0003

### Fase 9 — Deploy config (após fases 1–8 + PL-035 ✅)

**PL-009** (dev-senior)
- `api/index.ts` na raiz: `buildApp()` cacheado por módulo, `app.ready()`, `app.server.emit`
- `vercel.json`: build do web, rewrite `/api/(.*)`, fallback SPA, maxDuration, região `gru1`, cron diário
- `loadConfig`: falha no boot se `APP_SECRET`, `DATABASE_URL` ou `SUPABASE_URL` faltarem em produção
- `GET /api/health`: confirma conexão com banco
- CORS só se `CORS_ORIGIN` definido; logger com redact

### Fase 10 — Variáveis de ambiente (após PL-009)

**PL-011** (dev-junior + dono)
- `.env.example` atualizado: entra DATABASE_URL, SUPABASE_URL, APP_SECRET, CRON_SECRET; sai DB_PATH, REGISTRATION, SESSION_TTL_DAYS
- `apps/web/.env.example`: VITE_API_URL vazio em prod

### Fase 11 — Frontend (após PL-002 + PL-010 do dono)

**PL-004** (dev-junior, revisão dev-senior)
- LoginPage usa `loginPlanLife`/`cadastrarPlanLife`
- `client.ts` envia `Authorization: Bearer <access_token Supabase>`
- 401 → refreshSession uma vez; 403 APP_NOT_LINKED → vínculo

**PL-020** (dev-junior, revisão dev-senior + designer)
- `api()` aceita `idempotencyKey`; todas as rotas POST de criação enviam a chave
- Botões desabilitados durante mutação; Enter repetido não dispara segundo POST
- 409 IN_PROGRESS → retry automático; 409 INTERRUPTED → estado visual

**PL-021** (dev-junior, revisão dev-senior)
- `cadastrarPlanLife`: se RPC devolve ALREADY_ACTIVE → mantém sessão, retorna LOGIN_OK

### Fase 12 — QA e produção

**PL-022** (qa) — Concorrência e retry end-to-end

**PL-012** (qa) — Smoke test em produção (exige Supabase configurado + Vercel com env vars)
- Cadastro → login → CRUD → Cofre → IA → notificações → isolamento entre usuários

---

## Ordem de execução no tempo

```
Hoje (sem Supabase):
  PL-006 ──┐
  PL-007 ──┤─→ PR #1 (Fase 1 completa)
  PL-016 ──┘

PR #2: PL-002 (após PR #1)
PR #3: PL-017 (após PR #1)
PR #4: PL-001a + PL-018a (após PR #2 + PR #3)
PR #5: PL-019 (após PR #4)
PR #6: PL-008 (após PR #4 + PL-007 aplicado)
PR #7: PL-001b + PL-018b (após PR #4)
PR #8: PL-003 (após PR #7)
PR #9: PL-009 + PL-011 (após PR #8)

Dono: criar Supabase + aplicar migrations + configurar Vercel
  (pode fazer a qualquer momento, em paralelo com os PRs acima)

PR #10: PL-004 + PL-020 + PL-021 (front, após dono ter o Supabase pronto + PR #9)
QA final: PL-022 + PL-012 (smoke em produção)
```

## Critério de "feito" (PL-010 completo)

- [ ] Login em `https://plan-life-drb.vercel.app/` funciona com Supabase Auth
- [ ] Rotina, Hábitos, Finanças, Cofre, Avisos, Ajustes, IA: dados persistem no Supabase após recarregar e após novo deploy
- [ ] Cofre: sessão sobrevive a múltiplos requests serverless (instâncias diferentes)
- [ ] Idempotência: retry não duplica dados em nenhuma rota de criação
- [ ] Testes passam (alvo: 399+ testes, suíte da API em PGlite)
- [ ] `service_role` key não está em nenhuma variável da Vercel
- [ ] `npm run typecheck` limpo
- [ ] QA smoke (PL-012) aprovado
