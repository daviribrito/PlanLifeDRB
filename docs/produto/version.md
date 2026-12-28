<!--
  Conteúdo da página /version (atrás do login). Importado no build.
  Marcadores preenchidos pelo app: {{version}}, {{build}}, {{channel}}, {{date}}, {{flags}}.
  Regras (ADR 0005 §7): só o que vai para produção. Proibido: instruções de ambiente local, comandos,
  caminhos de máquina, nomes ou valores de variáveis de ambiente, segredos, detalhes exploráveis.
  Atualizar a cada release (checklist do ADR 0005 §8).
-->

# Versão do sistema

| | |
|---|---|
| **Versão** | `{{version}}` |
| **Build** | `{{build}}` |
| **Canal** | {{channel}} |
| **Publicado em** | {{date}} |

<!-- anim: selo de versão com leve brilho ao carregar; se o build do front diferir do da API, mostrar aviso "Nova versão disponível — recarregar" aqui -->

A versão segue o Versionamento Semântico (`MAJOR.MINOR.PATCH`): o último número sobe em correções, o do meio
em novidades e o primeiro quando algo muda de forma incompatível. Enquanto a versão começar com `0`, o sistema
ainda não está na sua primeira versão de produção definitiva. O **build** identifica exatamente qual código está
rodando (data e hora UTC da publicação + uma impressão digital do código). O **canal** diz em que ambiente você
está: `preview` (testes antes de publicar), `beta` (produção antes da 1.0) ou `estável`.

## Novidades desta versão

**0.1.1 — 1º de dezembro de 2026** · versão de manutenção, sem mudanças de uso.

- API mais leve: cálculos de hábitos e listagem do Cofre refeitos para gastar menos processamento e memória,
  com resultado idêntico ao anterior (112 testes automatizados).
- Cores revisadas para leitura confortável (contraste AA) nos temas claro e escuro, e ícones padronizados.
- Corrigido o painel do assistente de IA, que podia abrir fora de posição.
- Sessões do Cofre abandonadas agora são descartadas da memória do servidor ao expirar.

**A caminho (0.2.0):** Início com widgets móveis e layout salvo na conta; esta página e o Guia de uso.

O histórico completo fica no changelog do projeto.

## Arquitetura de produção

<!-- anim: diagrama simples navegador → Vercel (front + API) → Supabase (Auth + Postgres), com as setas acendendo em sequência -->

| Camada | Onde roda | Estado |
|---|---|---|
| Front-end (React) | Vercel, arquivos estáticos na mesma origem da API | Planejado para a 1.0 |
| API (Fastify + validação Zod) | Vercel, uma função serverless Node, mesma região do banco | Planejado para a 1.0 |
| Banco de dados | Supabase Postgres, com regras de acesso por linha (RLS) em todas as tabelas | Estrutura pronta e testada; ativação na 1.0 |
| Login e contas | Supabase Auth (cadastro, confirmação de e-mail, login, troca de senha) | Planejado para a 1.0 |
| Avisos | Gerados quando você abre o app (sem processo contínuo) + limpeza diária agendada | Planejado para a 1.0 |
| Assistente de IA | Gemini, Claude ou compatível com OpenAI, escolhidos automaticamente pelo tipo de pedido; conversa por voz no navegador | Pronto |

Princípios:

- **Uma origem só.** Front e API são publicados juntos; todos os dados passam pela API. O navegador fala com o
  Supabase apenas para login.
- **Defesa em profundidade.** A API filtra por usuário em toda consulta **e** o banco aplica RLS na mesma
  consulta: mesmo um erro de código não expõe dados de outra pessoa.
- **Nada guardado no servidor da aplicação.** A função serverless não mantém estado entre requisições;
  tudo que precisa persistir fica no banco.
- **Reenvio seguro.** Criações e mensagens ao assistente levam uma chave única por intenção; repetir a mesma
  requisição (por rede instável ou clique duplo) devolve o mesmo resultado sem duplicar (a partir da 1.0).

## Módulos

