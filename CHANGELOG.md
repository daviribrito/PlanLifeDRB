# Changelog

Todas as mudanças relevantes do PlanLifeDRB ficam registradas aqui.

O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[Versionamento Semântico](https://semver.org/lang/pt-BR/). As regras de quando cada número sobe, o formato
do build e o funcionamento das feature flags estão no
[ADR 0005](docs/adr/0005-versionamento-release-e-feature-flags.md).

Enquanto a versão for `0.y.z`, mudanças que quebram contrato sobem o número do meio e aparecem marcadas
com **QUEBRA**. A `1.0.0` será o primeiro deploy de produção (Vercel + Supabase).

## [Não lançado]

Em desenvolvimento ou aguardando QA. Nada desta seção está numa versão ainda.
Próximo corte previsto: **0.2.0**.

### Adicionado
- **Caderno Preto** (aguardando QA; MINOR, tabela nova `notebook_notes` e rotas `/api/notebook/*`). Página `/caderno`
  com o caderno pessoal para o que se quer conversar, anotar ou idealizar: lista de páginas (fixadas primeiro, busca no
  título e no texto, filtro por tipo e Arquivo), papel preto para escrever com salvamento automático, modo foco em tela
  cheia (Esc sai) e exclusão com confirmação. Migration `20261229000001_caderno_preto.sql` (com RLS) e a versão para o
  schema de homologação. Tela nova no Código por tela.
- **Código por tela: mapa completo de onde cada dado fica** (aguardando QA; MINOR, rota nova `GET /api/devdocs/tables`
  e campo `columns` nas tabelas). Telas novas no mapa: **Integrações** (chaves de API e apps conectados, em `api_keys`
  com a chave só como hash), **Autorizar app** (OAuth do conector, com registro, troca de tokens e `/api/mcp`) e a própria
  página. Campos que faltavam: estado do cofre, novos códigos de recuperação, apagar o cofre, histórico e exclusão de
  senha, excluir evento, arquivar e excluir hábito, desmarcar check-in, excluir lançamento, contas, metas, marcar aviso
  como lido. Cada tabela mostra as colunas (conferidas com as migrations), e a visão **Tabelas do banco** lista, por
  tabela, cada campo que lê ou grava nela, com busca por tabela ou coluna.
- **Código por tela mostra as tabelas do banco** (aguardando QA; MINOR, campos novos `tables` e `alwaysTables` em
  `/api/devdocs/screens*`; sem tabela nova). Cada campo da página `/docfilescode` agora lista as tabelas que lê e
  grava (com o que cada uma guarda e quando é usada), e o cabeçalho de cada tela resume todas as tabelas dela. Os
  nomes saem com o schema do ambiente (`planlifedrb_dev` no preview do dev). Serve para ajustar o sistema e dar
  suporte sem ter que seguir o código até o SQL.
- **Perguntas da IA no plano de estudos** (aguardando QA; MINOR, rotas novas `POST /api/ai/study-quiz`,
  `POST /api/ai/study-quiz/grade` e `POST /api/routine/events/:id/occurrences/:date/postpone`; sem tabela nova).
  Numa sessão de estudo, a IA conectada cria 5 perguntas fáceis, 5 médias e 5 difíceis sobre o tema do dia, corrige
  as respostas (certa, parcial ou errada, com o que faltou) e mostra o que revisar. Passa com 11 de 15 e 3 das 5
  difíceis. A sessão pode ser concluída na hora ou passada para amanhã, levando as perguntas e respostas junto.
  Abre no evento de estudo, nas sessões do plano e no widget Hoje do Início. Só aparece com o assistente ligado.
- **Menu lateral ou superior** (aguardando QA; MINOR, só front). No computador aparecia o dock à esquerda e as abas
  no topo ao mesmo tempo. Agora aparece um por vez, escolhido em **Ajustes → Aparência → Menu** (padrão: lateral).
  Com o menu superior, o sino de Avisos e o botão de tema vão para a barra de cima. Fica salvo no aparelho; no
  celular a barra do rodapé não muda.
- **Assistente: várias IAs, escolha automática e conversa por voz** (ADR 0011; aguardando QA; MINOR, rota nova
  `DELETE /api/ai/connections/:provider`, campos novos em `/api/ai/settings` e `/api/ai/chat`; tabela nova
  `ai_connections`). Em **Ajustes → Assistente de IA** dá para conectar Gemini, Claude e OpenAI ao mesmo tempo. No
  automático, pedidos simples vão ao Gemini e os complexos ao Claude; a resposta diz qual IA foi usada e por quê, e
  "usa o Claude" ou o seletor do painel troca a IA da conversa. Se a IA escolhida falhar antes de agir, o assistente
  tenta outra e avisa. O microfone do painel dita o pedido e a resposta é lida em voz alta (voz do navegador).
- **Integrações: chave de API, login OAuth e servidor MCP para assistentes de IA** (ADR 0010; aguardando QA; MINOR,
  rotas novas `POST /api/mcp`, `/api/integrations/*`, `/api/oauth/register`, `/api/oauth/token` e
  `/.well-known/oauth-*`; tabelas novas `api_keys`, `oauth_clients`, `oauth_codes`, `oauth_refresh_tokens`).
  Em **Ajustes → Integrações** dá para gerar chaves de API (só leitura, leitura e escrita, com ou sem finanças, com
  validade opcional) e ver e desconectar apps conectados. O Claude se conecta como conector personalizado pelo
  endereço `/api/mcp`, com aprovação na tela nova `/oauth/authorize`. As ferramentas são as mesmas do assistente
  interno. Nenhuma chave abre o Cofre de Senhas, a configuração da IA ou a gestão de chaves.
- **Planos de estudo: acompanhar e editar** (aguardando QA; MINOR, rota nova `PATCH /api/routine/plans/:id`). Tocar no
  plano em Rotina abre o andamento com as sessões atrasadas, próximas e feitas para marcar como feitas, e a edição de
  nome e descrição (as sessões com o nome antigo acompanham).
- **Página `/docfilescode`: código por tela** (ADR 0008; aguardando QA; MINOR, rotas novas `GET /api/devdocs/screens`,
  `/screens/:id` e `/file`). Tela por tela e campo por campo, mostra o arquivo de cada parte, a rota da API e o serviço,
  com desenho animado da tela e o código atual lido do repositório. Só abre com a permissão `docs_codigo` (tabela nova
  `permissoes`, com RLS e sem escrita pelo app); `/api/auth/me` passa a trazer `permissions`.
- **Ambiente de homologação separado da produção** (ADR 0007; aguardando QA; MINOR, sem rota nova). O deploy de
  preview da branch `dev` usa o schema `planlifedrb_dev` no mesmo projeto Supabase, com as mesmas tabelas e o mesmo
  RLS da produção. A API escolhe o schema por `DB_SCHEMA` e o front por `VITE_DB_SCHEMA` (padrão `planlifedrb`).
  As migrations de dev são geradas em `supabase/migrations-dev/` (`npm run render:dev -w supabase`). CI no GitHub
  Actions roda testes, typecheck e build a cada push em `dev`/`main`.
- **Reformulação visual "Vidro calmo" — etapa 3: Hábitos** (designer; **verificado pelo QA em 2026-12-04**, com
  BUG-QA-N2 a N4 abertos, todos baixos; MINOR, sem rota nova).
  Topo com quatro números: hoje, meta da semana (com ritmo e 8 semanas), maior sequência e horário mais comum.
  Cartões com a semana em pontos e mapa de calor em 5 tons (minutos em relação à meta de minutos); hoje não marcado
  aparece "em aberto". Hábito com menos de 14 dias mostra só as primeiras duas semanas, no lugar do mapa quase vazio.
  Folha **Registrar** para minutos e nota em hoje ou nos últimos 7 dias, e desmarcar o dia. Folha de detalhe com o
  último ano, 12 semanas, horários e notas recentes. Seções **Semana a semana** (12/26/53 semanas, total e por
  hábito) e **Horários dos check-ins** (dia × hora, por hábito e período). Arquivados com restaurar e excluir,
  confirmação de exclusão em folha. Gráficos navegáveis pelo teclado, com tabela para leitor de tela. Especificação
  em `docs/design/reformulacao-visual.md` §12.
- **Hábitos: dados para a etapa 3 da reformulação visual** (API, **verificado pelo QA em 2026-12-04**; MINOR, só
  acréscimos; BUG-QA-N1 corrigido e verificado pelo QA em 2026-12-04 — ver **Corrigido**).
  `GET /api/habits/weekly?weeks=1..53&to=` compara semana a semana (segunda a domingo) feitos, meta e % de cada hábito
  ativo e o total (Σ min(feitos, meta) ÷ Σ metas, como no Início), com a regra de `stats.thisWeek`; semanas antes do
  início do hábito têm meta 0. `GET /api/habits/checkin-times?from=&to=&habitId=` devolve a grade dia da semana × hora
  local dos check-ins, no fuso atual do usuário. `GET /api/habits/:id/history` ganha `time` (HH:mm) por dia. A hora vem
  do registro que já existia (`created_at`): nenhuma coluna nem migração nova; marcações retroativas ficam sem hora.
  Entrada e saída validadas por Zod.
- **Reformulação visual "Vidro calmo" — etapa 1: navegação e Início** (designer; **verificado pelo QA em 2026-12-04**
  depois de uma primeira rodada reprovada; BUG-QA-L1 a L5 corrigidos e verificados; MINOR).
  Fundo com manchas suaves em movimento, cartões de vidro e tipografia nova. No computador, dock escuro vertical à
  esquerda e abas em pílula no topo, com contadores (hábitos que faltam hoje, senhas para trocar) e **Mais** em telas
  menores. No celular, barra flutuante no rodapé com **Mais** (Cofre, Avisos, Ajustes, Guia, Versão, tema). No Início:
  pílula de status ao vivo, quatro números do dia (agenda, hábitos na semana, saldo e gastos do mês) com comparação e
  "Como é calculado", e quatro cartões novos: **Índice do dia**, **Saldo mensal** (12 meses), **Ritmo da agenda**
  e **Gastos por categoria**. Layouts salvos antes continuam iguais, com convite para adicionar os cartões novos.
  Em **Ajustes → Aparência**, paletas **Mono** (padrão), **Pastel**, **Ocean** e **Sage**, salvas no aparelho. Os avisos
  de confirmação passam a aparecer no rodapé. Cores de alerta e de cada área não mudam. Usa só dados já existentes;
  sem rota nova. Especificação em `docs/design/reformulacao-visual.md`.
  Correções da revisão do QA (BUG-QA-L1 a L5, aguardando QA):
  - A comparação dos números do dia some quando não há base: ontem sem compromissos ou mês anterior sem lançamentos.
  - "Como é calculado" passa a dizer que o mês inclui lançamentos com data mais adiante no mês.
  - Mais contraste em "A seguir" e na contagem regressiva.
  - Foco: o menu "Mais" das abas não perde o foco nas atualizações, e a folha "Mais" abre no primeiro item.
  - Os cálculos do Início foram para `apps/web/src/lib/home-calc.ts`, com testes.
- **Reformulação visual "Vidro calmo" — etapa 2: Rotina/Agenda** (designer; **verificado pelo QA em 2026-12-04**
  com 1 bug baixo aberto, BUG-QA-M1: pílula "Agora … até" sem horário quando o item não tem fim; MINOR).
  Grade de dia e semana em vidro, com o dia de hoje e a linha da hora atual em tom escuro (o vermelho fica só para
  alertas). Pílula ao vivo ao lado do título ("Agora: …", próximo item com contagem ou "Dia livre hoje") e resumo do
  período: itens, horas planejadas e concluídos. Na visão Dia (padrão no celular), faixa com os sete dias da semana.
  A grade pode ser usada pelo teclado: setas andam entre os itens, Home/End vão ao primeiro e ao último do dia,
  Enter abre. A troca de período é anunciada para leitores de tela. Estados novos de carregando, erro (com **Tentar de
  novo**) e semana ou dia livre. Na folha de evento, uma frase resume a repetição ("Toda seg, qua e sex · 09:00–10:00,
  até 31/01/2027"), e o botão Salvar só libera depois que o evento carrega. Excluir um plano de estudos abre uma
  confirmação própria (não mais a janela do navegador). Ícone de plano de estudos unificado (Rotina e Início).
  Em todas as telas, o primeiro Tab oferece **Pular para o conteúdo**, e o menu lateral vem antes da página na ordem
  do Tab. Só rotas existentes; cálculos em `apps/web/src/lib/routine-calc.ts`, com testes. Especificação em
  `docs/design/reformulacao-visual.md` §10.
- **Reset do Cofre e novos códigos de recuperação** (API em QA — PL-027, ADR 0006; MINOR).
  `POST /api/vault/reset` apaga o Cofre (entradas, códigos, configuração e avisos de vencimento) para quem
  esqueceu a palavra mestre: exige login, a senha de login e a frase `APAGAR COFRE`; conta no limite de
  tentativas do Cofre, revoga a sessão do Cofre, é idempotente e responde o corpo de `/vault/status`.
  `POST /api/vault/recovery-codes` gera 8 novos códigos e invalida todos os anteriores (exige Cofre aberto +
  palavra mestre + TOTP novo ou código de recuperação). As duas gravam o aviso `vault_security`. Erros
  `VAULT_TEMP_LOCKED` passam a trazer `details.lockedUntil`. `redact` do log cobre senhas, palavra mestre,
  TOTP e códigos. Telas no PL-028.
- **Telas do reset do Cofre e dos novos códigos** (PL-028, verificado pelo QA). No Cofre trancado, **Esqueci a palavra
  mestre**; em Ajustes, **Apagar Cofre e começar de novo** e **Gerar novos códigos**; no Cofre aberto, linha com os
  códigos restantes e aviso quando sobram 2 ou menos. Os códigos aparecem uma única vez (componente único para
  configuração e regeneração) e a tela só libera depois de marcar **Guardei os códigos em um lugar seguro**. Aviso
  `vault_security` com ícone próprio em Avisos. Guia atualizado.
- **Layout do Início salvo na conta** (backend em QA — PL-023). O arranjo dos widgets acompanha o usuário
  em qualquer computador. Formato compacto e versionado (`1:A0B5C1D4`: uma letra por widget + tamanho em
  4 bits), validado na API e no banco. Campo `homeLayout` em `GET /api/auth/me` e gravação por
  `PATCH /api/auth/me`; `null` significa "layout padrão". Coluna `planlifedrb.perfis.layout_inicio` com
  `CHECK` na migration `20261201000001`. Ficará atrás da flag `inicio_layout_personalizavel`.
- **Widgets móveis no Início** (front em desenvolvimento): arrastar, redimensionar e ocultar cartões da tela
  inicial. Mesma flag acima.
- **Versão, build e canal visíveis** (PL-024, em QA): rota autenticada `GET /api/version`
  (`{ version, build, channel, builtAt, flags }`, resposta validada por Zod; `/api/health` continua sem versão).
  Build `AAAAMMDDTHHMMZ.<hash7>` gerado a cada build do front (`build-info.json`), com SHA do commit quando o
  ambiente de build informa e, senão, SHA-256 do conteúdo dos fontes. Canal derivado do ambiente
  (`dev`/`preview`/`beta`/`estável`). O front recebe os valores como constantes de compilação e mostra
  "Nova versão disponível — Recarregar" quando o build da aba difere do da API (checa no boot e ao voltar à aba).
- **Versão única sincronizada** (PL-024): script que copia a versão da raiz para os workspaces e o
  `package-lock.json`, com teste que falha se divergirem.
- **Feature flags** (PL-024, em QA): lista tipada única (API + cópia idêntica no front, conferida por teste),
  padrão por ambiente e estado por uma variável não sensível (`chave=on|off`); chave ou valor inválido só gera
  aviso no log. Flags: `idempotencia_obrigatoria` (só declarada), `inicio_layout_personalizavel` (ligada no
  ambiente local, desligada em preview/produção; esconde o botão "Editar Início"), `notificacoes_sob_demanda`
  (só declarada; ligada fora do ambiente local), `assistente_ia` (desligada ⇒ chat e conversas respondem
  `404 FEATURE_DISABLED`, botão e atalho do assistente somem; configurações e conversas preservadas).
- **Páginas `/version` e `/guide`** (PL-025, em QA), atrás do login, com links discretos em Ajustes e no painel
  do assistente: conteúdo de `docs/produto/` importado no build e renderizado sem HTML cru (leitor próprio, sem
  dependência nova), índice com âncoras estáveis, ilustrações animadas que respeitam movimento reduzido, tabela
  de flags com o estado atual, dúvidas rápidas e FAQ em acordeão acessível com busca. O build falha se a página
  de versão citar ambiente local, comandos, caminhos de máquina ou nomes de variáveis secretas.
- `CHANGELOG.md` e ADR 0005 (versionamento, release e feature flags).

### Alterado
- Finanças: reformulação visual etapa 4 — faixa KPI (saldo/entradas/saídas/reserva), gráfico de fluxo de caixa com barras hachuradas e lente, donut de categorias, metas com medidor, simulador com inputs do design system, cartões em vidro.
- Cofre: reformulação visual etapa 5 — setup com indicador de passo, tela de destrancar e lista em vidro, selos de vencimento (vencida / vence em N dias), folha de senha com botões ink e inputs do design system.
- Login: fundo vivo com manchas radiais, marca tipográfica, cartão em vidro.
- Ajustes: PageHeader, seções em grupos de vidro com separadores.
- Avisos: PageHeader com contagem de não lidos, lista em vidro, cabeçalhos de grupo.
- Versão / Guia: sumário lateral em vidro, sticky no desktop, colapsado no mobile.
- Build: bundle inicial dividido com lazy loading de Cofre, Finanças, Hábitos e Avisos; dependências pesadas em chunks separados.

### Corrigido
- **Caderno: texto mais novo podia se perder com internet lenta** (BUG-004 do QA; aguardando QA; PATCH, só front). Se
  você continuava digitando enquanto o salvamento anterior ainda estava indo, a tela mostrava "Salvo" antes da hora e
  parava de avisar ao fechar a aba; os dois envios também podiam chegar fora de ordem e o texto antigo ficar por último.
  Agora o Caderno salva um envio por vez: o que foi digitado nesse meio sai logo depois, "Salvo" só aparece quando o
  texto mais novo está gravado e o aviso de fechar a aba fica ligado até lá. Código por tela atualizado.
- **Finanças: "1.500" gravava R$ 1,50** (bug do QA de 31/12; aguardando QA; PATCH, só front). O campo de valor lia o
  ponto como decimal: "1.500" virava R$ 1,50 sem aviso e "1.500.000" era recusado como vazio. Agora o valor segue o
  formato brasileiro (ponto é milhar, vírgula é decimal): "1500", "1.500" e "1.500,00" gravam R$ 1.500,00 e
  "1.500.000" grava R$ 1.500.000,00. Embaixo do campo aparece como o valor vai ser gravado, ou um aviso quando não dá
  para entender. Vale para lançamento, saldo da conta, meta, aporte, orçamento e simulador. Código por tela atualizado.
- **Ajustes: Trocar senha voltava erro** (BUG-001 do QA; aguardando QA; PATCH, só front). O botão chamava
  `POST /api/auth/password`, que saiu da API quando o login passou para o Supabase Auth. Agora a troca é feita direto no
  Supabase: confere a senha atual, grava a nova e desconecta os outros aparelhos. Senha atual errada, nova igual à atual,
  nova fraca e sessão expirada viram mensagens claras. Código por tela atualizado.
- **Assistente: prazo único quando a primeira IA falha** (aguardando QA; PATCH). A reserva começava o relógio do zero:
  se a primeira IA demorava e falhava, a soma passava dos 60 s da Vercel e aparecia um erro genérico. Agora o pedido
  inteiro tem 30 s para começar chamadas; sem tempo para a reserva, a mensagem diz o erro da primeira IA e pede para tentar de novo.
- **Assistente: erro da IA certa** (aguardando QA; PATCH). Quando todas as IAs falhavam, aparecia só o erro da
  última (por exemplo "Claude sem crédito" quando quem falhou primeiro foi o Gemini). Agora aparece o da primeira,
  citando o da reserva.
- **Assistente: IA fixada com o modelo certo** (aguardando QA; PATCH). Quando a IA pedida não respondia e outra
  respondia no lugar, a conversa ficava fixada na pedida com o modelo da outra. Agora só fica fixada a IA que de fato respondeu.
- **Assistente: pergunta por qual IA em vez de trocar sozinho** (aguardando QA; PATCH, campo novo `aiChoice` em
  `/api/ai/chat`). Uma frase como "o que tenho no Google Agenda?" trocava a conversa para o Gemini. Agora, quando o
  pedido cita uma IA (Google, Gemini, Claude, Opus, Sonnet, Haiku, OpenAI…), o assistente pergunta por qual IA fazer,
  com botões; a resposta, tocada, digitada ou falada, executa o pedido nela. "Usa o Claude" sozinho continua trocando na hora.
- **Assistente: conversa reaberta começa no automático** (aguardando QA; PATCH, só front). Ao abrir uma conversa
  anterior, a IA fixada na conversa que estava aberta continuava valendo nela.
- **Hábitos: ritmo esperado pelos dias programados** (aguardando QA; PATCH, campo novo `weekExpected` em `/api/habits`
  e `expected` em `weekProgress.habits` do `/api/dashboard`). O selo de ritmo contava os 7 dias corridos da semana para
  qualquer hábito; um hábito de segunda a sexta, na terça, esperava 29%. Agora conta os dias programados (40%), no
  Início e em Hábitos.
- **Início não mostrava plano que ainda vai começar** (aguardando QA; PATCH). O card só listava planos com a data de
  hoje dentro do período; um plano criado hoje com a 1ª sessão amanhã sumia. Agora aparece como "a começar", e os em
  andamento mostram sessões feitas/total. O detalhe de um plano com mais de 366 dias também não dá mais erro.
- **Hábitos: "Semana a semana" e "Horários dos check-ins" davam erro na Vercel** (aguardando QA; PATCH). O rewrite
  `/api/:path*` acrescenta `path` à query e os schemas estritos respondiam 400; a entrada serverless agora tira esse
  parâmetro (`lib/vercel-url.ts`). Sem nenhum check-in no período, "Semana a semana" mostra uma mensagem em vez da
  grade vazia.
- **Datas voltavam em formato errado no ambiente real** (aguardando QA; PATCH). O Postgres devolvia colunas `date` como
  data/hora (`2026-12-10T00:00:00.000Z`): eventos criados (inclusive pelo assistente) não apareciam no dia certo da
  agenda. Agora voltam como `YYYY-MM-DD`, igual aos testes.
- **Assistente de IA: provedor lento não derruba mais a requisição com 504 genérico** (aguardando QA; PATCH). Cada chamada ao
  provedor tem limite de 25 s e devolve `AI_PROVIDER_TIMEOUT` com mensagem legível; o agente não inicia nova chamada
  depois de 30 s e devolve o que já fez. Tempo máximo da função na Vercel subiu de 30 s para 60 s.
  Modelo padrão do Gemini passou de `gemini-flash-latest` (travava) para `gemini-3.5-flash-lite`.
- Rotina: a pílula ao vivo mostrava "Agora: X · até" sem horário quando o item não tinha hora de fim (BUG-QA-M1,
  baixa; verificado pelo QA em 2026-12-04). Agora mostra o mesmo fim que a grade desenha (início + 30 min). O relógio da pílula passa a
  virar no minuto cheio e se atualiza ao voltar para a aba.
- Hábitos "x vezes por semana" que ainda não começaram (BUG-QA-N1, baixa; verificado pelo QA em 2026-12-04): com início numa semana
  futura, o Início somava a meta x na meta da semana enquanto a comparação semanal dava 0. Agora os dois usam a mesma
  regra: semana inteira antes do início não tem meta, em qualquer frequência; na semana em que o hábito começa (mesmo no
  meio dela) a meta é x. Esses hábitos também saem de "Hábitos de hoje" até o dia do início.
- Configuração do Cofre refeita em outra aba enquanto o código era confirmado: a confirmação não marca mais como pronta
  uma configuração cuja chave a sessão não abria (perda de acesso às senhas gravadas). Responde 409
  `VAULT_SETUP_CHANGED`, sem confirmar nem abrir o Cofre, e a tela volta à etapa da palavra mestre com aviso (PL-038,
  verificado pelo QA).
- Dois cadastros simultâneos com o mesmo e-mail: o segundo recebe 409 "E-mail já cadastrado", não mais 500 (BUG-QA-I2,
  verificado pelo QA).
- Guia (`/guide`), "Personalizar o Início": não promete mais que todo cartão vai de 1 a 4 colunas/linhas; cada
  cartão tem um tamanho mínimo e cresce até 4 (BUG-QA-C1).
- Guia, Cofre: usa os rótulos reais dos botões, **Mostrar senha** / **Ocultar senha** e **Copiar senha**, no lugar
  de "revelar" (BUG-QA-C2).
- Guia respeita o interruptor `assistente_ia`: desligado, somem a seção do assistente, o atalho Ctrl/⌘ + K, o
  botão colorido e as perguntas do FAQ sobre o assistente, e entram textos alternativos. O conteúdo ganhou o
  marcador `flag: !chave` (trecho só com a flag desligada), e o marcador sozinho numa linha funciona entre
  linhas de tabela e de lista. A página espera o estado das flags antes de montar o texto (BUG-QA-C2).
- Com `assistente_ia` desligada, a seção "Assistente de IA" some de Ajustes (e do guia); as configurações salvas ficam preservadas.
- Folhas (modais) não roubam mais o foco a cada atualização da tela por trás, e o Tab fica preso dentro delas.
- Códigos de recuperação na tela sem **Guardei**: o Voltar do navegador e qualquer navegação interna pedem confirmação
  (configuração e novos códigos, no Cofre e em Ajustes). Recusar não muda a tela nem o histórico; logout e sessão
  expirada não ficam presos (BUG-QA-F1, verificado pelo QA).
- Sair da configuração do Cofre na etapa dos códigos e voltar logo em seguida mostra o Cofre trancado, e não a
  configuração de novo (verificado pelo QA).
- Abrir uma senha numa aba desatualizada (Cofre apagado ou trancado em outro lugar) fecha a folha e leva à tela certa,
  com o aviso (BUG-QA-F2, verificado pelo QA).
- Códigos de recuperação: a confirmação ao sair vale desde o início do envio ("Gerando…" e "Verificar"), com texto próprio
  do momento, e se solta se o envio falhar. Um status relido durante o "Verificar" não troca mais a tela (BUG-QA-H2,
  verificado pelo QA).
- Tela deslogada: "Primeiro acesso" só aparece quando não há nenhum usuário. Com usuários e cadastro aberto, abre em
  entrar, com **Criar conta**; com cadastro fechado, só entrar. `GET /api/auth/status` ganhou o booleano `hasUsers`
  (BUG-QA-H3, verificado pelo QA).
- Configuração do Cofre: voltar para a aba não esconde mais os códigos de recuperação antes de serem guardados.
- Sessão de login expirada durante o uso do Cofre agora leva à tela de login. Para isso, credencial errada em
  `POST /api/vault/setup/confirm` e `POST /api/vault/master` responde 401 `VAULT_INVALID_CREDENTIALS` (antes
  `UNAUTHORIZED`).
- **Ajustes: Sair não encerrava a sessão** (BUG-002 do QA; aguardando QA; PATCH, só front). O botão chamava
  `POST /api/auth/logout`, que não existe mais, e só apagava o token em memória: a sessão do Supabase ficava salva no
  navegador e voltava ao recarregar a página. Agora Sair encerra a sessão do Supabase neste aparelho antes de voltar à
  tela de login, mesmo sem rede. Código por tela atualizado.

### Segurança
- **Limite de requisições na API** (ADR 0009; aguardando QA; MINOR, tabela nova `rate_limits`). Por minuto: 300 por
  usuário nas rotas logadas, 10 no chat e no teste da IA, 120 por IP nas rotas públicas. Contador no Postgres
  (compartilhado entre instâncias serverless), IP só como HMAC, resposta 429 com `Retry-After`, falha aberta se o
  banco não responder.
- Configuração do Cofre (`POST /api/vault/setup`): cada palavra mestre nova conta no limite do login (5 em 15 min por conta,
  429 no excesso), para a recusa "igual à senha de login" não servir de teste de senhas. Repetir a palavra da configuração
  pendente não conta. A tela tem texto próprio para o bloqueio. Um pedido em andamento não sobrescreve mais um Cofre já
  confirmado (PL-036, verificado pelo QA). As outras rotas estão no PL-037 e no PL-038, logo abaixo.
- Apagar o Cofre (`POST /api/vault/reset`) conta também no limite do login (5 em 15 min por conta, 429), com ou sem Cofre;
  abrir o Cofre ou gerar novos códigos zera só o contador do Cofre. Fecha o caminho em que uma sessão roubada configurava
  um Cofre próprio para testar a senha de login sem limite (PL-037, verificado pelo QA; ADR 0006 §1).
- Trocar a palavra mestre (`POST /api/vault/master`) e confirmar a configuração (`POST /api/vault/setup/confirm`) contam
  no limite do Cofre, e o bloqueio fecha o Cofre aberto. Palavra errada e código errado dão o mesmo erro
  (`VAULT_INVALID_CREDENTIALS`, "Palavra mestre ou código 2FA inválidos", com tentativas restantes). Em `/master`, o
  bloqueio responde 423 com o horário, e a nova palavra igual à senha de login é recusada (400), comparação feita só
  depois de palavra e código aceitos e contada no limite do login (PL-038, verificado pelo QA; ADR 0006 §3).
- Cadastros simultâneos no modo "só o primeiro usuário" criam uma conta só; os demais recebem o mesmo 403 de cadastro
  fechado (BUG-QA-I1, verificado pelo QA).
- Troca da senha de login: a senha atual passa a ter limite de tentativas, no mesmo contador do login (5 em 15 min por
  conta, 429 no excesso). Login, reset do Cofre ou outra troca em andamento com a senha antiga deixam de valer se a senha
  mudar no meio. O texto do 429 agora fala em "senha de login" (BUG-QA-H1, verificado pelo QA).
- Limite de tentativas do login vale também para pedidos paralelos: é reavaliado depois de conferir a senha, um acerto em
  voo não passa pelo bloqueio nem o zera, e há no máximo 5 verificações simultâneas por e-mail. Limites e respostas
  inalterados (BUG-QA-G1, verificado pelo QA).
- Limite de tentativas do Cofre vale também para pedidos paralelos: a contagem é atômica, um bloqueio vigente
  nunca é apagado por um pedido em voo e a credencial só é aceita depois de reavaliar o bloqueio
  (BUG-QA-E1, verificado pelo QA).
- O bloqueio por tentativas erradas fecha o Cofre que estiver aberto, em qualquer aba ou aparelho; o login continua
  válido (decisão do dono, 2026-12-02; ADR 0006; verificado pelo QA).
- O conteúdo das páginas `/version` e `/guide` saiu do bundle JS inicial: as duas rotas carregam sob demanda
  (chunk separado, pedido só depois do login), com esqueleto de carregamento e aviso "Recarregar" se o chunk
  falhar. O build falha se `docs/produto/*.md` voltar para o bundle inicial. Quem souber a URL do chunk ainda
  consegue baixá-lo (é arquivo estático): o ganho é não entregar o texto a qualquer visitante (BUG-QA-C3).
  Efeito colateral: bundle inicial de 549 kB para 488 kB.

### Planejado (decidido em ADR, ainda sem código — entra na 1.0.0)
- **QUEBRA** — Autenticação passa a ser do Supabase Auth; a API deixa de ter cadastro, login, logout e troca
  de senha próprios ([ADR 0001](docs/adr/0001-arquitetura-deploy-supabase-vercel.md)).
- **QUEBRA** — Banco passa de SQLite local para Postgres no Supabase, com RLS também no servidor (ADR 0001).
- Sessões do Cofre persistidas e cifradas, sem depender da memória do servidor
  ([ADR 0002](docs/adr/0002-sessoes-do-cofre-sem-memoria.md), proposto).
- Avisos gerados sob demanda e limpeza diária agendada, sem processo contínuo
  ([ADR 0003](docs/adr/0003-notificacoes-sem-scheduler.md), proposto).
- **QUEBRA** — Header `Idempotency-Key` obrigatório nas criações e no chat da IA, para que reenvio por rede
  instável nunca duplique nada ([ADR 0004](docs/adr/0004-idempotencia-e-requisicoes-unicas.md), aceito).

## [0.1.1] — 2026-12-01

Versão de manutenção: nenhuma capacidade nova, nenhum contrato alterado. Por isso **PATCH**
(ADR 0005 §1).

### Alterado
- **Desempenho e memória da API** (dev-senior). Cálculos de sequência e metas de hábitos passaram a usar
  números de dia inteiros em vez de converter datas a cada passo (laços que iam do início do hábito até
  hoje); a lista do Cofre lê prazo de troca e "hoje" uma vez por requisição em vez de duas consultas por
  senha; formatador de moeda criado uma única vez. Comportamento idêntico, comprovado por testes de
  equivalência contra a implementação anterior. Suíte da API com **112 testes** verdes.
- **Paleta refinada e sistema de ícones** (designer). Tons de texto, cores sólidas e rótulo terciário
  recalculados para contraste WCAG AA nos temas claro e escuro, mantendo a identidade (o índigo, os fundos e
  as cores dos anéis não mudaram). Regras de tamanho e espessura de ícone por contexto, um ícone por
  conceito em todas as telas e blocos de ícone em tom suave legíveis com as 12 cores de usuário. Detalhes e
  tabela de contraste antes/depois em [`apps/web/DESIGN.md`](apps/web/DESIGN.md).

### Corrigido
- **Pop-up do assistente de IA**: o painel abria no fim da página (era preciso rolar para usar o chat),
  porque o estilo flutuante nunca era aplicado. Agora abre flutuando acima do dock, com o campo de texto
  focado e sempre visível, inclusive em telas estreitas, e o botão de fechar fica alcançável.
- Contrastes que reprovavam no WCAG AA (rótulo terciário, textos verde/laranja/vermelho sobre fundos
  suaves, número branco no círculo de "hoje", no selo de avisos e no ícone do Cofre, anel de foco).

### Segurança
- Sessões do Cofre que expiram sem o usuário voltar agora são descartadas, e a chave de dados é apagada da
  memória do servidor. Antes, ela só saía da memória quando o próprio usuário voltava ou o servidor reiniciava.

## [0.1.0] — 2026-11-28

Primeira versão funcional (data reconstruída a partir das migrations e do backlog).

### Adicionado
- **API completa** (Fastify + Zod, SQLite embutido, 100 testes):
  - Rotina/Agenda com eventos, tarefas, estudos, treinos e lembretes; recorrência diária, semanal e mensal
    com edição de "só esta / desta em diante / todas"; conclusão por ocorrência; detecção de conflitos.
  - Planos de estudo por dias, semanas ou meses a partir de um roteiro de tópicos, com pré-visualização e
    sessões de revisão.
  - Hábitos com modelos prontos, frequência diária, por dias da semana ou N vezes por semana; sequência,
    recorde, taxa de 30 dias, meta semanal em % e histórico.
  - Finanças: contas, lançamentos, categorias, orçamento por categoria e mês (com cópia do mês anterior),
    metas com aportes e ritmo necessário, reserva de emergência, fluxo de caixa e simulador de investimento.
  - Cofre de Senhas: palavra mestre + verificação em duas etapas (app autenticador) + 8 códigos de
    recuperação; cifragem por entrada; gerador e medidor de força; histórico das 5 últimas senhas; alerta de
    troca (padrão 90 dias); bloqueio temporário após tentativas erradas; tranca sozinho após 10 minutos.
  - Avisos in-app: eventos próximos e importantes, tarefas atrasadas, hábitos pendentes, senhas vencidas ou
    vencendo, orçamento estourado, metas com prazo próximo ou atrasadas.
  - Assistente de IA configurável (Google Gemini ou provedor compatível com OpenAI) que consulta e cria
    eventos, planos, hábitos, lançamentos, metas e orçamentos. Sem acesso ao Cofre. Chave do provedor
    guardada cifrada.
  - Painel do Início com agenda do dia, hábitos, meta da semana, finanças, planos ativos e estado do Cofre.
- **Front-end** (React + Vite + TypeScript), direção visual "Apple Calendário/Saúde": dock inferior,
  anéis de progresso, grade de calendário dia/semana/mês, mapa de calor de hábitos, temas claro/escuro/sistema,
  assistente com atalho Ctrl/⌘ + K.
- **Estrutura Supabase**: schemas `ecossistema` e `planlifedrb`, 19 tabelas com RLS, gatilhos de perfil em
  `auth.users`, escrita no Cofre e nas configurações de IA bloqueada para o cliente; 34 testes PGlite e
  gerador do `TESTVALIDATIONS.md`.

[Não lançado]: #não-lançado
[0.1.1]: #011--2026-12-01
[0.1.0]: #010--2026-11-28
