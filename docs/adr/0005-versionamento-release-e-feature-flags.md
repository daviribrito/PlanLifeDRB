# ADR 0005 — Versionamento, build, canal de release e feature flags

- **Data:** 2026-12-01
- **Status:** aceito
- **Depende de:** ADR 0001 (deploy único Vercel + Supabase), ADR 0003 (notificações sob demanda), ADR 0004 (idempotência)
- **Tarefas:** PL-024 (mecanismo de versão e flags), PL-025 (páginas `/version` e `/guide`)

## Contexto

- Os quatro `package.json` (raiz, `apps/api`, `apps/web`, `supabase`) estão em `0.1.0` e ninguém muda isso.
  Não há changelog, não há como saber qual código está rodando, e o front não tem como avisar que uma aba
  aberta ficou para trás depois de um deploy.
- **O projeto não é repositório git hoje.** Não dá para usar hash de commit como identificador de build
  localmente. Na Vercel, se o projeto for ligado a um repositório, há o SHA do commit; se o deploy for feito
  pela CLI a partir da pasta, não há. **Resposta do dono (2026-12-01): a Vercel será ligada a um repositório
  GitHub** — em produção e preview o build usa o SHA do commit (§2, item 1); o hash de conteúdo (§2, item 2)
  continua valendo para builds locais. Criar o repositório: PL-035.
- **Não existe feature flag no código** (conferido em 2026-12-01: busca por `flag`/`feature` em `apps/*/src`
  não encontra nada; o único uso de `import.meta.env` é URL da API e do Supabase). Mesmo assim já há
  mudanças que precisam ser ligadas aos poucos: a idempotência obrigatória (ADR 0004) quebra qualquer cliente
  que não mande o header; o layout do Início salvo na conta (PL-023) não serve para nada sem o editor no
  front; o assistente de IA depende de um provedor externo que pode falhar ou custar caro.
- O dono pediu duas páginas no app: `/version` (técnica) e `/guide` (usuário final), com conteúdo vindo de
  `docs/produto/` importado no build.

## Decisão

### 1. Versão do produto — SemVer `MAJOR.MINOR.PATCH`, uma só para o sistema

- **Uma versão para o produto inteiro** (API + front + migrations). Eles são publicados juntos num único
  deploy (ADR 0001), então versões separadas só gerariam a pergunta "qual combinação está no ar?".
- **Fonte única:** campo `version` do `package.json` da **raiz**. Os `package.json` dos workspaces passam a
  ter o mesmo valor, copiado por um script (`scripts/sync-version`), nunca editados à mão. Um teste/checagem
  falha se algum workspace divergir da raiz.
- **Regras de incremento** (a primeira que se aplica vence):

| Sobe | Quando | Exemplos |
|---|---|---|
| **MAJOR** | Quebra de contrato: rota/campo da API removido ou com significado diferente; header passa a ser obrigatório; migration que apaga/transforma dados sem volta; o usuário precisa refazer algo (novo login, reconfigurar o Cofre, perder preferência). | Troca da auth própria pelo Supabase Auth; `Idempotency-Key` obrigatório; IDs mudando para os do `auth.users`. |
| **MINOR** | Capacidade nova visível ao usuário ou rota/campo novo **aditivo**; flag ligada por padrão em produção; migration aditiva (tabela/coluna nova). | `homeLayout` no `/api/auth/me`; widgets móveis no Início; páginas `/version` e `/guide`. |
| **PATCH** | Correção de bug, refatoração, desempenho, ajuste visual ou de acessibilidade **sem capacidade nova** e sem mudar contrato. | Refatoração de desempenho/memória; correção do pop-up da IA; revisão de paleta e ícones para contraste AA. |

- **Enquanto `MAJOR = 0`** (antes da primeira ida para produção) o contrato é instável por definição:
  o que seria MAJOR sobe **MINOR** e entra no changelog com a marca **QUEBRA**. Isso é o que o próprio SemVer
  permite em `0.y.z`.