| Módulo | O que faz |
|---|---|
| **Início** | Painel do dia: próximo compromisso, agenda de hoje, hábitos, meta da semana em anéis, finanças, planos ativos e estado do Cofre. |
| **Rotina / Agenda** | Eventos, tarefas, estudos, treinos e lembretes; recorrência; visões dia/semana/mês; conflitos; planos de estudo. |
| **Hábitos** | Modelos prontos, frequências flexíveis, sequência, recorde, taxa de 30 dias, meta semanal e mapa de calor. |
| **Finanças** | Contas, lançamentos, orçamento por categoria, metas com aportes, reserva de emergência, fluxo de caixa e simulador. |
| **Cofre de Senhas** | Senhas cifradas com palavra mestre + verificação em duas etapas, gerador, alerta de troca e histórico. |
| **Avisos** | Notificações dentro do app sobre agenda, hábitos, Cofre e finanças. |
| **Assistente de IA** | Conversa que consulta e cria itens na agenda, hábitos e finanças. Sem acesso ao Cofre. |
| **Ajustes** | Perfil e fuso horário, aparência, conta, IAs conectadas e qual responde, e prazo de troca de senhas. |

## Rotas da API

Todas ficam sob `/api`. Legenda da coluna **Acesso**:

- **Pública** — sem login.
- **Login** — exige sessão válida.
- **Cofre** — exige login **e** o Cofre destrancado na sessão atual.
- **Permissão** — exige uma permissão extra concedida à conta.
- **Chave única** — a partir da 1.0, exige a chave de reenvio seguro (criações e chat da IA).

Respostas de erro têm sempre o formato `{ error: { code, message, details? } }`.

Toda rota tem limite de chamadas por minuto (por conta nas rotas com login, por endereço nas públicas, e um limite
menor para o assistente de IA). Passou do limite, a resposta é `429` com o tempo de espera.

### Sistema

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/health` | Verifica se o serviço está no ar. | Pública |
| GET | `/version` | Versão, build, canal e estado das feature flags (a partir da 0.2.0). | Login |
| GET | `/dashboard` | Dados do painel do Início. | Login |
| GET | `/dashboard/week-progress` | Progresso da semana (hábitos e agenda recorrente). | Login |

### Perfil

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/auth/me` | Dados do usuário: nome, e-mail, fuso horário e layout do Início. | Login |
| PATCH | `/auth/me` | Atualiza nome, fuso horário e layout do Início. | Login |

Cadastro, login, saída e troca de senha são feitos pelo Supabase Auth em produção; a API não tem rotas
próprias para isso.

### Rotina / Agenda — `/routine`

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/routine/events` | Lista definições de eventos (filtro por plano ou hábito). | Login |
| POST | `/routine/events` | Cria evento, tarefa, estudo, treino ou lembrete. | Login · Chave única |
| GET | `/routine/events/:id` | Detalhe de um evento. | Login |
| PATCH | `/routine/events/:id` | Altera evento; em recorrentes: só esta, desta em diante ou todas. | Login |
| DELETE | `/routine/events/:id` | Exclui evento (mesmas opções de escopo). | Login |
| POST | `/routine/events/:id/occurrences/:date/complete` | Marca uma ocorrência como concluída. | Login |
| DELETE | `/routine/events/:id/occurrences/:date/complete` | Desmarca a conclusão. | Login |
| GET | `/routine/range` | Ocorrências num intervalo de datas. | Login |
| GET | `/routine/week` | Semana a partir de uma data. | Login |
| GET | `/routine/day` | Um dia. | Login |
| GET | `/routine/conflicts` | Compromissos que colidem com um horário. | Login |
| GET | `/routine/plans` | Lista planos com progresso. | Login |
| GET | `/routine/plans/:id` | Plano com suas sessões. | Login |
| PATCH | `/routine/plans/:id` | Altera nome e descrição do plano (sessões com o nome antigo acompanham). | Login |
| DELETE | `/routine/plans/:id` | Exclui o plano e suas sessões. | Login |
| POST | `/routine/plans/study/preview` | Simula um plano de estudos (sessões e conflitos) sem gravar. | Login |
| POST | `/routine/plans/study` | Cria o plano de estudos na agenda. | Login · Chave única |

### Hábitos — `/habits`

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/habits/templates` | Catálogo de hábitos prontos. | Login |
| GET | `/habits/today` | Hábitos de hoje com status. | Login |
| GET | `/habits` | Lista hábitos (arquivados opcionais). | Login |
| POST | `/habits` | Cria hábito (do zero ou de um modelo). | Login · Chave única |
| GET | `/habits/:id` | Detalhe com estatísticas. | Login |
| PATCH | `/habits/:id` | Altera ou arquiva. | Login |
| DELETE | `/habits/:id` | Exclui. | Login |
| GET | `/habits/weekly` | Comparação semana a semana: feitos, meta e % por hábito e no total (até 53 semanas). | Login |
| GET | `/habits/checkin-times` | Em que dia da semana e hora os check-ins foram registrados (mapa por período, até 366 dias). | Login |
| GET | `/habits/:id/history` | Histórico diário num intervalo (mapa de calor), com a hora do check-in quando registrado no próprio dia. | Login |
| PUT | `/habits/:id/checkins/:date` | Marca como feito numa data. | Login |
| DELETE | `/habits/:id/checkins/:date` | Desmarca. | Login |

