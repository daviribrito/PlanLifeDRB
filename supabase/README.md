# Supabase — Ecossistema (conta única) + PlanLifeDRB

Estrutura de banco, autenticação e RLS para vários sistemas numa única instância do Supabase (plano Free).
Credencial única no `auth.users`; dados, perfil e aceite de termos isolados por schema de cada sistema.

```
supabase/
├── migrations/
│   ├── 20261128000001_ecossistema.sql        registro de apps, triggers em auth.users, vínculo genérico
│   ├── 20261128000002_planlifedrb_schema.sql schema, GRANTs, perfis, RPC vincular_usuario_existente
│   ├── 20261128000003_planlifedrb_tabelas.sql 18 tabelas de negócio + RLS em todas + endurecimento
│   ├── 20261201000001_perfis_layout_inicio.sql perfis.layout_inicio (layout do Início) + CHECK + GRANT
│   ├── 20261201000002_vault_sessions.sql      vault_sessions (sessão do cofre serverless, PL-007) + perfis.notificacoes_geradas_em
│   └── 20261201000003_idempotency_keys.sql    idempotency_keys (idempotência de criação, PL-016)
├── migrations-dev/   GERADO: as mesmas migrations para o schema de homologação planlifedrb_dev (ADR 0007)
├── scripts/render-dev.ts                      gerador de migrations-dev/ (npm run render:dev -w supabase)
└── tests/                                      50 testes (PGlite) + gerador do TESTVALIDATIONS.md
apps/web/src/services/
├── authService.ts     loginPlanLife / cadastrarPlanLife (cenários A, B e C)
├── appSchema.ts       schema do ambiente: VITE_DB_SCHEMA (planlifedrb ou planlifedrb_dev)
└── supabaseClient.ts  createClient(..., { db: { schema: APP_SCHEMA } })
```

## Como aplicar no Supabase

### 1. Criar o projeto
Crie o projeto em supabase.com (plano Free). Anote a **Project URL** e a **anon key**, em Project Settings → API.

### 2. Rodar as migrações
Use uma das duas opções.

- **SQL Editor (mais simples):** abra SQL Editor → New query, cole e rode **um arquivo por vez, na ordem** (001, 002, 003 e depois as datadas mais novas, como `20261201000001`).
- **Supabase CLI:**
  ```bash
  npx supabase login
  npx supabase link --project-ref SEU_REF
  npx supabase db push        # aplica supabase/migrations em ordem
  ```

### 3. Expor o schema na API
Project Settings → API → **Exposed schemas** → adicione `planlifedrb` e salve.
Não exponha `ecossistema`: ele guarda só o registro de apps e funções internas.

### 4. Configurar o Auth
Authentication → Providers → Email:

- **Confirm email:** ligado por padrão. O `authService` trata os dois casos: devolve `SIGNUP_PENDING_CONFIRMATION` e detecta a resposta "ofuscada" para e-mail já existente.
- **Minimum password length:** recomendado 8, igual à validação do front.

Em Authentication → URL Configuration, coloque a URL do site (Vercel) em **Site URL** e nos **Redirect URLs**.

### 5. Variáveis do front
Copie `apps/web/.env.example` para `apps/web/.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.

### 6. Conferir
No SQL Editor:

```sql
select tablename, rowsecurity from pg_tables where schemaname = 'planlifedrb';   -- 21 linhas, todas true
select slug, versao_termos_atual from ecossistema.apps;                         -- planlifedrb | 2026-11-28
```

## Homologação: schema `planlifedrb_dev` (ADR 0007)

O deploy de preview da branch `dev` usa o schema `planlifedrb_dev`, no mesmo projeto Supabase. Ele é um app a mais
do ecossistema (`ecossistema.apps.slug = 'planlifedrb_dev'`), com as mesmas tabelas e o mesmo RLS da produção.

1. **Aplicar as migrations de dev:** depois das migrations normais, rode no SQL Editor, na ordem, cada arquivo de
   `supabase/migrations-dev/`. Não aplique a do ecossistema de novo: ela é compartilhada e não tem cópia de dev.
2. **Expor o schema:** Project Settings → API → **Exposed schemas** → adicione `planlifedrb_dev` (além de `planlifedrb`).
3. **Redirect URLs:** em Authentication → URL Configuration, inclua a URL do preview da Vercel, por exemplo
   `https://plan-life-drb-git-dev-*.vercel.app/**`.
4. **Variáveis do Preview na Vercel:** `DB_SCHEMA=planlifedrb_dev`, `VITE_DB_SCHEMA=planlifedrb_dev`,
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e um `APP_SECRET` próprio do dev.
5. **Primeiro acesso:** no preview, use **Criar conta / ativar** com o mesmo e-mail e senha da produção. A conta é
   vinculada ao `planlifedrb_dev` e passa a ter dados próprios lá.