- **`1.0.0` = primeiro deploy de produção** em Vercel + Supabase, com ADRs 0001–0004 implementados
  (Supabase Auth, Postgres, Cofre sem memória, notificações sob demanda, idempotência). Esse corte já
  carrega as quebras de contrato acumuladas.
- **Pré-lançamento** opcional com sufixo SemVer (`1.1.0-beta.1`) quando quisermos publicar algo para o dono
  testar em produção antes de considerar estável.

### 2. Build — identificador gerado no build, sem depender de git

- Formato (metadado de build do SemVer, só `[0-9A-Za-z.-]`): **`<AAAAMMDD>T<HHMM>Z.<hash7>`**, em UTC.
  Exemplo: `20261201T1430Z.3f9a1c2`. Versão completa exibida: `0.2.0+20261201T1430Z.3f9a1c2`.
- `hash7`:
  1. os 7 primeiros caracteres do SHA do commit, **se** o ambiente de build informar um (deploy via Git na Vercel —
     **caminho oficial de produção**, decidido em 2026-12-01);
  2. senão, os 7 primeiros hex do **SHA-256 do conteúdo** dos fontes: `apps/api/src`, `apps/web/src`,
     `supabase/migrations`, `docs/produto`, `package.json` e `package-lock.json` da raiz (arquivos em ordem
     alfabética de caminho, caminho + conteúdo no hash). Mesmo código ⇒ mesmo hash, em qualquer máquina.
- Gerado **uma vez por build** por um script (`scripts/build-info`) que escreve `build-info.json` na raiz
  (fora do controle de versão, recriado a cada build): `{ version, build, channel, builtAt }`.
  `builtAt` é ISO 8601 UTC.
- **Front:** o Vite injeta os quatro valores como constantes de compilação (`define`), lidos de `build-info.json`.
  Não vão para `VITE_*` (não são configuração, são fatos do build).
- **API:** lê o mesmo `build-info.json` no boot (embutido no bundle da função); sem o arquivo (dev/testes),
  usa `version` do `package.json`, `build = "dev"`, `channel = "dev"`.

### 3. Canal de release

Derivado, nunca digitado à mão:

| Canal | Quando |
|---|---|
| `dev` | Build local / testes. |
| `preview` | Deploy de preview da Vercel (banco que **não** é o de produção — ADR 0001 §6). |
| `beta` | Produção com versão `0.y.z` ou com sufixo de pré-lançamento (`-beta.N`). |
| `estável` | Produção com versão `≥ 1.0.0` sem sufixo. |

O ambiente vem da variável de ambiente que a própria Vercel define para distinguir produção/preview;
sem ela, `dev`.

### 4. Exposição da versão

- **`GET /api/health`** continua público e **sem versão** (`{ status, time }`): não entregamos a um
  visitante anônimo qual versão está no ar.
- **Nova `GET /api/version`** — **exige login** — responde
  `{ version, build, channel, builtAt, flags: { <chave>: boolean } }`. Zod na resposta e teste.
- O front compara o `build` dele com o da API. Se diferirem (aba aberta antes de um deploy), mostra um aviso
  discreto "Nova versão disponível — recarregar". Sem polling extra: a checagem acontece quando o app já
  busca `/api/version` no boot e ao voltar o foco para a aba.

### 5. Feature flags — lista tipada no código, estado por ambiente

- **Definição única** num módulo puro compartilhado (`flags.ts`, sem I/O; mesmo espírito de
  `lib/home-layout.ts`; se surgir o `packages/shared`, ele mora lá). Cada flag tem:
  `chave` (snake_case, PT-BR), `descricao`, `padrao` (boolean), `tipo` (`lancamento` = temporária |
  `interruptor` = permanente, para desligar algo em emergência), `adr`, `dono`, `remover_em` (versão prevista,
  só para `lancamento`).