### Finanças — `/finance`

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/finance/summary` | Saldo, mês atual, reserva, metas e alertas. | Login |
| GET | `/finance/categories` | Categorias disponíveis. | Login |
| GET | `/finance/reports/month` | Relatório do mês por categoria. | Login |
| GET | `/finance/reports/cashflow` | Entradas e saídas dos últimos meses. | Login |
| POST | `/finance/simulate` | Simulador de investimento (não grava nada). | Login |
| GET | `/finance/accounts` | Lista contas. | Login |
| POST | `/finance/accounts` | Cria conta. | Login · Chave única |
| PATCH | `/finance/accounts/:id` | Altera conta. | Login |
| DELETE | `/finance/accounts/:id` | Exclui conta. | Login |
| GET | `/finance/transactions` | Lista lançamentos (com filtros). | Login |
| POST | `/finance/transactions` | Cria lançamento. | Login · Chave única |
| PATCH | `/finance/transactions/:id` | Altera lançamento. | Login |
| DELETE | `/finance/transactions/:id` | Exclui lançamento. | Login |
| GET | `/finance/goals` | Lista metas (arquivadas opcionais). | Login |
| POST | `/finance/goals` | Cria meta. | Login · Chave única |
| GET | `/finance/goals/:id` | Detalhe com aportes e ritmo. | Login |
| PATCH | `/finance/goals/:id` | Altera meta. | Login |
| DELETE | `/finance/goals/:id` | Exclui meta. | Login |
| POST | `/finance/goals/:id/contributions` | Registra aporte ou retirada. | Login · Chave única |
| DELETE | `/finance/goals/:id/contributions/:cid` | Remove aporte. | Login |
| PUT | `/finance/budgets` | Define o limite de uma categoria no mês. | Login |
| DELETE | `/finance/budgets/:month/:category` | Remove o limite. | Login |
| POST | `/finance/budgets/copy` | Copia os limites de um mês para outro. | Login |

### Cofre de Senhas — `/vault`

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/vault/status` | Configurado, trancado/destrancado, contagem de senhas vencidas e vencendo. | Login |
| POST | `/vault/setup` | Etapa 1: define a palavra mestre e gera o segredo do autenticador. | Login |
| POST | `/vault/setup/confirm` | Etapa 2: confirma o código do autenticador e entrega os códigos de recuperação. | Login |
| POST | `/vault/unlock` | Destranca com palavra mestre + código (ou código de recuperação). | Login |
| POST | `/vault/lock` | Tranca na hora. | Login |
| POST | `/vault/master` | Troca a palavra mestre (exige a atual e um código; a nova não pode ser a senha de login). | Cofre |
| PATCH | `/vault/settings` | Prazo de troca de senhas. | Login |
| POST | `/vault/reset` | Apaga o Cofre inteiro e permite configurar do zero (exige a senha de login e confirmação digitada). | Login |
| POST | `/vault/recovery-codes` | Gera 8 novos códigos de recuperação e invalida os anteriores (exige palavra mestre e código). | Cofre |
| POST | `/vault/generate` | Gera senha forte (não grava nada). | Login |
| POST | `/vault/strength` | Mede a força de uma senha (não grava nada). | Login |
| GET | `/vault/entries` | Lista senhas, sem revelar os valores. | Cofre |
| POST | `/vault/entries` | Cria entrada (com senha informada ou gerada). | Cofre · Chave única |
| GET | `/vault/entries/:id` | Detalhe sem a senha. | Cofre |
| PATCH | `/vault/entries/:id` | Altera entrada. | Cofre |
| DELETE | `/vault/entries/:id` | Exclui entrada. | Cofre |
| POST | `/vault/entries/:id/reveal` | Revela a senha de uma entrada. | Cofre |
| GET | `/vault/entries/:id/history` | Senhas anteriores da entrada. | Cofre |

