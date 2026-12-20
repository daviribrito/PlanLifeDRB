# ADR 0010 — Chaves de API, login OAuth e servidor MCP para assistentes de IA

- **Data:** 2026-12-20
- **Status:** aceito (pedido do dono em 2026-12-20), aguardando QA na homologação
- **Depende de:** ADR 0001 (Supabase + Vercel), ADR 0007 (schema por ambiente), ADR 0009 (limite de requisições)

## Contexto

- O dono quer que um assistente de IA com agente (Claude) leia a rotina dele e organize semana, dia e mês:
  criar eventos, planos de estudo e hábitos.
- Até aqui a API só aceitava o access token do Supabase (JWT, expira em 1 h, preso ao navegador).
  Não havia como um programa externo entrar.
- O assistente interno já tinha ~20 ferramentas (`modules/ai/tools.ts`) que chamam os mesmos serviços das
  rotas HTTP, sem o Cofre. É a base natural para expor ao Claude.
- Conectores personalizados do Claude aceitam OAuth 2.0 (com registro dinâmico de cliente) ou nenhuma
  autenticação. Chave fixa no cabeçalho ainda é beta para poucas organizações, e chave na URL é proibida.

## Decisão

1. **Chave de API pessoal** (`pld_` + 256 bits aleatórios), gerada em **Ajustes → Integrações**. Serve para o
   Claude Code, scripts e outros agentes, no cabeçalho `Authorization: Bearer`.
   - Guardada só como SHA-256 em `planlifedrb.api_keys`; a chave em texto aparece uma vez, na criação.
   - Nome, validade opcional (30/90/365 dias), último uso (gravado no máximo 1x/min), revogação.
   - No máximo 10 chaves ativas por usuário.
2. **Escopos:** `read` (sempre), `write` (criar/alterar/excluir) e `finance` (rotas e ferramentas de finanças).
3. **O que uma chave alcança** (`lib/api-keys.ts`, lista de permitidos): `/api/mcp`, `GET /api/auth/me`,
   `/api/routine`, `/api/habits`, `/api/notifications`, `/api/dashboard`, `/api/version` e, com `finance`,
   `/api/finance`. **Nunca**: Cofre, configuração e chat da IA, página de código, gestão de chaves e a
   aprovação do OAuth. Escrita sem `write` responde 403 `INSUFFICIENT_SCOPE`; rota fora da lista, 403
   `API_KEY_NOT_ALLOWED`. `require-auth` decide pelo prefixo do Bearer: `pld_`/`pldo_` é chave, o resto é JWT.
4. **Servidor MCP** em `POST /api/mcp` (Streamable HTTP, sem estado, só JSON). Métodos: `initialize`, `ping`,
   `tools/list`, `tools/call` e notificações. As ferramentas são as do assistente interno, filtradas pelos
   escopos (sem `write` somem as que alteram dados; sem `finance` somem as de finanças e o saldo do
   `get_overview`). Sem credencial responde 401 com `WWW-Authenticate: Bearer resource_metadata=…` (RFC 9728).
5. **Servidor OAuth 2.1 próprio**, mínimo, para o conector do Claude:
   - Metadados: `/.well-known/oauth-protected-resource` e `/.well-known/oauth-authorization-server`
     (rewrites novos no `vercel.json`).
   - Registro dinâmico (RFC 7591) em `/api/oauth/register`: só clientes públicos, `redirect_uris` https ou
     http em loopback (o Claude Code usa `http://localhost:<porta>/callback`; a porta pode variar).
   - Autorização na tela do app `/oauth/authorize`: o usuário entra com a sessão normal do Supabase, vê quem
     pede, para onde volta e os escopos (pode tirar, nunca acrescentar) e aprova ou recusa. Pedido com app ou
     retorno não registrados mostra erro na tela, sem redirecionar. A tela não pode ser aberta em iframe.
   - Token (`/api/oauth/token`, form-urlencoded): PKCE S256 obrigatório; código de uso único (5 min); token de
     acesso `pldo_` de 1 h guardado em `api_keys` (origem `oauth`); refresh `pldr_` de 30 dias, trocado a cada
     uso. Reusar um refresh já trocado revoga todo o acesso daquele app.
   - Ajustes lista os apps conectados e permite desconectar.
   - Descartado: Supabase como servidor OAuth (exigiria configuração fora do repositório e prenderia o
     fluxo ao painel); chave fixa no conector (beta, e a chave valeria para a organização inteira).
6. **Tabelas** (`20261220000001_api_keys_oauth.sql`): `api_keys`, `oauth_clients`, `oauth_codes`,
   `oauth_refresh_tokens`. RLS ligado, `REVOKE ALL` de `anon`/`authenticated`, sem política: só a API (service
   role) mexe, sempre filtrando por `user_id`.
7. **Endereço público**: `PUBLIC_URL` (opcional). Sem ela, a API deduz de `Host` e `X-Forwarded-Proto`.

## Consequências

- Para o Claude chegar ao MCP, o domínio de produção precisa responder sem a proteção de login da Vercel
  (Deployment Protection). Confira abrindo `/api/health` numa janela anônima.
- O limite por usuário (ADR 0009) vale também para chave e MCP.
- Uma chave vazada dá acesso ao que os escopos dela permitem até ser revogada; o Cofre continua fora.
- Ferramenta nova no assistente aparece no MCP automaticamente. Se ela mexer em finanças, inclua o nome em
  `FINANCE_TOOLS` (`modules/integrations/mcp.ts`).