- **Estado por ambiente:** uma única variável de ambiente **não sensível** na API com pares
  `chave=on|off` separados por vírgula. Chave desconhecida ou valor inválido ⇒ log de aviso e uso do padrão
  (nunca derruba o boot). O que não está na variável usa o padrão do código.
- **Padrão por ambiente (`padraoPorAmbiente`, implementado no PL-024):** `padrao` é o valor de **produção**;
  o campo opcional `padraoPorAmbiente: { dev?, preview? }` sobrescreve o padrão nesses canais. Precedência:
  **variável de ambiente > `padraoPorAmbiente[canal]` > `padrao`**. Uso atual: `inicio_layout_personalizavel`
  (`padrao: off`, `dev: on` — o dono testa o editor localmente) e `notificacoes_sob_demanda`
  (`padrao: on`, `dev: off` — localmente ainda roda o agendador contínuo). Não serve para enfraquecer segurança
  em nenhum canal (mesma regra abaixo).
- **Quem decide é o servidor.** O front recebe o estado em `GET /api/version` e só esconde/mostra UI; toda
  regra protegida por flag é **também** verificada na API (rota desligada ⇒ `404 FEATURE_DISABLED`).
  O cliente nunca envia nem sobrescreve flag.
- Mudar flag hoje = mudar a variável na Vercel + **redeploy**. Futuro (fora de escopo agora): Vercel Edge
  Config para trocar sem redeploy, mantendo a mesma lista tipada como contrato e os mesmos padrões.
- **Flag nunca enfraquece segurança.** Não existe flag para desligar senha mestre, 2FA, RLS, cifragem,
  `redact` de log ou isolamento entre usuários. Mecanismos de segurança mudam por ADR e deploy, não por chave.
- Flag de `lancamento` vive no máximo **duas versões MINOR** depois de ligada por padrão; depois o código
  condicional é removido (PATCH) e a chave sai da lista.

### 6. Flags existentes/previstas

| Chave | Tipo | Padrão hoje | O que liga | ADR / tarefa | Remover em |
|---|---|---|---|---|---|
| `idempotencia_obrigatoria` | lançamento | `off` | `Idempotency-Key` passa de "honrado se enviado" para **obrigatório** (400 sem ele) nas rotas do ADR 0004 §1. Com `off`, a chave é aceita e respeitada, mas não exigida. | ADR 0004 · PL-017..PL-020 | Ligada na `1.0.0`; removida na `1.2.0` (vira comportamento fixo). |
| `inicio_layout_personalizavel` | lançamento | `off` | Widgets do Início móveis/redimensionáveis e layout salvo na conta (`homeLayout`). Com `off`, o Início usa o layout padrão e o campo continua aceito pela API. | PL-023 + front | Duas MINOR após ligar. |
| `notificacoes_sob_demanda` | lançamento | `off` (dev) / **`on` obrigatório em produção** | Geração de avisos ao consultar a lista/contagem/Início com intervalo mínimo por usuário, no lugar do agendador contínuo. | ADR 0003 · PL-003 | Quando o agendador contínuo for apagado. |
| `assistente_ia` | interruptor | `on` | Botão e painel do assistente; rotas `/api/ai/chat` e de conversa. Com `off`, o botão some e as rotas respondem `404 FEATURE_DISABLED`; dados e configurações ficam preservados. | ADR 0001 | Permanente. |

Fica **explicitamente fora** de flag: sessões do Cofre persistidas (ADR 0002 — segurança, muda por deploy);
troca de auth para Supabase (quebra de contrato, entra na `1.0.0`).

### 7. Changelog e conteúdo das páginas

- `CHANGELOG.md` na raiz, formato *Keep a Changelog* em PT-BR, seções `Adicionado`, `Alterado`,
  `Obsoleto`, `Removido`, `Corrigido`, `Segurança`. O topo sempre tem **`[Não lançado]`**: tudo que está
  em desenvolvimento ou em QA entra ali, nunca numa versão.