### Avisos — `/notifications`

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/notifications` | Lista avisos (só não lidos, opcional). | Login |
| GET | `/notifications/count` | Contagem de não lidos e críticos. | Login |
| POST | `/notifications/refresh` | Recalcula os avisos agora. | Login |
| POST | `/notifications/read-all` | Marca todos como lidos. | Login |
| POST | `/notifications/:id/read` | Marca um como lido. | Login |
| DELETE | `/notifications/:id/read` | Marca como não lido. | Login |
| DELETE | `/notifications/:id` | Exclui um aviso. | Login |

### Assistente de IA — `/ai`

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/ai/providers` | Provedores suportados e modelos sugeridos. | Login |
| GET | `/ai/settings` | IAs conectadas e regra de escolha (as chaves aparecem só mascaradas). | Login |
| PUT | `/ai/settings` | Conecta ou altera uma IA (modelo e chave) e salva a regra de escolha e a criatividade. | Login |
| DELETE | `/ai/connections/:provider` | Desconecta uma IA. | Login |
| POST | `/ai/settings/test` | Testa a conexão com uma IA. | Login |
| POST | `/ai/chat` | Envia uma mensagem; o assistente pode executar ações. | Login · Chave única |
| GET | `/ai/conversations` | Lista conversas. | Login |
| GET | `/ai/conversations/:id` | Mensagens de uma conversa. | Login |
| DELETE | `/ai/conversations/:id` | Exclui uma conversa. | Login |

### Documentação de código — `/devdocs`

Só para contas com a permissão de documentação de código.

| Método | Caminho | Descrição | Acesso |
|---|---|---|---|
| GET | `/devdocs/screens` | Telas documentadas, com campos e arquivos. | Login · Permissão |
| GET | `/devdocs/screens/:id` | Campos da tela com o trecho atual de cada arquivo. | Login · Permissão |
| GET | `/devdocs/file` | Arquivo inteiro (só os citados na documentação). | Login · Permissão |

A manutenção diária agendada (limpeza de avisos antigos e de sessões expiradas) usa um endpoint interno
protegido por credencial própria do agendador, fora do alcance de usuários.

## Onde mexer

Mapa para quem mantém o sistema. Caminhos relativos à raiz do projeto.

| Assunto | API (`apps/api/src`) | Front (`apps/web/src`) |
|---|---|---|
| Montagem da aplicação, cabeçalhos de segurança, tratamento de erros | `app.ts`, `lib/errors.ts` | `App.tsx`, `main.tsx` |
| Configuração | `config.ts` | — |
| Acesso ao banco | `db/database.ts` | — |
| Perfil e sessão | `modules/auth/` | `pages/Login.tsx`, `services/authService.ts`, `services/supabaseClient.ts`, `api/client.ts` |
| Início | `modules/dashboard/dashboard.service.ts`, `lib/home-layout.ts` | `pages/Home.tsx`, `components/HomeGrid.tsx`, `lib/useHomeLayout.ts`, `lib/home-widgets.ts`, `components/Rings.tsx` |
| Versão, build e feature flags | `lib/build-info.ts`, `lib/flags.ts`, `modules/system/release.ts` (rota `/version` e bloqueio por flag) | `lib/useAppInfo.ts`, `lib/flags.ts` (cópia idêntica), `components/UpdateBanner.tsx` |
| Páginas Versão e Guia | conteúdo em `docs/produto/` | `pages/Version.tsx`, `pages/Guide.tsx`, `lib/produto-md.ts` (leitura segura do conteúdo), `components/ProdutoAnim.tsx` |
| Rotina / Agenda | `modules/routine/` (`recurrence.ts` recorrência, `planner.ts` planos de estudo) | `pages/Routine.tsx`, `components/EventSheet.tsx`, `components/StudyPlanSheet.tsx` |
| Hábitos | `modules/habits/` (`habit-stats.ts` sequência e metas, `habit-templates.ts` modelos) | `pages/Habits.tsx`, `components/Heatmap.tsx` |
| Finanças | `modules/finance/` (`finance-calc.ts` metas, reserva e simulador) | `pages/Finance.tsx`, `components/CashflowChart.tsx` |
| Cofre de Senhas | `modules/vault/`, `lib/crypto.ts`, `lib/totp.ts`, `lib/password-generator.ts` | `pages/Vault.tsx` |
| Avisos | `modules/notifications/` | `pages/Notifications.tsx`, `components/Dock.tsx` (selo) |
| Assistente de IA | `modules/ai/` (`agent.ts` ciclo, `tools.ts` ferramentas e instruções, `providers/`) | `components/AiAssistant.tsx` |
| Ajustes | rotas de cada módulo | `pages/Settings.tsx`, `lib/theme.ts` |
| Permissões e página Código por tela | `lib/permissions.ts`, `modules/devdocs/` (`manifest.ts` liga cada campo aos arquivos e às tabelas do banco) | `pages/DocFilesCode.tsx`, `lib/docs-access.ts`, `lib/code-tokens.ts` |
| Datas e fuso do usuário | `lib/dates.ts`, `lib/user-time.ts` | `lib/format.ts` |
| Contratos de dados do front | — | `api/types.ts`, `api/hooks.ts` |
| Visual (cores, tipografia, componentes) | — | `styles/tokens.css`, `styles/app.css`, `styles/screens.css`, `components/ui.tsx`, `components/icons.tsx`; regras em `apps/web/DESIGN.md` |
| Esquema do banco e RLS | `supabase/migrations/` (fonte única do esquema; mudança = nova migration com teste) | — |
| Testes | `apps/api/test/` | — |
| Decisões e backlog | `docs/adr/`, `docs/backlog.md`, `CHANGELOG.md` | — |

