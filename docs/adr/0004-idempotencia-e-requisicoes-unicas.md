# ADR 0004 — Idempotência de escritas e requisições únicas (Idempotency-Key)

- **Data:** 2026-12-01
- **Status:** aceito
- **Depende de:** ADR 0001 (camada `Database`, `asUser`/`asService`, IA sem transação aberta), ADR 0003 (cron diário)

## Contexto

Rede instável faz o cliente perder respostas de requisições que **já foram executadas** no servidor.
Hoje (conferido no código em 2026-12-01):

- **Protegido por chave natural** (`ON CONFLICT` / `INSERT OR IGNORE` / upsert): check-in de hábito
  `(habit_id, date)`, `event_completions`, `event_exceptions`, `budgets (user_id, month, category)`,
  `ai_settings`, `vault_config`, notificações (`dedupe_key`). Repetir dá o mesmo estado.
- **Desprotegido:** todo `POST` de criação com id gerado no servidor (`randomUUID`): finanças
  (`/accounts`, `/transactions`, `/goals`, `/goals/:id/contributions`), hábitos (`POST /habits`),
  rotina (`/events`, `/plans/study` — este cria vários eventos), cofre (`/vault/entries`) e,
  principalmente, **`POST /ai/chat`**: numa só mensagem o agente (`agent.ts`) pode executar várias tools que
  criam eventos/transações, intercaladas com chamadas ao LLM. Repetir duplica tudo.
- O front (`apps/web/src/api/hooks.ts`) só reenvia **queries** com `status === 0`; mutações não têm retry
  automático. A duplicação hoje vem de clique repetido e de "tentar de novo" manual depois de um timeout.
- Na Vercel (ADR 0001) a função pode ser **morta no `maxDuration`** no meio de um `/ai/chat`.
- `PATCH` (semântica de "definir campos") e `DELETE` já são idempotentes no estado; o segundo `DELETE` só
  muda o código de resposta (404).
- **Cadastro** (`authService.ts` + triggers de `20261128000001_ecossistema.sql`): criação de usuário + perfil é
  atômica e o e-mail é único no GoTrue — não há duplicidade nem estado parcial. O problema é de UX: se o
  `signUp` concluiu mas a resposta se perdeu (com *Confirm email* desligado), o retry cai no cenário C
  (`ALREADY_ACTIVE`), o código faz `dropSession` e manda o usuário "fazer login", embora a senha já tenha sido
  conferida. O mesmo acontece quando a RPC vinculou (cenário B) e o `refreshSession` falhou.

## Decisão

### 1. Header `Idempotency-Key` obrigatório nas rotas de criação e no chat da IA

- Valor: UUID (validado com `z.string().uuid()`), gerado pelo **front** e reutilizado em qualquer reenvio da
  mesma intenção. Escopo: `(user_id, key)`.
- **Obrigatório** (400 `IDEMPOTENCY_KEY_REQUIRED` se ausente/malformado) em:
  `POST /finance/accounts`, `/finance/transactions`, `/finance/goals`, `/finance/goals/:id/contributions`,
  `POST /habits`, `POST /routine/events`, `POST /routine/plans/study`, `POST /vault/entries`, `POST /ai/chat`.
  Toda nova rota `POST` que cria recurso com id do servidor entra nesta lista (checklist do PL-001a).
- Ignorado nas demais rotas. Rotas já idempotentes por chave natural continuam como estão.
  `POST /finance/budgets/copy` só entra se, no porte, não for upsert por chave natural.
- Obrigatório (e não opcional) porque o único cliente é o nosso front: opcional seria esquecido e a proteção
  viraria decorativa.

### 2. Tabela `planlifedrb.idempotency_keys`

```
user_id        uuid        not null references auth.users on delete cascade
key            uuid        not null
route          text        not null            -- método + padrão da rota, ex.: 'POST /finance/transactions'
request_hash   text        not null            -- HMAC-SHA256(subKey(APP_SECRET,'idempotency'), route + JSON canônico do corpo)
status         text        not null check (status in ('in_progress','completed','interrupted'))
status_code    smallint
response       jsonb                           -- null para rotas do Cofre (ver §5)
resource_id    uuid                            -- id criado (usado no replay do Cofre)
partial_actions jsonb      not null default '[]'  -- só /ai/chat
locked_until   timestamptz                     -- só /ai/chat
created_at     timestamptz not null default now()
primary key (user_id, key)
```

- RLS habilitado, **sem política para `authenticated`** e `revoke all` de `anon`/`authenticated` (mesmo padrão de
  `vault_sessions`). O PostgREST não enxerga a tabela.
- `request_hash` é **HMAC**, não SHA-256 puro: o corpo do Cofre contém senha, e um hash puro seria uma impressão
  digital quebrável offline.