- **Uma mudança só entra numa versão depois de aprovada pelo QA.** Mudança atrás de flag `off` pode ser
  lançada (o código está no ar), mas o changelog diz "atrás da flag `x`, desligada".
- **Quem vê as páginas (decisão do dono, 2026-12-01):** `/version` e `/guide` ficam visíveis para **qualquer
  usuário logado**, sem perfil técnico — o projeto é também peça de portfólio para mostrar o conhecimento de
  desenvolvimento. A regra continua centralizada em `canViewDocs` (`apps/web/src/lib/docs-access.ts`); o
  comentário "pergunta pendente" daquele arquivo deve ser trocado por referência a este parágrafo (PL-031).
  O conteúdo só é baixado depois do login (chunks sob demanda, BUG-QA-C3 verificado); quem souber a URL do
  chunk ainda consegue baixá-lo — aceito, pois o conteúdo não tem segredo (regra de redação abaixo).
- `docs/produto/version.md` (página `/version`) e `docs/produto/guia.md` (página `/guide`) são importados
  no build. Marcadores dinâmicos: `{{version}}`, `{{build}}`, `{{channel}}`, `{{date}}` e `{{flags}}`
  (tabela gerada a partir da lista tipada + estado atual). A página `/version` é **só produção**: nada de
  instruções de ambiente local, nomes de variáveis secretas ou detalhes exploráveis.

### 8. Checklist de release (quem corta a versão: dev-senior, com aprovação do CTO)

1. QA aprovou tudo que sai de `[Não lançado]`.
2. Decidir o incremento pelas regras do §1 (o maior entre as mudanças vence).
3. Mover os itens para `## [X.Y.Z] — AAAA-MM-DD` no `CHANGELOG.md`.
4. Atualizar `version` na raiz e rodar a sincronização dos workspaces.
5. Atualizar `docs/produto/version.md` (resumo da versão, tabela de estado) e `docs/produto/guia.md` se o uso mudou.
6. Build; conferir em `/version` que versão, build e canal batem.

## Alternativas consideradas

- **Versão por pacote (API, web, supabase separados)** — inútil com deploy único; multiplica a pergunta
  "o que está no ar". **Rejeitada.**
- **Build = número sequencial** — exige um contador persistido entre máquinas/builds; sem git e sem CI não
  há onde guardar com segurança. **Rejeitada.** Data UTC ordena; hash de conteúdo identifica.
- **Build = só data/hora** — dois builds do mesmo código ficam diferentes e dois códigos diferentes no mesmo
  minuto ficam iguais. **Rejeitada** sozinha; combinada com o hash, ok.
- **Versão por CalVer (`2026.12.1`)** — boa para app sem contrato público, mas perde a informação "isso
  quebra?" que o SemVer dá e que o ADR 0004 tornou importante. **Rejeitada.**
- **Serviço de flags (LaunchDarkly, Unleash, PostHog)** — dependência e conta nova para quatro flags de um
  sistema pessoal. **Rejeitada.** Edge Config da Vercel fica como evolução natural, sem trocar o contrato.
- **Flags no front via `VITE_*`** — exigiria rebuild para mudar e criaria duas fontes de verdade (front e API
  discordando). **Rejeitada.**
- **Versão no `/api/health` público** — facilita a vida de quem procura versões vulneráveis. **Rejeitada.**

## Consequências

- Mais fácil: saber exatamente o que está no ar; detectar aba desatualizada; ligar a idempotência e o novo
  Início sem deploy coordenado com o front; desligar a IA numa emergência.
- Mais difícil: toda entrega passa a tocar `CHANGELOG.md`; flag de lançamento tem prazo para morrer e isso
  precisa ser cobrado no backlog.
- Nenhuma dependência nova (hash com `node:crypto`, `define` do Vite já existe).
- Versão atual decidida neste ADR: **`0.1.1`** (ver `CHANGELOG.md`). O próximo corte previsto é **`0.2.0`**
  (layout personalizável do Início + páginas `/version` e `/guide` + mecanismo de versão/flags).