Regras de manutenção: toda rota nova tem validação Zod e teste; toda tabela nova tem RLS; segredos do Cofre
nunca vão para log nem para a IA; decisões estruturais viram ADR.

## Feature flags

Recursos podem ser ligados ou desligados por ambiente sem mudar o código. O estado é decidido pelo servidor;
esta tabela mostra o valor em vigor agora.

{{flags}}

<!-- o app gera a tabela a partir da lista tipada (apps/*/src/lib/flags.ts): chave · para que serve · estado atual · tipo -->

Nenhuma flag desliga proteções de segurança (palavra mestre, verificação em duas etapas, RLS, cifragem).

## Segurança

- **Limite de chamadas:** cada conta tem um número máximo de chamadas por minuto, e o assistente de IA um limite
  próprio, mais baixo. As rotas públicas são limitadas por endereço, guardado só de forma irreversível. Isso
  segura abusos e o custo de um ataque; a plataforma de hospedagem já filtra ataques de volume na borda.
- **Contas:** login gerenciado pelo Supabase Auth, com confirmação de e-mail. A API valida a assinatura e a
  validade de cada token e confere se a conta tem acesso ao PlanLifeDRB.
- **Isolamento entre usuários:** toda consulta é filtrada pelo usuário na API e, de novo, pelas regras de
  acesso por linha do banco. Tabelas sensíveis não podem ser lidas nem escritas diretamente pelo navegador.
- **Cofre de Senhas:**
  - Cada senha é cifrada individualmente (AES-256-GCM) com uma chave que só existe desembrulhada pela sua
    palavra mestre (derivação resistente a força bruta).
  - Abrir exige palavra mestre **e** código do app autenticador (ou um código de recuperação de uso único).
    Um mesmo código do autenticador não é aceito duas vezes.
  - Tentativas erradas seguidas, inclusive enviadas em paralelo, bloqueiam o Cofre temporariamente e fecham o
    Cofre que estiver aberto em qualquer aba ou aparelho. A sessão de login continua válida.
  - Na configuração, a palavra mestre não pode ser igual à senha de login, e cada palavra nova conta no limite de
    tentativas do login.
  - Tranca sozinho após um período sem uso, ao recarregar a página e ao clicar em Trancar.
  - Senhas nunca aparecem em listagens: revelar é uma ação separada.
  - Esqueceu a palavra mestre? O Cofre pode ser **apagado e configurado do zero**, mediante a senha de login e
    uma frase de confirmação digitada; as senhas guardadas se perdem (nem o PlanLifeDRB consegue lê-las).
    Novos códigos de recuperação podem ser gerados com o Cofre aberto, reconfirmando palavra mestre e código;
    os anteriores deixam de valer. As duas ações contam no mesmo limite de tentativas do Cofre e deixam um
    aviso dentro do app, para que você saiba se alguém as fez. A senha de login digitada para apagar o Cofre
    conta também no limite de tentativas do login, que abrir o Cofre não zera.
  - Toda rota que confere a palavra mestre (abrir, confirmar a configuração, trocar a palavra mestre, gerar
    novos códigos) conta no limite do Cofre, e a resposta de erro é a mesma se a palavra ou o código estiverem
    errados. A troca recusa uma nova palavra igual à senha de login.
  - A confirmação da configuração só vale para a configuração que foi conferida: se ela for refeita em outro
    lugar no meio do caminho, nada é confirmado e a configuração recomeça.
  - O conteúdo do Cofre nunca é registrado em log e nunca é enviado ao assistente de IA.
- **Assistente de IA:** a chave do provedor fica cifrada no servidor e só é mostrada mascarada. O assistente
  não tem nenhuma ferramenta de acesso ao Cofre.
- **Transporte e navegador:** HTTPS, respostas sem cache, cabeçalhos contra detecção de tipo e vazamento de
  referência. Credenciais de infraestrutura ficam só no provedor de hospedagem, marcadas como sensíveis.