- Acesso: pela própria camada `Database`, com o role da conexão (ver §3). Nenhum serviço de negócio toca a tabela.

### 3. Rotas CRUD: chave gravada **na mesma transação** da escrita

Helper único na API, `idempotent(req, reply, { route }, fn)`, usado explicitamente em cada rota da lista
(não um hook global, porque precisa do resultado do handler):

1. Abre **uma** transação `asUser`. Antes de `SET LOCAL ROLE authenticated` (ou com `RESET ROLE`/`SET LOCAL ROLE`
   de volta ao role da conexão dentro da mesma transação), executa
   `insert into idempotency_keys (...) values (..., 'in_progress') on conflict do nothing returning`.
2. Sem linha retornada → `select` da existente:
   - `route`/`request_hash` diferentes → **422 `IDEMPOTENCY_KEY_REUSED`**.
   - `completed` → devolve `status_code` + `response` salvos, header `Idempotency-Replayed: true`, sem executar nada.
3. Com linha → executa `fn()` **na mesma transação** (o serviço reutiliza a transação ambiente — ver §6), grava
   `status='completed'`, `status_code`, `response`, `resource_id` e faz commit.
4. Erro em `fn()` → rollback: a chave some junto com a escrita; o retry reexecuta (resultado determinístico,
   inclusive o mesmo 4xx). **Só sucesso fica gravado.**

Concorrência: o segundo request com a mesma chave **bloqueia no índice único** até o primeiro terminar; aí o
`on conflict` não insere, ele lê a linha `completed` e faz replay. Se o primeiro deu rollback, o segundo
insere e executa. Não há 409 no caminho CRUD — a espera é do tamanho de uma transação curta.

### 4. `POST /ai/chat`: reserva com lease em duas fases

A chamada ao LLM não pode ficar dentro de transação (ADR 0001 §2), e as tools escrevem **entre** chamadas ao LLM.
Não dá para ser atômico; dá para ser **no máximo uma vez, e quando interrompido, transparente**.

1. **Reserva** (transação curta): insere `status='in_progress'`, `locked_until = now() + AI_IDEMPOTENCY_LEASE`
   (padrão: `maxDuration` da função + 30 s). Conflito:
   - hash diferente → 422; `completed` → replay;
   - `in_progress` com lease válido → **409 `IDEMPOTENCY_IN_PROGRESS`** (o front mostra "ainda processando" e
     consulta de novo com a mesma chave após alguns segundos);
   - `in_progress` com lease vencido, ou `interrupted` → **409 `IDEMPOTENCY_INTERRUPTED`** com
     `partial_actions` no corpo. **Nunca reexecuta** — o LLM não é determinístico e repetir criaria itens
     diferentes dos já criados.
2. **Tools que mudam dados**: cada execução roda numa transação curta que faz a escrita do serviço **e**
   `partial_actions = partial_actions || <ação>` na linha da chave, juntas. Assim, se a função morrer, a lista de
   ações já executadas é exata.
3. **Conclusão** (transação curta): grava as mensagens em `ai_messages`, `updated_at` da conversa e a chave como
   `completed` com a resposta completa.
4. **Erro tratado** (provedor falhou, timeout do fetch):
   - nenhuma ação mutante executada → apaga a reserva (o retry pode rodar de novo, não há efeito a duplicar);
   - alguma executada → marca `interrupted`, responde 502 com `partial_actions`.
5. **Processo morto** (kill no `maxDuration`, crash): a linha fica `in_progress` até o lease vencer; depois disso
   qualquer retry recebe `IDEMPOTENCY_INTERRUPTED` com as ações registradas. O usuário vê o que foi feito e manda
   uma **nova** mensagem (nova chave) se quiser continuar. A conversa nova criada antes do LLM pode ficar sem
   mensagens — aceito.
   **Decisão do dono (2026-12-01):** no chat interrompido, só mostrar a lista das ações executadas. Não haverá
   botão "desfazer essas ações".

### 5. Cofre

- `POST /vault/entries` usa o helper, mas **não grava `response`** (a resposta pode conter `generatedPassword`).
  Grava só `resource_id`; o replay relê a entrada pelo caminho normal (`getEntry`, mascarada, exige
  `X-Vault-Token` válido) e devolve **sem** `generatedPassword` — o usuário revela pela ação normal.
- Corpo do Cofre nunca vai para log nem para `response`; `request_hash` é HMAC (§2).
- Demais rotas do Cofre (`setup`, `unlock`, `lock`, `master`) ficam fora: ou já são idempotentes por chave
  natural, ou repetir é seguro (novo `unlock` substitui a sessão — uma por usuário, ADR 0002).

### 6. Requisito na camada `Database` (entra no PL-006)

