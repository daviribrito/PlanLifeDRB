# Cronologia do sistema — erros, análises e ações

Registro dos erros que o PlanLifeDRB enfrentou, em ordem de tempo, com a evidência observada, a análise feita, a ação tomada e os 5 porquês de cada incidente.

- **Período coberto:** 2026-11-23 a 2026-12-08
- **Fontes:** histórico do git (`git log`), arquivos em `docs/bugs/`, logs de runtime da Vercel e testes feitos no navegador durante os incidentes
- **Como ler:** a [linha do tempo](#1-linha-do-tempo) dá a visão geral. A [seção 3](#3-incidentes-de-produção--2026-12-08) detalha cada incidente de produção. A [seção 4](#4-causas-raiz-comuns) junta as causas que se repetem e o que falta fazer para evitar que voltem.

---

## 1. Linha do tempo

| Data e hora (BRT) | Evento | Tipo | Referência |
|---|---|---|---|
| 2026-11-23 01:40 | Primeira versão do sistema (PlanLife 2.0) | marco | `73177bb` |
| 2026-11-23 02:02 | Login com chave mestra + 2FA, dados cifrados | marco | `b39fdee` |
| 2026-12-01 a 12-07 | 31 bugs encontrados pelo QA antes da produção (A1 a O1) | bugs de QA | [seção 2](#2-bugs-encontrados-pelo-qa-antes-da-produção) |
| 2026-12-08 00:37 | Commit inicial no GitHub, v0.1.0 | marco | `8690888` |
| 2026-12-08 12:01 | Migração para Supabase/Postgres + primeiro deploy na Vercel | marco | `40793bb` |
| 2026-12-08 12:11 | INC-01 — tela de login trava sem mensagem quando o Supabase falha | incidente | `7d6908e` |
| 2026-12-08 12:15 | INC-02 — build quebra: npm 11 bloqueia o script de instalação do esbuild | incidente | `7a4c017` |
| 2026-12-08 12:27 a 22:34 | INC-03 — API dá 404/500 por configuração errada do projeto na Vercel (monorepo) | incidente | 8 commits, último `2e20494` |
| 2026-12-08 18:44 a 19:10 | Serviços migrados de SQLite para Postgres (PL-006) | marco | `aae8c87`, `75e2550` |
| 2026-12-08 22:42 | INC-04 — função cai: `node:sqlite` não existe no Node 20 da Vercel | incidente | `9e5d8bc`, `d47b9fe` |
| 2026-12-08 22:57 | INC-05 — função cai: `ERR_REQUIRE_ESM` (bundle CommonJS importando ESM) | incidente | `241d2fe` |
| 2026-12-08 23:08 | INC-06 — front entra em loop de requests 401 e de logout | incidente | `f6a2607` |
| 2026-12-08 23:16 | INC-07 — API recusa token válido (401): segredo HS256 vs. token ES256 | incidente | `6004a67` |
| 2026-12-08 23:24 | INC-08 — API dá 500: timeout ao conectar no Postgres | incidente | `30fc4d5` |
| 2026-12-08 23:30 | Sistema em produção funcionando: login, Início e rotas da API com 200 | marco | — |
| 2026-12-08 | INC-09 — 2 testes do front desatualizados desde a migração | dívida de teste | `53f99fb` |
| 2026-12-10 | INC-10 — Cofre volta a trancar: sessão em memória numa função serverless | incidente | branch `dev` |

---

## 2. Bugs encontrados pelo QA antes da produção

Entre 01/12 e 07/12 o QA abriu 31 bugs. Cada um tem passos para reproduzir, esperado e obtido no próprio arquivo em `docs/bugs/`. Aqui eles estão agrupados por causa, com os 5 porquês de cada grupo. Esses porquês foram montados depois, a partir dos arquivos de bug; não foram feitos na hora.

### 2.1 Índice

| Bug | Data | Resumo | Severidade | Área | Status |
|---|---|---|---|---|---|
| [A1](bugs/BUG-QA-A1-until-corrompido-weekly-lanca.md) | 12-01 | `until` inválido na recorrência derruba a agenda | baixa | api | verificado |
| [A2](bugs/BUG-QA-A2-vault-expiresAt-expirada.md) | 12-01 | `expiresAt` da sessão do Cofre devolve data vencida | baixa | api | **aberto** |
| [B1](bugs/BUG-QA-B1-arraste-oscila-ordem-widgets-tamanhos-diferentes.md) | 12-01 | Arrastar widget de tamanho diferente faz a ordem oscilar | média | web | verificado |
| [B2](bugs/BUG-QA-B2-hoje-titulo-longo-estoura-card.md) | 12-01 | Título longo estoura o card "Hoje" (rolagem horizontal em 375 px) | média | web | verificado |
| [B3](bugs/BUG-QA-B3-dica-edicao-promete-redimensionar-em-2-colunas.md) | 12-01 | Dica promete redimensionar onde não dá | baixa | web | verificado |
| [C1](bugs/BUG-QA-C1-guia-tamanhos-widgets-minimos.md) | 12-01 | Guia ignora tamanhos mínimos dos cartões | baixa | web | verificado |
| [C2](bugs/BUG-QA-C2-guia-rotulo-revelar-e-flag-assistente.md) | 12-01 | Guia usa rótulo errado e ignora a flag do assistente | baixa | web | verificado |
| [C3](bugs/BUG-QA-C3-conteudo-version-guide-no-bundle-publico.md) | 12-01 | Conteúdo de /version e /guide no bundle público | média | web | verificado |
| [D1](bugs/BUG-QA-D1-ajustes-ia-monta-enquanto-flags-carregam.md) | 12-01 | Seção de IA aparece enquanto as flags carregam | baixa | web | verificado |
| [E1](bugs/BUG-QA-E1-contador-de-tentativas-corrida-paralela.md) | 12-02 | Contador de tentativas do Cofre burlável com requests paralelos | média | api | verificado |
| [F1](bugs/BUG-QA-F1-voltar-do-navegador-perde-codigos-novos.md) | 12-02 | Voltar do navegador perde os códigos de recuperação novos | média | web | verificado |
| [F2](bugs/BUG-QA-F2-aba-desatualizada-abrir-entrada-nao-trata-423.md) | 12-02 | Aba desatualizada abre folha vazia em vez de tratar 423 | baixa | web | verificado |
| [G1](bugs/BUG-QA-G1-limite-do-login-corrida-paralela.md) | 12-02 | Limite de tentativas do login burlável com requests paralelos | média | api | verificado |
| [H1](bugs/BUG-QA-H1-troca-de-senha-sem-limite-e-corridas.md) | 12-03 | Troca de senha sem limite de tentativas e com corridas | alta | api | verificado |
| [H2](bugs/BUG-QA-H2-sair-durante-o-envio-perde-codigos.md) | 12-03 | Sair durante "Gerando…" perde os códigos | média | web | verificado |
| [H3](bugs/BUG-QA-H3-primeiro-acesso-com-usuarios-existentes.md) | 12-03 | Tela mostra "Primeiro acesso" com usuários existentes | baixa | api, web | verificado |
| [I1](bugs/BUG-QA-I1-cadastro-simultaneo-first-user-cria-dois-usuarios.md) | 12-03 | Dois cadastros simultâneos criam dois "primeiros" usuários | média | api | verificado |
| [I2](bugs/BUG-QA-I2-cadastro-simultaneo-mesmo-email-responde-500.md) | 12-03 | Cadastro simultâneo com mesmo e-mail responde 500 | baixa | api | verificado |
| [J1](bugs/BUG-QA-J1-suite-api-estoura-timeout-de-5s-sob-carga.md) | 12-03 | Suíte da API estoura timeout de 5 s sob carga | baixa | testes | mitigado |
| [L1](bugs/BUG-QA-L1-dica-diz-ate-hoje-mas-o-mes-inclui-lancamentos-futuros.md) | 12-04 | Dica diz "até hoje" mas o mês inclui lançamentos futuros | baixa | web | verificado |
| [L2](bugs/BUG-QA-L2-contraste-da-pilula-de-contagem-regressiva-no-tema-claro.md) | 12-04 | Contraste abaixo de 4,5:1 na pílula (tema claro) | baixa | web | verificado |
| [L3](bugs/BUG-QA-L3-menu-mais-das-abas-rouba-o-foco-a-cada-atualizacao.md) | 12-04 | Menu "Mais" rouba o foco a cada atualização | baixa | web | verificado |
| [L4](bugs/BUG-QA-L4-folha-mais-abre-com-o-foco-no-ultimo-item.md) | 12-04 | Folha "Mais" abre com foco no último item | baixa | web | verificado |
| [L5](bugs/BUG-QA-L5-selo-de-comparacao-aparece-sem-base.md) | 12-04 | Selo de comparação aparece sem base | média | web | verificado |
| [M1](bugs/BUG-QA-M1-pilula-agora-mostra-ate-sem-horario-quando-o-item-nao-tem-fim.md) | 12-04 | Pílula mostra "até" sem horário | baixa | web | verificado |
| [N1](bugs/BUG-QA-N1-x-vezes-com-inicio-futuro-conta-meta-no-inicio.md) | 12-04 | Hábito com início futuro conta meta no Início | baixa | api | verificado |
| [N2](bugs/BUG-QA-N2-habitos-faltam-hoje-conta-x-vezes-que-nao-comecou.md) | 12-04 | "Faltam N hoje" conta hábito que não começou | baixa | web | **aberto** |
| [N3](bugs/BUG-QA-N3-habitos-foco-e-nomes-acessiveis-em-arquivados-e-modelos.md) | 12-04 | Foco e nomes acessíveis em arquivados e modelos | baixa | web | **aberto** |
| [N4](bugs/BUG-QA-N4-tons-1-e-2-do-mapa-abaixo-de-3-para-1.md) | 12-04 | Tons do mapa de calor abaixo de 3:1 | baixa | web | **aberto** |
| [O1](bugs/BUG-QA-O1-soon-window-days-30-diverge-da-janela-real-14.md) | 12-07 | Constante exportada (30) diverge da janela real (14) | baixa | web | verificado |

**Abertos:** A2, N2, N3, N4 (todos de severidade baixa).

### 2.2 Análise por grupo

#### Grupo Q1 — corridas com requests paralelos (E1, G1, H1, I1, I2)

- **Análise:** limites de tentativa e cadastros eram feitos em "ler, decidir, gravar", em passos separados. Requests simultâneos liam o mesmo estado antes de qualquer um gravar.
- **Ação:** contagem e bloqueio passaram a ser atômicos no SQL, com o bloqueio reavaliado depois da verificação lenta (scrypt). Os testes de corrida ficam em `vault-lock-race.test.ts`, `qa-i-password-change.test.ts` e similares.
- **5 porquês:**
  1. Por que o limite era burlado? Vários requests passavam pela checagem antes de o primeiro gravar a falha.
  2. Por que passavam juntos? A checagem e a gravação eram operações separadas, sem trava.
  3. Por que eram separadas? O código foi escrito pensando num usuário fazendo uma tentativa por vez.
  4. Por que esse modelo não foi questionado? Os testes só faziam chamadas em sequência.
  5. Por que só em sequência? Não havia no time uma regra de testar concorrência em toda rota com limite ou unicidade. **Causa raiz:** faltava critério de aceite para concorrência.

#### Grupo Q2 — texto do produto divergindo do comportamento (B3, C1, C2, L1, M1, O1)

- **Análise:** guia, dicas e constantes descreviam o que se planejou, não o que o código fazia.
- **Ação:** textos corrigidos. Teste em `produto-md.test.ts` confere partes do guia contra o código.
- **5 porquês:**
  1. Por que o guia dizia algo errado? Foi escrito antes ou separado da implementação final.
  2. Por que não foi atualizado? A mudança de comportamento não puxava a revisão do texto.
  3. Por que não puxava? O texto vive em `docs/produto/*.md`, longe do código que descreve.
  4. Por que isso não era pego? Poucos testes amarram texto e comportamento.
  5. Por que poucos? Conteúdo era tratado como documentação, não como parte do produto. **Causa raiz:** texto do produto fora do ciclo de teste (a regra do `CLAUDE.md` sobre `version.md`/`guia.md` veio para corrigir isso).

#### Grupo Q3 — acessibilidade e contraste (L2, L3, L4, N3, N4)

- **Análise:** foco perdido em atualizações e contraste insuficiente em alguns temas.
- **Ação:** L2, L3 e L4 corrigidos e medidos (contraste e foco em vários tempos). N3 e N4 seguem abertos.
- **5 porquês:**
  1. Por que o foco pulava? O componente remontava a cada atualização de dados.
  2. Por que remontava? A lista era recriada sem preservar o elemento focado.
  3. Por que não se percebeu? O teste manual era feito com mouse, sem refetch durante o uso.
  4. Por que o contraste falhou só em alguns temas? Cada tema tem tons próprios e nem todos foram medidos.
  5. Por que não foram medidos? Não havia verificação automática de contraste por tema. **Causa raiz:** acessibilidade conferida caso a caso, sem checagem sistemática.

#### Grupo Q4 — regras de negócio inconsistentes entre telas (A1, L5, N1, N2)

- **Análise:** a mesma regra (meta semanal, base de comparação, recorrência) era calculada em mais de um lugar, com diferenças.
- **Ação:** cálculo concentrado em funções compartilhadas (`home-calc`, `habits-calc`) com testes. N2 segue aberto.
- **5 porquês:**
  1. Por que o Início e Hábitos mostravam números diferentes? Cada tela calculava por conta própria.
  2. Por que calculavam separado? A regra foi reimplementada ao criar cada tela.
  3. Por que reimplementada? Não havia função única para a regra.
  4. Por que não havia? As telas foram feitas em etapas diferentes.
  5. Por que as etapas não convergiram? Faltava revisão cruzando telas que mostram o mesmo dado. **Causa raiz:** regra de negócio duplicada.

#### Grupo Q5 — estado perdido ao sair da tela (F1, F2, H2, D1, H3, B1, B2, C3, A2, J1)

Bugs isolados, cada um com a causa no próprio arquivo. O padrão comum em F1, F2 e H2: a interface não protegia dados que só existem uma vez (códigos de recuperação) contra navegação ou abas paralelas. A correção foi a guarda de saída (`leave-guard.ts`) e o tratamento do 423.

---

## 3. Incidentes de produção — 2026-12-08

Contexto: no dia 08/12 o sistema foi colocado em produção pela primeira vez (front na Vercel, banco e login no Supabase). Os incidentes abaixo aconteceram em cadeia: cada correção revelava o problema seguinte. A API só funcionou de ponta a ponta às 23:30.

### INC-01 — Login trava sem mensagem quando o Supabase falha

- **Horário:** 12:11 · **Severidade:** média · **Área:** web · **Ação:** `7d6908e`
- **Evidência:** ao entrar, a tela de login não mostrava erro nenhum, e o botão "Criar conta" sumia em alguns estados.
- **Análise:** `loginPlanLife`/`cadastrarPlanLife` podiam lançar exceção (por exemplo, Supabase não configurado) e a tela não tinha `catch`. O botão de alternar modo dependia de uma condição que escondia o cadastro.
- **Ação:** `try/catch` em volta das chamadas, mostrando a mensagem de erro. Botão "Criar conta / Já tenho conta" sempre visível.
- **5 porquês:**
  1. Por que a tela não mostrou erro? A exceção escapou do handler do formulário.
  2. Por que escapou? O handler não tinha `catch`.
  3. Por que não tinha? O serviço de auth devolve `AuthResult` e se supôs que ele nunca lançava.
  4. Por que lançou? O cliente Supabase falha antes de chegar ao `try` interno quando falta configuração.
  5. Por que isso não foi testado? Os testes cobriam o serviço com cliente falso, não a tela com ambiente sem configuração. **Causa raiz:** contrato "nunca lança" assumido e não verificado na fronteira com a interface.

### INC-02 — Build quebra: npm 11 bloqueia o script do esbuild

- **Horário:** 12:15 · **Severidade:** alta (sem build não há deploy) · **Área:** build · **Ação:** `7a4c017`
- **Evidência:** o Vite falhava no build da Vercel por não achar o binário nativo do esbuild.
- **Análise:** o npm 11 passou a bloquear scripts de instalação por padrão. Sem o `postinstall` do esbuild, o binário não é baixado.
- **Ação:** `.npmrc` permitindo o script do esbuild.
- **5 porquês:**
  1. Por que o build falhou? O esbuild não tinha binário.
  2. Por que não tinha? O script de instalação dele não rodou.
  3. Por que não rodou? O npm 11 bloqueia scripts de instalação por padrão.
  4. Por que só apareceu na Vercel? Localmente o `node_modules` já existia de instalações anteriores.
  5. Por que a diferença não foi pega antes? Nunca se fez uma instalação limpa, igual à do servidor, antes do deploy. **Causa raiz:** ambiente local diferente do de build, sem instalação limpa de verificação.

### INC-03 — API 404/500 por configuração do projeto na Vercel

- **Horário:** 12:27 a 22:34 · **Severidade:** crítica (API fora do ar) · **Área:** infraestrutura · **Ações:** `5ee23e1`, `5bd3dea`, `0acfd46`, `586401e`, `59e4cb0`, `be73fd1`, `7190f11`, `2e20494`
- **Evidência, em sequência:**
  - Build procurando o script `build:web` dentro de `apps/web`, onde ele não existe.
  - `outputDirectory` resolvido como `apps/web/apps/web/dist`.
  - Função `api/index.ts` da raiz invisível para a Vercel.
  - Campo `runtime: nodejs22.x` rejeitado.
  - Import `../../apps/api/src` resolvendo para `apps/apps/api/src` → 500 em todas as rotas.
  - Com a função movida para dentro de `apps/web`, o bundler não alcançava `apps/api/src` (fora do Root Directory) → `500 FUNCTION_INVOCATION_FAILED`.
  - Com o Root Directory trocado para a raiz, `vercel.json` ainda estava em `apps/web` → 404 em `/api/*`.
- **Análise:** o projeto na Vercel estava com Root Directory `apps/web`. Num monorepo em que a API (`apps/api`) é importada pela função serverless, a Vercel só enxerga e empacota arquivos dentro do Root Directory. Cada ajuste no `vercel.json` contornava um sintoma, mas a premissa errada (raiz em `apps/web`) continuava.
- **Ação final:** Root Directory vazio (raiz do repositório) no painel da Vercel e `vercel.json` na raiz com `buildCommand: npm run build:web`, `outputDirectory: apps/web/dist`, função em `api/index.ts` e reescritas `/api/*`.
- **5 porquês:**
  1. Por que a API dava 404/500? A função não era encontrada ou não conseguia importar o código da API.
  2. Por que não importava? O código da API está fora do diretório que a Vercel empacota.
  3. Por que estava fora? O Root Directory do projeto era `apps/web`, adequado só para um front isolado.
  4. Por que foram 8 tentativas até corrigir? Cada correção mexeu no `vercel.json` em vez de questionar o Root Directory.
  5. Por que a premissa não foi questionada antes? O deploy foi desenhado pensando "front na Vercel" e a função serverless foi adicionada depois, sem revisar a configuração do projeto. **Causa raiz:** configuração de infraestrutura definida para outro desenho de sistema e corrigida por tentativa e erro, sem ler o log da função desde o início.

### INC-04 — Função cai: `node:sqlite` não existe na Vercel

- **Horário:** 22:42 · **Severidade:** crítica · **Área:** api · **Ações:** `9e5d8bc` (insuficiente), `d47b9fe` (definitiva)
- **Evidência:** `500 FUNCTION_INVOCATION_FAILED` em todas as rotas, mesmo com o projeto já configurado certo.
- **Análise:** `app.ts` ainda importava `db/database.ts`, que usa `node:sqlite` (existe só a partir do Node 22). A Vercel roda Node 20 por padrão. Declarar `engines.node >= 22` não resolveu. Depois da migração PL-006, o SQLite só era usado para ler e gravar o fuso horário do usuário (`userNow`/`userTimezone`, síncronos).
- **Ação:** SQLite removido de vez. `userTimezone`/`userNow` passaram a ser assíncronos e a ler `planlifedrb.perfis.fuso_horario` no Postgres (cerca de 30 chamadas atualizadas com `await`). `AppContext.db` removido. `parseJson` movido para `lib/json.ts`. 376/376 testes passando.
- **5 porquês:**
  1. Por que a função caía? O módulo `node:sqlite` não existe no Node da Vercel.
  2. Por que ele era carregado? `app.ts` ainda abria um banco SQLite ao iniciar.
  3. Por que ainda abria? A migração PL-006 deixou o fuso horário no SQLite, porque as funções que o usavam eram síncronas.
  4. Por que isso foi aceito? Converter ~30 chamadas para assíncrono parecia trabalho grande e foi adiado.
  5. Por que o adiamento não foi barrado? Não havia teste nem checagem que rodasse a API no mesmo runtime da produção. **Causa raiz:** migração deixada pela metade, sem validação no runtime de produção.

### INC-05 — Função cai: `ERR_REQUIRE_ESM`

- **Horário:** 22:57 · **Severidade:** crítica · **Área:** build · **Ação:** `241d2fe`
- **Evidência (log da Vercel):** `Error [ERR_REQUIRE_ESM]: require() of ES Module /var/task/apps/api/src/app.js from /var/task/api/index.js not supported.`
- **Análise:** o `package.json` da raiz não tinha `"type": "module"`. A Vercel empacotou `api/index.ts` como CommonJS, que não pode dar `require()` em um módulo ESM (`apps/api` é ESM).
- **Ação:** `"type": "module"` no `package.json` da raiz.
- **5 porquês:**
  1. Por que a função caía? CommonJS tentou dar `require` num módulo ESM.
  2. Por que era CommonJS? A Vercel decide o formato pelo `package.json` mais próximo da função.
  3. Por que esse arquivo não dizia ESM? A raiz era só o agregador dos workspaces e nunca precisou dizer.
  4. Por que só apareceu agora? Antes do INC-04 a função caía antes de chegar nesse ponto.
  5. Por que não foi previsto? A função na raiz (fora de qualquer workspace) nunca tinha sido executada antes do deploy. **Causa raiz:** ponto de entrada novo sem execução local equivalente à da produção.

### INC-06 — Front em loop de requests 401 e de logout

- **Horário:** 23:08 · **Severidade:** alta · **Área:** web · **Ação:** `f6a2607`
- **Evidência:** 327 requests 401 em poucos segundos no navegador (`/api/version`, `/api/dashboard`, `/api/auth/me`, `/api/notifications/count` repetindo a cada ~5 ms), terminando em 429. O usuário via o app entrar e sair.
- **Análise:** em cada 401, o cliente chamava `auth.set(null)`. Isso notificava os ouvintes mesmo quando o token já era `null`, e o ouvinte em `App.tsx` chamava `queryClient.clear()`. Limpar o cache com as queries ainda montadas forçava novo fetch → novo 401 → novo `clear()`.
- **Ação:** `auth.set` só avisa quando o token muda. No logout, `cancelQueries()` antes de `clear()`.
- **Observação:** essa correção acabou com o loop, mas não com o logout. O motivo dos 401 era outro (INC-07). A primeira análise tratou o sintoma no front sem confirmar por que a API recusava o token.
- **5 porquês:**
  1. Por que havia centenas de requests? Cada 401 limpava o cache, e isso disparava novos fetches.
  2. Por que limpava de novo? `auth.set(null)` avisava os ouvintes mesmo sem mudança.
  3. Por que avisava sem mudança? O setter não comparava o valor novo com o atual.
  4. Por que isso nunca apareceu? Em desenvolvimento a API não devolvia 401 em sequência.
  5. Por que não havia teste? O comportamento "várias 401 seguidas" não estava nos testes do cliente. **Causa raiz:** setter de estado global sem idempotência e cenário de falha em rajada não testado. (Teste adicionado no INC-09.)

### INC-07 — API recusa token válido (401)

- **Horário:** 23:16 · **Severidade:** crítica (ninguém conseguia usar o sistema) · **Área:** api · **Ação:** `6004a67`
- **Evidência:** token da sessão decodificado no navegador: `alg: ES256`, `iss` correto, `role: authenticated`, `allowed_apps: [planlifedrb]`, não expirado. Mesmo assim `/api/auth/me` respondia `401 UNAUTHORIZED`. Nas variáveis da Vercel existia `SUPABASE_JWT_SECRET`.
- **Análise:** `require-auth.ts` usava HS256 sempre que `SUPABASE_JWT_SECRET` existisse. A integração Vercel↔Supabase cria essa variável automaticamente, mas o projeto Supabase assina tokens com chave assimétrica (ES256). A verificação HS256 falhava e virava 401.
- **Ação:** o caminho HS256 só é usado quando o cabeçalho do próprio token diz `HS256`. Os demais vão pela JWKS do Supabase. Teste novo `require-auth.test.ts` cobre ES256 com o segredo definido, HS256 e token malformado.
- **5 porquês:**
  1. Por que o token válido era recusado? A API tentou validá-lo como HS256.
  2. Por que como HS256? A variável `SUPABASE_JWT_SECRET` estava definida.
  3. Por que estava definida? A integração Vercel↔Supabase a cria sozinha, junto com outras.
  4. Por que o código confiava na presença da variável? Supôs-se que ela só existiria em projetos que usam HS256.
  5. Por que a suposição não falhou nos testes? Os testes só usavam tokens HS256. O caminho ES256 (o da produção) nunca foi exercitado. **Causa raiz:** escolha do algoritmo baseada em configuração do ambiente, não no token, e testes sem o tipo de token da produção.

### INC-08 — API dá 500: timeout ao conectar no Postgres

- **Horário:** 23:24 · **Severidade:** crítica · **Área:** api · **Ação:** `30fc4d5`
- **Evidência (log da Vercel):** `Connection terminated due to connection timeout: Connection terminated unexpectedly` em `PgDatabase.asService`, chamado de `require-auth.ts`. Cada request levava ~3 s (o timeout) e respondia 500.
- **Análise:** a API usava `DATABASE_URL` sem configuração de SSL e com timeout de 3 s. A integração Supabase também cria `POSTGRES_URL`, que aponta para o pooler (aceita IPv4 e foi feito para serverless). O host direto do Supabase só tem IPv6, que a Vercel não alcança. O Supabase exige SSL, e o certificado é assinado por uma CA própria do Supabase. Se a URL tiver `sslmode`, o driver `pg` exige verificação completa e ignora a opção `ssl` passada no código.
- **Ação:** a API prefere `POSTGRES_URL` a `DATABASE_URL`. `pgConfigFromUrl` remove `sslmode` da URL e liga SSL sem verificar a CA (exceto em localhost). Timeout de conexão de 3 s para 10 s. Teste novo `pg-config.test.ts`.
- **Verificação:** `/api/auth/me`, `/api/dashboard`, `/api/version` e `/api/notifications/count` com 200 (170 a 770 ms). Tela Início carregada com os dados do usuário.
- **5 porquês:**
  1. Por que dava 500? A conexão com o banco não abria em 3 s.
  2. Por que não abria? A URL e as opções de conexão não serviam para a Vercel (host ou SSL inadequados).
  3. Por que estavam inadequadas? A conexão foi configurada com uma URL genérica, sem as exigências do Supabase (pooler, SSL).
  4. Por que isso não foi visto antes? Testes e desenvolvimento usam PGlite em memória, sem rede nem SSL.
  5. Por que não houve teste contra o banco real antes de publicar? Não existe ambiente de homologação nem teste de fumaça depois do deploy. **Causa raiz:** caminho de conexão da produção nunca exercitado antes da produção.
- **Risco aceito:** SSL sem verificação da CA protege contra leitura do tráfego, mas não contra um servidor falso no meio do caminho. O certo é carregar o certificado CA do Supabase e ligar `rejectUnauthorized`. Fica como pendência (seção 4).

### INC-09 — Testes do front desatualizados desde a migração

- **Data:** 2026-12-08 · **Severidade:** baixa · **Área:** testes
- **Evidência:** 2 falhas em `apps/web/src/lib/vault-recovery.test.ts`. Uma esperava a rota `/auth/login` (removida com o login via Supabase). A outra esperava o token guardado no `localStorage` (o cliente não usa mais).
- **Análise:** a migração PL-004 mudou o cliente HTTP, mas esses testes não foram atualizados, e a suíte do front não estava sendo rodada a cada entrega.
- **Ação:** linha de `/auth/login` removida. Teste do cliente reescrito para definir a sessão por `auth.set` e conferir que vários 401 seguidos avisam o logout uma vez só (cobre o INC-06). Front com 249/249.
- **5 porquês:**
  1. Por que os testes falhavam? Esperavam o comportamento antigo do cliente.
  2. Por que não foram atualizados junto? A migração foi validada só pela suíte da API.
  3. Por que só pela da API? O `npm test` da raiz é `api && web`: quando a API falha (por exemplo, o teste de desempenho instável), o front nem roda.
  4. Por que passava despercebido? Não há CI que rode e mostre as duas suítes a cada push.
  5. Por que não há CI? O deploy automático da Vercel foi configurado antes de qualquer verificação automática. **Causa raiz:** ausência de CI bloqueando push com teste quebrado.

### INC-10 — Cofre volta para "destrancar" logo depois do código certo

- **Data:** 2026-12-10 · **Severidade:** alta (Cofre inutilizável em produção) · **Área:** api, supabase
- **Evidência:** o usuário digita palavra mestre + código 2FA e a tela volta para "Destrancar". Nos logs da Vercel: `POST /api/vault/unlock` aceito, `GET /api/vault/entries` carrega uma vez, e o `GET /api/vault/status` seguinte responde trancado. Os requests aparecem em instâncias diferentes da função (hostnames `169.254.2.37`, `169.254.51.37`, `169.254.32.253`…).
- **Análise:** `VaultSessionStore` guardava a sessão do Cofre (com a chave que decifra as senhas) num `Map` na memória do processo. Na Vercel cada request pode cair numa instância nova, que não tem essa sessão e responde 423/trancado. A ADR 0002 (2026-11-30) já previa guardar a sessão na tabela `planlifedrb.vault_sessions` e a migration existia, mas o código nunca foi trocado. Além disso, a consulta à API REST do Supabase mostrou que, no schema de produção `planlifedrb`, as migrations `20261201000002_vault_sessions` e `20261201000003_idempotency_keys` não foram aplicadas (as de 09/12 foram). Em `planlifedrb_dev` as duas existem.
- **Ação:** `VaultSessionStore` passou a ler e gravar em `vault_sessions`, como na ADR 0002: token só no cliente, `token_hash` no banco, chave do Cofre cifrada com AES-256-GCM usando uma chave derivada do token + `APP_SECRET`, uma sessão por usuário, expiração deslizante e limpeza de sessões vencidas ao abrir uma nova. Teste novo cobre duas instâncias da API compartilhando o banco. **Pendente para produção:** aplicar as duas migrations de 01/12 no schema `planlifedrb` antes de promover para `main`.
- **5 porquês:**
  1. Por que o Cofre voltava a trancar? O request seguinte não encontrava a sessão aberta.
  2. Por que não encontrava? A sessão estava na memória de outra instância da função.
  3. Por que ficava na memória? `VaultSessionStore` foi escrito para o servidor único da fase SQLite e não foi trocado na migração.
  4. Por que a troca ficou de fora, se a ADR 0002 já a previa? A migração (PL-006/PL-010) focou em trocar SQL e deixou os stores em memória para depois, e os testes rodam num processo só, onde a sessão em memória sempre funciona.
  5. Por que nenhum teste pegou? Não há teste que simule duas instâncias, e não há conferência de que as migrations do repositório estão aplicadas em produção. **Causa raiz:** estado em memória num ambiente serverless, somado a migrations sem controle de aplicação por ambiente.
- **Mesmo risco, ainda aberto:** `LoginRateLimiter` (limite de tentativas da senha de login usada no Cofre) também vive em memória e, na Vercel, conta separado em cada instância.

---

## 4. Causas raiz comuns

| Causa raiz | Incidentes | Situação |
|---|---|---|
| Caminho da produção nunca exercitado antes da produção (runtime Node, ESM na raiz, token ES256, conexão com SSL/pooler) | INC-04, 05, 07, 08 | Corrigido caso a caso. Prevenção pendente. |
| Configuração de infraestrutura corrigida por tentativa e erro, sem ler o log desde o início | INC-03 | Resolvido. Lição registrada. |
| Variáveis criadas automaticamente pela integração Vercel↔Supabase sem inventário | INC-07, 08 | Código não depende mais de `SUPABASE_JWT_SECRET`. Inventário pendente. |
| Sem CI: testes quebrados chegam ao `main` e vão direto para produção | INC-09, e indiretamente todos | CI criado em 2026-12-08 (`.github/workflows/ci.yml`). Bloquear merge depende de proteção de branch no GitHub (pendente). |
| Análise do sintoma antes da causa (front tratado antes de confirmar o 401 da API) | INC-06 → INC-07 | Lição registrada. |
| Concorrência e regras duplicadas sem critério de aceite | Q1, Q4 | Corrigido nos casos encontrados. |
| Estado em memória numa função serverless | INC-10 | Sessão do Cofre no banco. `LoginRateLimiter` ainda em memória. |
| Migrations sem controle de aplicação por ambiente | INC-10 | Pendente: `vault_sessions` e `idempotency_keys` faltam em `planlifedrb`. |

### Pendências para evitar repetição

1. ~~**CI no GitHub Actions**~~ **Feito em 2026-12-08:** `.github/workflows/ci.yml` roda em push e pull request para `main` (Node 22, `npm ci`), com um job separado para cada verificação: testes da API, do front e do Supabase, `typecheck` e `build:web`. Um job que falha não impede os outros de mostrar o resultado. Falta ligar a proteção de branch em `main` exigindo esses checks, para o merge ficar de fato bloqueado. A Vercel continua publicando a cada push, independente do CI.
2. **Teste de fumaça pós-deploy:** chamar `/api/health` e uma rota autenticada na URL de produção depois de cada deploy.
3. **Homologação:** ~~projeto Supabase de teste~~ **Decidido em 2026-12-09 (ADR 0007):** o preview da branch `dev` usa o schema `planlifedrb_dev` no mesmo projeto Supabase, separado da produção. Falta aplicar as migrations de dev no Supabase e configurar as variáveis do Preview na Vercel.
4. **SSL com verificação:** incluir o certificado CA do Supabase e ligar `rejectUnauthorized` (fecha o risco aceito no INC-08).
5. **ADR da conexão em produção:** registrar a escolha de `POSTGRES_URL` (pooler) e do SSL, conforme a regra de ADRs do projeto.
6. **Inventário de variáveis:** listar quais variáveis da Vercel a API realmente lê e remover as que não são usadas.
7. **Bugs de QA abertos:** A2, N2, N3, N4.
8. **Teste de desempenho instável:** `qa-n-habits-weekly.test.ts` (limite de 500 ms) falha conforme a carga da máquina. **Decisão:** o limite passou a ler `PERF_BUDGET_MS` (padrão 500 ms local); o CI usa 2000 ms. Não excluímos o teste nem usamos retry, porque ele ainda pega regressões grosseiras de desempenho e um retry só esconderia a oscilação.