**Problemas já vistos na primeira configuração (2026-12-09):**
- `schema "planlifedrb_dev" does not exist`: os arquivos de `migrations-dev/` rodaram fora de ordem. Comece pelo `..._planlifedrb_schema.sql`.
- Vínculo falha com `406 PGRST106 Invalid schema: planlifedrb_dev`: o schema não foi salvo em **Exposed schemas**. Salve e rode `notify pgrst, 'reload schema';`.
- Tela logada que volta para o login em ~2 s, com 403 em `/api/*`: o front foi gerado sem `VITE_DB_SCHEMA`. Variável nova da Vercel só entra num build novo a partir do git; "Redeploy" de um deploy antigo pode manter as variáveis antigas.

**Migration nova:** crie em `migrations/`, rode `npm run render:dev -w supabase` e commite também o arquivo gerado.
O teste `tests/dev-schema.test.ts` falha no CI se `migrations-dev/` estiver desatualizado.

## Permissões: liberar a página `/docfilescode` (ADR 0008)

A página com telas, campos e código atual só abre para quem tem a permissão `docs_codigo` na tabela
`permissoes`. O app nunca grava nessa tabela; conceda pelo SQL Editor (troque o e-mail):

```sql
-- produção
insert into planlifedrb.permissoes (user_id, permissao)
select id, 'docs_codigo' from auth.users where email = 'seu-email@exemplo.com'
on conflict do nothing;

-- homologação (preview da dev)
insert into planlifedrb_dev.permissoes (user_id, permissao)
select id, 'docs_codigo' from auth.users where email = 'seu-email@exemplo.com'
on conflict do nothing;
```

Revogar: `delete from planlifedrb.permissoes where permissao = 'docs_codigo' and user_id = (select id from auth.users where email = '...');`
A migration `20261209000001_permissoes.sql` (e a cópia em `migrations-dev/`) precisa ter sido aplicada antes.

## Regras implementadas

| Regra | Onde |
|---|---|
| `allowed_apps` só em `raw_app_meta_data` | trigger `ecossistema_before_insert`; RPC de vínculo |
| Perfil + aceite de termos criados no cadastro | trigger `ecossistema_after_insert`. Precisa ser AFTER: no BEFORE a linha de `auth.users` ainda não existe e a FK do perfil falharia |
| `origin_app` desconhecido, termos não aceitos ou versão errada | cadastro rejeitado pela trigger |
| Vínculo de conta existente (cenário B) | `planlifedrb.vincular_usuario_existente` → `ecossistema.vincular_app` (SECURITY DEFINER, idempotente) |
| RLS: `auth.uid() = user_id` E `allowed_apps ? 'planlifedrb'` | as 19 tabelas de negócio, em USING e WITH CHECK |
| `vault_sessions` e `idempotency_keys` | REVOKE ALL from anon, authenticated + sem política — só service_role acessa |
| `perfis.notificacoes_geradas_em` | preenchida só pelo servidor; authenticated não tem GRANT de update nesta coluna |
| Filha apontando para pai de outro usuário | FKs compostas `(pai_id, user_id)` |
| Cofre e chave da IA | só o servidor escreve (o cliente não pode zerar o bloqueio do cofre) |
| Perfil | criado só por trigger/RPC; o usuário edita apenas `nome`, `fuso_horario` e `layout_inicio` |
| Layout do Início (`perfis.layout_inicio`) | `NULL` = padrão; CHECK `perfis_layout_inicio_formato` com a mesma regra de `apps/api/src/lib/home-layout.ts` (`^1:([A-Z][0-9a-f]){0,26}$` + letras únicas) |

**Versão dos termos:** a constante `TERMOS_VERSAO` em `authService.ts` deve ser igual a `ecossistema.apps.versao_termos_atual`. Para publicar termos novos, atualize os dois.

**Novo sistema** (ex.: `estoque`):
1. Crie o schema `estoque` com `estoque.perfis` no contrato documentado no topo da migração 001.
2. Rode `insert into ecossistema.apps(slug, nome, versao_termos_atual) values ('estoque', 'Estoque', 'v1')`.
3. Crie a RPC `estoque.vincular_usuario_existente` chamando `ecossistema.vincular_app('estoque', ...)`.

As triggers já funcionam para ele sem nenhuma alteração.

## Testes

```powershell
$env:PATH = "$PWD\.tools\node;$env:PATH"
npm test -w supabase          # roda os 36 testes
npm run validate -w supabase  # roda e regenera TESTVALIDATIONS.md (na raiz)
```

## Próxima etapa (ainda não feita)

A API Fastify (`apps/api`) ainda usa SQLite e autenticação própria. Para rodar com Supabase:

1. Trocar a camada `Database` por Postgres. Na Vercel, use a connection string do Supabase em **modo transaction pooler** (porta 6543).
2. Validar o JWT do Supabase no lugar das sessões próprias. Em cada request, executar as queries com `set local role authenticated` + `request.jwt.claims`, para o RLS valer também no servidor.
3. Trocar a sessão do cofre (hoje em memória) por um token cifrado de curta duração, porque serverless não guarda memória entre requests.
4. Trocar o agendador de notificações (`setInterval`) por um cron: Vercel Cron ou `pg_cron` do Supabase.
5. Ligar a tela de login a `cadastrarPlanLife` / `loginPlanLife`, exibindo o `ECOSYSTEM_NOTICE`.