- `transaction`/`asUser`/`asService` chamados **dentro** de uma transação ativa reutilizam a transação ambiente
  (`AsyncLocalStorage`), sem abrir conexão nova nem savepoint. Necessário para o helper envolver o serviço e para
  as tools da IA gravarem ação + escrita juntas.
- Método interno para executar SQL de idempotência com o role da conexão dentro de uma transação `asUser`, com
  teste provando que `authenticated` continua sem acesso à tabela e que o RLS do restante da transação vale.

### 7. Retenção

TTL de 24 h. O cron diário do ADR 0003 apaga `idempotency_keys` com `created_at < now() - interval '24 hours'`
(via `asService`). Chave reutilizada após a limpeza é tratada como nova — aceitável, o front gera chaves novas
por intenção.

### 8. Front

- `api()` aceita `idempotencyKey` e envia o header. Hooks de mutação de criação geram a chave **uma vez por
  intenção** (ao abrir o formulário / ao enviar a mensagem) e a reutilizam em retry; a chave é descartada no
  sucesso, ao fechar o formulário ou quando o conteúdo muda.
- Mutações com chave podem ter **1 retry automático** em `status === 0` (agora seguro).
- Botões de envio desabilitados durante a mutação.
- Chat: estados "processando" (409 `IN_PROGRESS`, com nova tentativa automática curta) e "interrompido"
  (`INTERRUPTED`: mostra as ações executadas e libera nova mensagem). Spec visual do designer.
- `DELETE` repetido que volta 404 após um timeout é tratado como sucesso no front.
- CORS de dev (`CORS_ORIGIN`) passa a permitir o header `Idempotency-Key` e expor `Idempotency-Replayed`.

### 9. Cadastro (`authService.ts`)

- Cenário C (`ALREADY_ACTIVE`) **depois de `signInWithPassword` ter dado certo**: a senha foi conferida, então o
  resultado vira **`LOGIN_OK`** mantendo a sessão (sem `dropSession`), desde que o JWT traga `planlifedrb` em
  `allowed_apps` (se não trouxer, um `refreshSession`; persistindo, `ERROR` + `dropSession`).
- Isso cobre também o caso "RPC vinculou, `refreshSession` falhou": o retry cai em C e vira login.
- Com *Confirm email* ligado (configuração de produção, PL-010), o retry segue mostrando `EMAIL_NOT_CONFIRMED` — correto.

## Alternativas consideradas

- **IDs gerados pelo cliente + `INSERT ... ON CONFLICT (id) DO NOTHING`.** Prós: sem tabela nova, simples para
  CRUD. Contras: não resolve `/ai/chat` (as tools criam vários registros com ids do servidor) nem
  `/plans/study` (vários eventos); "corpo diferente com o mesmo id" passa em silêncio; a resposta do retry
  precisa ser reconstruída rota a rota; muda o contrato de todos os schemas Zod de criação; um id escolhido pelo
  cliente vira AAD da criptografia do Cofre (`aad.entry(id)`). **Rejeitada** como mecanismo geral.
- **Header opcional.** Menos atrito em testes/curl, mas a proteção some em silêncio quando alguém esquece.
  **Rejeitada** (o único cliente é o nosso).
- **Chave fora da transação da escrita** (gravar depois do commit). Abre janela em que a escrita aconteceu e a
  chave não — exatamente o caso que queremos cobrir. **Rejeitada.**
- **Tabela acessível ao `authenticated` com política `_owner`.** Mais simples de usar via `asUser`, mas exporia a
  tabela no PostgREST e permitiria ao usuário forjar o próprio cache de replay. **Rejeitada.**
- **Reexecutar `/ai/chat` após lease vencido.** Reaproveitaria a chave, mas duplicaria efeitos com tools
  diferentes (LLM não determinístico). **Rejeitada**; preferimos expor o que foi feito.
- **Dedupe só no front (botão desabilitado).** Necessário, mas não cobre resposta perdida. **Complementar**, não substituto.

## Consequências

- Mais fácil: retry seguro em toda criação, inclusive retry automático em falha de rede; o usuário nunca vê
  duplicata por clique duplo ou timeout; chat da IA nunca reexecuta ações às cegas.
- Mais difícil: toda rota de criação passa pelo helper; testes de rota precisam enviar a chave (helper de teste);
  `Database` ganha transação ambiente; o chat da IA ganha estados novos no front.
- Sem dependência nova (`node:crypto` para HMAC e UUID; `AsyncLocalStorage` é built-in).
- Uma migration nova (`idempotency_keys`) e mais uma limpeza no cron diário.
- Tarefas: PL-016 a PL-022 no `docs/backlog.md`, executadas **junto com o porte para Postgres**
  (PL-006, PL-001a, PL-001b) para não reescrever as mesmas rotas duas vezes.
