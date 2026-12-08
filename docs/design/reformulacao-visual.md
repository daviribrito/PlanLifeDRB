# Reformulação visual "Vidro calmo"

Status: **etapa 1 aprovada pelo QA (shell + Início); etapa 2 (Rotina/Agenda) aprovada; etapa 3 (Hábitos) entregue,
aguardando QA** — ver §10–§12. Etapas 4, 5 e 6 entregues (§13–§15). Etapa 7 (polimento) entregue em 2026-12-07,
aguardando QA (§16). Dono: designer-ux-ui. Data: 2026-12-04 (atualizado em 2026-12-07).
Design system: `apps/web/DESIGN.md`. Capturas: `docs/design/capturas/etapa1/`.

Referência: template "Corbel" (Code and Chill, 21st.dev). A linguagem visual foi recriada em CSS próprio com tokens.
Não há Tailwind, shadcn, `motion`, dependência nova nem código copiado do template.

## 1. Objetivo

Deixar o PlanLife mais calmo e mais "painel pessoal" sem perder o que já funciona: widgets móveis, flags,
acessibilidade e cores de significado. A reformulação é feita **por etapas**. Em cada etapa uma área recebe o
tratamento completo, e as outras só recebem o mínimo para não ficarem incoerentes.

## 2. O que a etapa 1 entregou

### Shell (todas as telas)
| Peça | Comportamento | Arquivos |
|---|---|---|
| Fundo | Cor base e 3 manchas radiais desfocadas que derivam devagar (26/32/22 s). Com movimento reduzido, o fundo fica parado. | `components/Shell.tsx` (`Backdrop`), `styles/shell.css` |
| Dock vertical (≥ 1024px) | Cápsula de tinta à esquerda com dica ao passar o mouse ou focar. Ponto marca a página ativa e outro ponto indica avisos não lidos. Último botão alterna o tema. | `components/Dock.tsx` |
| Barra inferior (< 1024px) | 4 destinos e **Mais**, que abre uma folha (Cofre, Avisos com contador, Ajustes, Guia, Versão, tema). | `components/Dock.tsx` (`TabBar`) |
| Barra superior | Monograma "P" com "PlanLife**DRB**", abas em pílula e avatar com iniciais, que leva a Ajustes. | `components/Shell.tsx` (`TopBar`, `PillTabs`) |
| Abas em pílula | As bordas esquerda e direita da pílula animam separadamente: a da frente leva 300ms e a de trás 560ms, com 40ms de atraso. O texto claro é recortado por `clip-path` com as mesmas variáveis. Badges mostram hábitos que faltam hoje e senhas vencidas ou vencendo. Abaixo de 1440px aparecem 3 abas e **Mais**. | idem, `styles/tokens.css` (`@property --pl/--pr`) |
| Cabeçalho | Palavras do título sobem de uma máscara. Pílula de status ao vivo. | `components/PageHeader.tsx` |
| Controles | Segmentado com polegar deslizante, botões de 40px (`glass`, `ink`, `ghost`), inputs com raio 14, switch 48×28. | `components/ui.tsx`, `styles/app.css` |
| Toast | Pílula de tinta no rodapé, com ícone em círculo menta (ok) ou vermelho (erro). | `components/Toast.tsx`, `styles/app.css` |
| Tema e paleta | Claro/escuro e as paletas Mono (padrão), Pastel, Ocean e Sage, salvos no aparelho e aplicados antes da primeira pintura. Seletor em **Ajustes → Aparência**. | `lib/theme.ts`, `index.html`, `pages/Settings.tsx` |

### Início
| Peça | Dados (só API existente) |
|---|---|
| Pílula de status | Próximo item de hoje (`/dashboard` › `routine.today`). Sem próximo item: "Hábitos de hoje: X de Y". Sem nada: "Tudo em dia hoje". |
| Faixa KPI (4 tiles fixos, não são widgets) | ver §3 |
| G · Índice do dia (medidor) | Concluídos ÷ concluíveis de hoje: hábitos agendados hoje e itens da agenda de hoje do tipo tarefa, estudo ou treino. Chip "feitos/total". |
| H · Saldo mensal | `/finance/reports/cashflow?months=12` › `netCents` por mês. A média é calculada sobre os meses com movimento. |
| I · Ritmo da agenda | `/routine/range?from=hoje-27&to=hoje`: ocorrências com horário contadas por dia da semana × período (madrugada 0–6h, manhã 6–12h, tarde 12–18h, noite 18–24h). 5 níveis relativos ao máximo. |
| J · Gastos por categoria | `/finance/reports/month` › `categories[].spentCents`: as 5 maiores mais "Outras". |
| A–F | Os widgets que já existiam, sem mudança de conteúdo. Anéis e legenda de Meta usam `--c-routine`. |

## 3. Mapeamento KPI → dados

| Tile | Número | Selo (variação) | Mini-gráfico | Link |
|---|---|---|---|---|
| Agenda de hoje (céu) | `routine.today.length` | Comparado com o número de ontem (`/routine/range`), com a seta pelo sinal. O tom fica neutro porque mais compromissos não é bom nem ruim. | Barras: itens por dia nos últimos 7 dias | Ver agenda → /rotina |
| Hábitos na semana (menta) | Σ min(feitos, meta) ÷ Σ metas (`weekProgress.habits`) | Pontos acima ou abaixo do ritmo esperado (dia da semana ÷ 7). Acima é verde, abaixo é vermelho. | Anel com o % | Ver hábitos → /habitos |
| Saldo do mês (limão) | `finance.month.incomeCents − expenseCents` (todos os lançamentos do mês, ver abaixo) | % contra o mês anterior inteiro (cashflow). Subir é verde. Variação que arredonda a 0% mostra o selo neutro "≈ mês". | Sparkline dos últimos 6 meses | Ver finanças → /financas |
| Gastos do mês (coral) | `finance.month.expenseCents` (idem) | % contra o mês anterior inteiro. **Gastar menos é verde.** | Equalizador com as 5 maiores categorias | Ver gastos → /financas |

### Quando não há base de comparação (o selo some) — BUG-QA-L5
Os cálculos ficam em `apps/web/src/lib/home-calc.ts`, testados em `home-calc.test.ts`. "Sem base" devolve `null` e o tile
mostra o número sem selo.

| Tile | Sem base quando |
|---|---|
| Agenda de hoje | Ontem ainda não carregou (`/routine/range` pendente ou com erro) **ou** ontem não teve nenhum compromisso. Conta nova cai aqui. |
| Hábitos na semana | Nenhum hábito com meta na semana (Σ metas = 0). O ritmo esperado sempre existe. |
| Saldo do mês | O mês anterior não está na série do fluxo de caixa (procurado **pelo mês**, não pela posição) **ou** não teve nenhum lançamento (entradas = saídas = 0). Se o mês anterior teve movimento e saldo exatamente 0, a variação aparece em reais. |
| Gastos do mês | O mês anterior não está na série **ou** não teve saídas (saídas = 0). |

### O que entra no "mês" (BUG-QA-L1)
A API soma **todos os lançamentos com data no mês**, inclusive os com data mais adiante no mês (contas já lançadas
para o dia 30, por exemplo). **Escolha: ajustar o texto, não filtrar no front.**
- Assim o número é o mesmo da tela Finanças e do donut "Gastos por categoria".
- A comparação fica coerente: mês atual inteiro contra o mês anterior inteiro.
- Filtrar só até hoje exigiria buscar a lista de lançamentos do mês só para o tile, e o donut e Finanças continuariam
  mostrando outro total.

Se o dono preferir "até hoje" nas duas telas, isso é uma regra da API, a ser decidida pelo CTO.

Cada tile tem o botão **"Como é calculado"** com o texto acima em linguagem simples. O selo sempre traz a seta
**e** um texto, então a cor nunca é a única pista. A versão para leitor de tela (`sr`) descreve a variação por
extenso.

## 4. Estados

| Onde | Carregando | Vazio | Erro |
|---|---|---|---|
| Início inteiro | `HomeSkeleton`: esqueleto dos 4 tiles e da grade | — | Tela de erro já existente, com "Tentar de novo" |
| Tiles | Esqueleto | "—" e legenda explicando o motivo (ex.: "nenhum hábito com meta", "sem gastos ainda"). Sem selo. | Herdam o erro do `/dashboard` |
| Selos | Escondidos até chegar o dado de comparação | Sem base para comparar: o selo some (nunca aparece "+0%" enganoso). Regras por tile em §3. | Sem selo |
| H Saldo mensal | Esqueleto 190px | "Sem lançamentos ainda" + **Lançar em Finanças** | `WidgetError` "Não foi possível carregar." + **Tentar de novo** |
| I Ritmo | Esqueleto | "Agenda vazia nessas semanas" + **Abrir a Rotina** | idem |
| J Gastos | Esqueleto | "Nenhum gasto neste mês" | idem |
| G Índice | — (usa `/dashboard`) | "Nada para concluir hoje: nenhum hábito agendado nem tarefa na agenda." | — |
| Sucesso | — | "Tudo concluído hoje. Bom trabalho." (G); "Tudo em dia hoje" (pílula) | — |

## 5. Microcopy nova

- Barra/menus: "Mais", "Seções", "PlanLifeDRB, ir para o Início", "{nome}: abrir Ajustes", "Usar tema escuro" / "Usar tema claro".
- Badges (leitor de tela): "2 hábitos faltam hoje", "1 senha precisa de troca".
- Tiles: "Como é calculado", "+2 vs ontem", "igual a ontem", "no ritmo", "−46 pts", "≈ novembro", "mais em Moradia".
- Convite: "**Novos widgets:** Índice do dia, Saldo mensal, … Seu layout salvo continua igual até você adicioná-los." · "Adicionar ao Início" · "Agora não".
- Ajustes: "Paleta" · Mono "Preto e branco" · Pastel "Índigo e tons suaves" · Ocean "Azul profundo" · Sage "Verde sálvia" · "Fica salva neste aparelho. Cores de alerta e de cada módulo (como o laranja do Cofre) não mudam."

## 6. Acessibilidade

- **Foco visível:** anel sólido do acento, ≥ 4.9:1 no pior caso.
- **Contraste no cartão "Hoje" (BUG-QA-L2):**
  - "A seguir" usa o tom do item misturado a 45% com `--label`.
  - A pílula de contagem regressiva usa o acento misturado a 75% com `--label`, sobre fundo opaco.
  - Pior caso calculado: 5.0:1 e 6.9:1 nas 8 combinações de tema e paleta.
- **Foco inicial (BUG-QA-L3/L4):**
  - O menu "Mais" das abas foca o primeiro item só ao abrir; atualizações de dados não mexem no foco.
  - A folha "Mais" da barra inferior abre no primeiro link (Cofre), via a prop `initialFocus` do `Sheet`.
- **Ordem de foco:** marca → abas → avatar → ações do cabeçalho → tiles → widgets.
  - O dock vem depois do conteúdo no DOM. É aceitável porque as abas do topo cobrem os mesmos destinos, mas fica registrado como pendência para a etapa 2.
- **Menus:**
  - "Mais" das abas: segue o padrão disclosure (`aria-expanded`/`aria-controls`), foca o primeiro link, fecha com Esc devolvendo o foco e fecha com clique fora.
  - Folha "Mais": prende o Tab, fecha com Esc e foca o primeiro link.
- **Gráficos:**
  - Barras: setas, Home e End, com `aria-live`.
  - Mapa de calor: foco itinerante por setas.
  - Donut: legenda em botões `aria-pressed`.
  - Medidor: `role="meter"`.
  - Todos têm uma tabela `sr-only`, embrulhada em `div.sr-only` para não alargar a página.
- **Título animado:** o texto completo fica em `sr-only` e as palavras animadas ficam `aria-hidden`.
- **Movimento reduzido:** fundo parado, sem subida, count-up direto ao valor, pílula e lente sem deslizar. Verificado: 0 animações rodando.
- **Alvos:** dock 44px, barra inferior 64px, botões 40px (ícones `sm` de 32px só no desktop).

## 7. Decisões (e por quê)

1. **Monograma "P" provisório.** O produto não tem logo (PRODUCT.md), e a regra "não fabricar marca" continua valendo. É tipografia pura, fácil de trocar.
2. **Faixa KPI fixa, não widget.** Os 4 números são o resumo mínimo do dia. Deixá-los móveis criaria layouts sem resumo. Os widgets continuam livres abaixo.
3. **Widgets G–J com convite.** Layout salvo antes deles não pode mudar sozinho: as letras novas ficam ocultas e um convite oferece adicioná-las. A resposta fica no aparelho (`plan.home.novos-widgets-v2`).
4. **Cor do selo pelo significado, não pelo sinal.** Gasto que caiu fica verde. Agenda maior fica neutra.
5. **Paleta só no aparelho.** Não existe campo na conta e esta etapa não cria rota. O comportamento é o mesmo do tema. Vai para o backlog.
6. **`--c-routine` separado do acento.** O acento agora muda com a paleta (no mono é preto), mas a Rotina precisa manter a cor dela.
7. **Mono como padrão.** É o mais próximo da referência e o mais neutro. O índigo original continua disponível na paleta Pastel.
8. **Telas antigas com ajuste mínimo.** Recebem vidro, controles novos, título com entrada simples e correções de convivência: login em vidro, overflow de Hábitos no celular, selo e orb.

## 8. Plano das próximas etapas

| Etapa | Tela | Escopo de design | Depende de backend? |
|---|---|---|---|
| 2 (entregue, ver §10) | **Rotina** | `PageHeader` com status ("ao vivo" no item em andamento). Grade semana/dia em vidro com a linha do agora em tinta. Segmentado Dia/Semana/Mês com polegar. Folha de evento com inputs novos. Tile "horas planejadas na semana". Revisar a ordem do dock no DOM (pular para o conteúdo). | Não |
| 3 | **Hábitos** | Cartões com tile pastel por hábito. Heatmap anual em 5 níveis (hoje só feito/não feito). Comparação semana a semana. Cartão vazio quando o hábito é novo (hoje o mapa fica quase vazio). | **Sim** — backend aprovado (§11); tela entregue, aguardando QA (§12) |
| 4 (entregue, ver §13) | **Finanças** | KPI de saldo, entradas, saídas e reserva. Fluxo de caixa no estilo das barras hachuradas com lente. Donut de categorias reaproveitado. Metas com medidor. Simulador com inputs novos. | Não |
| 5 (entregue, ver §14) | **Cofre** | Manter o laranja-queimado. Setup em etapas com o segmentado novo. Lista em vidro com selo de vencimento. Folha de senha com botões `ink`. Sem tile pastel (não exibir números sensíveis). | Não |
| 6 (entregue, ver §15) | **Ajustes, Avisos, login, /guide, /version** | Ajustes em grupos de vidro. Avisos com pílula de status. Login com o fundo vivo e a marca. Páginas de documentação com sumário lateral em vidro. | Campo de paleta/tema na conta (opcional; não feito, segue no backlog PL-039) |
| 7 (entregue, ver §16) | **Polimento** | Auditoria de contraste nas 8 combinações, `prefers-contrast`, revisão do bundle (dividir o chunk de 543 kB). | Não |

## 9. Backlog gerado

Registrado em `docs/backlog.md` (PL-039, proposta; numeração a confirmar pelo CTO):
- Campo de **tema e paleta na conta** (hoje ficam no aparelho).
- **Histórico agregado de check-ins** por semana para comparar hábitos semana a semana.
- **Hora do check-in** de hábitos para um mapa de calor de hábitos por período.
- Divisão do bundle principal (aviso de chunk > 500 kB, que já existia antes da etapa).

## 10. Etapa 2 — Rotina/Agenda (entregue 2026-12-04, aguardando QA)

### Dados (só rotas existentes; nenhuma rota nova)
- `GET /routine/week?date=` (vistas Dia e Semana, e uma consulta à parte de "hoje" para a pílula, renovada a cada 60 s).
- `GET /routine/range` (vista Mês), `GET/POST/DELETE /routine/plans` (planos de estudo), rotas de evento já usadas
  pela `EventSheet` (criar, editar, excluir, concluir, recorrência com escopo).
- Cálculos novos em `apps/web/src/lib/routine-calc.ts` com testes em `routine-calc.test.ts`: `span`, `layoutDay`,
  `timeAtOffset`, `periodSummary`, `liveStatus`, `recurrenceSummary`, `occurrenceLabel`, `weekStartOf`,
  `periodTitle`, `periodAnnouncement`, `stepCursor`, `gridNeighbor`.

### Layout
| Bloco | O quê |
|---|---|
| Cabeçalho | "Rotina", subtítulo com o período visível, pílula ao vivo, ações "Plano de estudos" (vidro, `CalendarRange`) e "Novo evento" (primário). |
| Barra | Segmentado Dia/Semana/Mês · anterior / Hoje / próximo (rótulos por vista) · pílula de resumo (itens, horas planejadas, concluídos/concluíveis com barra `--c-routine`). |
| Faixa da semana | Só na vista Dia: 7 dias, escolhido em tinta, hoje sublinhado, ponto quando há itens. |
| Grade | Vidro; coluna de hoje com 5% de `--c-routine`; hoje e linha do agora em tinta (`--tab-pill`). Mês: célula de hoje em tinta. |
| Planos de estudo | Lista de tiles `CalendarRange` com progresso; "Novo plano". |
| Celular (≤ 720px) | Abre em Dia; ações quebram em linha; barra empilha; faixa de 7 dias cabe em 375px sem rolagem lateral. |

### Estados
| Estado | Comportamento |
|---|---|
| Carregando | Esqueleto da grade (`.rt-loading`); anúncio "Carregando dezembro de 2026". |
| Erro | Cartão "Não deu para carregar a agenda agora." + "Tentar de novo" (refaz a consulta). Planos têm o mesmo par. |
| Vazio | Pílula no centro da grade: "Semana livre." / "Dia livre." + "Clique duas vezes num horário ou use Novo evento." Planos: "Nenhum plano ainda" + "Criar um plano". Pílula: "Dia livre hoje". |
| Sucesso | Toasts existentes (criar, salvar, concluir, excluir). |
| Folha de evento | "Carregando o evento…" e mensagem de erro ao abrir; Salvar desabilitado até a definição chegar. |

### Microcopy nova
"Agora: X · até HH:MM", "HH:MM X · em N", "Nada mais hoje", "Dia livre hoje", "N itens", "N h planejadas",
"N/M concluídos", "Semana anterior / Próxima semana" (Dia: "Dia anterior / Próximo dia"; Mês: "Mês anterior /
Próximo mês"), "Ir para hoje", "Planos de estudo", "Excluir plano", "Excluir plano e sessões", "Pular para o
conteúdo", frases de recorrência ("Não se repete", "Todos os dias", "De segunda a sexta", "Sábados e domingos",
"Toda seg, qua e sex", "Todo mês no dia 4", ", até 31/01/2027").

### Acessibilidade
- **Ordem do Tab:** pular para o conteúdo → marca → abas → avatar → dock → conteúdo. O dock foi movido para antes
  de `<Routes>` no DOM; a guarda de saída e o layout do Início não mudaram (conferido).
- **Grade navegável:** foco itinerante (um bloco no Tab), setas/Home/End via `gridNeighbor`, Enter abre a folha,
  ajuda em `#cal-help`, `aria-label` completo por bloco, linha do agora `aria-hidden`.
- **`aria-live`:** troca de período anuncia "Semana de seg, 7 dez a dom, 13 dez: 12 itens"; resumo da recorrência
  na folha também é `aria-live`.
- **Movimento reduzido:** 0 animações rodando (conferido).
- Alvos ≥ 44px na faixa da semana e na navegação do celular.

### Decisões (e por quê)
1. **Hoje/agora em tinta, não vermelho.** Vermelho comunica atraso/erro; usar no "hoje" competia com alertas. A
   tinta acompanha tema e paleta.
2. **Foco itinerante na grade.** Uma semana cheia teria dezenas de paradas no Tab; com setas a grade vira um único
   ponto de parada.
3. **Dock antes do conteúdo + link de pular.** Corrige a ordem do Tab (antes o dock vinha depois da página) sem
   mudar a posição visual.
4. **Folha de confirmação para excluir plano.** `window.confirm` quebrava o visual e o foco; a folha explica que as
   sessões vão junto.
5. **`CalendarRange` em todo lugar para planos** (Rotina e "Planos ativos" do Início).
6. **Fim ausente ou ≤ início vira +30 min** no desenho da grade, para nenhum bloco sumir.
7. **Salvar bloqueado até a definição carregar** na folha: antes dava para salvar um evento recorrente sem a regra
   carregada (bug latente).

### Ficou para depois
- Criar evento pelo teclado direto num horário da grade (hoje o clique duplo não tem equivalente; o teclado usa
  "Novo evento").
- Arrastar para mover/redimensionar bloco.

### Capturas
`docs/design/capturas/etapa2/`: semana nas 4 paletas × 2 temas, celular claro/escuro, mês, vazio, erro, folha de
evento (nova semanal e recorrente), confirmação de exclusão de plano, link de pular, Início depois da etapa.

## 11. Etapa 3 — Hábitos: backend (dev-senior, 2026-12-04, aprovado pelo QA em 2026-12-04; BUG-QA-N1 corrigido, aguardando QA)

A tela é do designer, depois que o QA aprovar a API. Só acréscimos: nenhuma rota existente mudou de forma
incompatível, e o Início continua usando `stats.thisWeek` e `/dashboard` como antes.

| Precisa | Rota | Resposta |
|---|---|---|
| Heatmap anual (5 níveis) | `GET /habits/:id/history?from&to` (já existia; até 366 dias) | por dia: `scheduled`, `done`, `value` (minutos, quando informado), `note`, **`time`** (novo). Os 5 níveis saem de `done` + `value`/`targetMinutes` no front. |
| Comparação semana a semana | **`GET /habits/weekly?weeks=1..53&to=`** (padrão 12, até hoje) | `weeks[{weekStart, weekEnd}]`; `habits[{habitId, name, icon, color, frequencyType, startDate, weeks[{weekStart, weekEnd, done, target, percent}]}]`; `totals[...]` |
| Mapa por período do dia | **`GET /habits/checkin-times?from&to&habitId`** (padrão 90 dias, até 366) | `{from, to, timezone, total, withTime, grid[7][24]}`: dia da semana (0 = domingo) × hora local |
| Cartão vazio de hábito novo | `startDate` em `weekly`, e `target: 0` nas semanas antes do início | — |

Regras que a tela precisa saber:
- Semanas de segunda a domingo; a última é a semana de `to` e inclui dias ainda por vir (como `stats.thisWeek`).
- Meta por semana: dias programados a partir do início (diário e dias específicos; só contam check-ins nesses dias)
  ou x vezes (qualquer dia conta; `done` pode passar de `target`, `percent` para em 100). Total = Σ min(feitos, meta)
  ÷ Σ metas, a mesma conta do `weekProgress.habits` do Início. Só hábitos ativos (arquivados saem).
- Regra única (BUG-QA-N1): a semana atual de `weekly` é sempre igual a `stats.thisWeek` e ao Início. Semana inteira
  antes do início do hábito = 0/0 em qualquer frequência. "x vezes" que começa no meio da semana tem meta x **cheia**
  nessa semana (igual à sequência em semanas); começando perto do domingo, 100% pode não ser alcançável nela.
  "Hábitos de hoje" do Início só lista "x vezes" a partir do dia do início.
- Hora do check-in = quando ele foi **registrado** (`created_at`, que já existia; sem coluna nova nem migração), no fuso
  atual do usuário. Só vale se o registro foi feito no próprio dia do check-in: marcação retroativa (ou feita depois,
  pela agenda) fica com `time: null` e fora da grade, mas conta em `total`. Desfazer e refazer grava a hora nova;
  repetir o check-in não muda a hora. Check-ins antigos já têm hora.
- Mudar o fuso recalcula as horas (podem mudar de dia e sair da grade). Hábitos arquivados entram na grade de horários
  (é histórico do usuário), mas não na comparação semanal.
- Estados vazios: conta sem hábitos → `habits: []` e totais zerados; sem check-ins com hora → `withTime: 0`.

## 12. Etapa 3 — Hábitos: tela (designer, entregue 2026-12-04, aprovado pelo QA em 2026-12-04; BUG-QA-N2 a N4 abertos, baixos)

### Dados (só rotas existentes; nenhuma rota nova)
- `GET /habits` (lista, hoje, sequências, `stats.thisWeek`), `GET /habits?archived=true` (sob demanda),
  `GET /habits/weekly?weeks=` (12 sem. no KPI e na matriz; 26 e 53 pelo segmentado; 12 no detalhe),
  `GET /habits/checkin-times?from&to[&habitId]` (90 dias padrão; 30 dias e 12 meses; 90 dias no detalhe),
  `GET /habits/:id/history?from&to` (mapa do cartão até 26 semanas; mapa do ano no detalhe; dias do Registrar),
  `PUT/DELETE /habits/:id/checkins/:date` (check rápido, Registrar e "Desmarcar o dia"), rotas de criar, editar,
  arquivar, restaurar e excluir que já existiam.
- Cálculos novos em `apps/web/src/lib/habits-calc.ts` (27 testes em `habits-calc.test.ts`): progresso de hoje,
  maior sequência, tipo e tom do dia, colunas do mapa, hábito novo, faixa de 7 dias, % e tom da semana, comparação
  com a semana passada, totais por período do dia, pico de horário, frases e rótulos acessíveis. Cobrem virada de
  semana (seg→dom), datas civis em UTC (sem efeito de fuso), meta 0, nada de NaN/Infinity e estados vazios.
- Rotina: `liveStatus` ganhou `endsAt`; novo `msToNextMinute` (testes em `routine-calc.test.ts`).

### Layout
| Bloco | O quê |
|---|---|
| Cabeçalho | "Hábitos", subtítulo "sex, 4 dez · 2 de 5 feitos hoje", pílula ao vivo, "Adicionar hábito" (primário). |
| Faixa KPI | Hoje (anel) · Meta da semana (ritmo vs. semana passada + mini barras de 8 semanas) · Maior sequência · Horário mais comum (equalizador madrugada/manhã/tarde/noite). |
| Seus hábitos | Cartões em vidro: ícone em tile pastel, nome (abre o detalhe), Registrar, check grande; pílulas; "Esta semana" com 7 pontos e barra; mapa de até 26 semanas ou "Primeiras duas semanas". |
| Semana a semana | Matriz Total + hábitos × semanas; segmentado 12 sem./26 sem./1 ano; leitura "Esta semana · 45% da meta · semana passada 85%". |
| Horários dos check-ins | Seletor de hábito + segmentado 30 dias/90 dias/12 meses; grade 7×24; frase de cobertura e pico. |
| Arquivados | "Ver arquivados" carrega a lista com Restaurar e Excluir. |
| Celular (≤ 720px) | KPIs 2×2, cartões em coluna, matriz e mapas rolam na horizontal dentro do cartão (página sem rolagem lateral em 375px, conferido). |

### Estados
| Estado | Comportamento |
|---|---|
| Carregando | Esqueleto dos KPIs e cartões; mapas e seções com esqueleto próprio. |
| Erro | Cartão "Não deu para carregar seus hábitos agora." + "Tentar de novo"; matriz, horários, histórico, arquivados e modelos têm erro próprio com "Tentar de novo". |
| Vazio (sem hábitos) | Cartão "Comece com um hábito" + "Ver modelos"; seções de semana e horários não aparecem. |
| Hábito novo (< 14 dias) | "Primeiras duas semanas": 14 casas a partir do início, futuras com contorno, frase "3 dias de hábito, 2 feitos. O mapa completo aparece em 11 dias." (ou "Começou hoje." / "Começa …"). |
| Sem horários | "Nenhum check-in neste período." ou "Nenhum check-in com horário neste período." + explicação de que marcações atrasadas ficam sem hora. |
| Sucesso | Toasts: "Marcado como feito", "Registro atualizado", "Dia desmarcado", "Hábito arquivado. Ele fica em “Ver arquivados”.", "Hábito restaurado", "Hábito excluído". |

### Microcopy nova
"Faltam N hoje", "Falta 1 hoje", "Tudo feito hoje", "Nada programado hoje", "Meta da semana", "Maior sequência",
"Horário mais comum", "Esta semana", "Primeiras duas semanas", "Semana a semana", "Quanto da meta você cumpriu em
cada semana, de segunda a domingo.", "Horários dos check-ins", "Quando você costuma marcar, no seu fuso.",
"N de M check-ins com horário. Os marcados depois do dia ficam fora do mapa.", "Registrar · X", "Minutos", "Nota",
"Desmarcar o dia", "Ver arquivados", "Restaurar", "em aberto", "sem marcação", "antes do início", "em andamento",
rótulos de célula ("qui, 3 dez: feito, 25 min, marcado às 07:12"; "Semana de seg, 30 nov a dom, 6 dez (em
andamento): 2 de 5, 40%"; "Domingo, 23h–00h: 1 check-in").

### Acessibilidade
- **Gráficos com foco itinerante:** mapa do cartão, mapa do ano, matriz, barras e horários são um ponto de Tab cada;
  setas/Home/End andam célula a célula (a célula ativa rola para a vista), a linha de leitura mostra a célula e um
  `aria-live` anuncia só os movimentos do teclado. Tabela `sr-only` com todos os valores.
- **Folhas:** foco preso, Esc fecha, foco inicial no primeiro campo (exclusão: em Cancelar); status do Registrar
  em `aria-live`; contador da nota.
- Ícones do formulário com nomes em português; cores com nome ("verde", "índigo"…) em vez de só amostra.
- Alvos ≥ 44px nos chips de dia, check e botões dos cartões. Cor nunca é a única pista: hoje tem aro, semana atual
  é hachurada, antes do início é só contorno.
- **Movimento reduzido:** cartões e barras aparecem prontos; células e pontos trocam sem transição.

### Decisões (e por quê)
1. **5 tons por minutos vs. meta**, não por contagem: um hábito diário só tem 0 ou 1 check-in por dia; os minutos são
   o único sinal de intensidade. Sem meta de minutos, todo dia feito usa o tom 3 (sem falsa gradação).
2. **Hoje não feito = "em aberto"**, com tom neutro: o dia ainda não acabou, e pintar como falha desanima.
3. **Hábito novo troca o mapa por 14 casas.** Um mapa de 26 semanas com 2 dias pintados parecia vazio/quebrado.
4. **Matriz de semanas em vez de linhas sobrepostas:** com 5+ hábitos as linhas embolam; a matriz lê bem nos dois
   sentidos (um hábito ao longo do tempo, todos numa semana) e repete a linguagem do mapa.
5. **Horários em grade 7×24 com linhas seg→dom**, mesma ordem do resto do app; o "Horário mais comum" agrupa em 4
   períodos para um KPI legível.
6. **Registrar numa folha própria, sem tirar o check rápido:** marcar continua com um toque; minutos e nota são
   opcionais. Os últimos 7 dias cobrem o "esqueci de marcar ontem" sem abrir a Rotina.
7. **Folha de confirmação para excluir** (mesmo padrão da etapa 2), no lugar de `window.confirm`.
8. **Relógio da pílula no minuto cheio** e recálculo ao voltar para a aba: antes podia ficar até 59 s atrasado e,
   com a aba em segundo plano, mostrar um item que já tinha acabado.

### BUG-QA-M1 (Rotina)
A pílula "Agora: X · até" ficava sem horário quando o item não tinha fim. Agora usa `endsAt` de `liveStatus`, o
mesmo fim desenhado na grade (+30 min quando falta fim) — conferido no navegador: "Agora: Revisão sem fim · até
18:46". De brinde, `<p class="rt-summary">` virou `div` (havia um `div` dentro de `p`, erro no console).

### Ficou para depois
- Limpar só os minutos de um dia: a API mantém o valor antigo quando recebe `null` (COALESCE); hoje dá para
  desmarcar o dia e marcar de novo. Registrado no backlog.
- Pílula ao vivo do Início ainda roda a cada 60 s, sem alinhar ao minuto (fora do escopo da etapa).
- Arrastar para reordenar hábitos.

### Capturas
`docs/design/capturas/etapa3/`: desktop escuro mono, desktop claro mono (semana e horários), celular claro pastel
(topo, cartão, semana a semana, horários), hábito novo no celular, folha Registrar, folha de detalhe, depois de
registrar, BUG-QA-M1 na Rotina.

## 13. Etapa 4 — Finanças (designer, entregue 2026-12-04, aguardando QA)

### Dados (só rotas existentes; nenhuma rota nova)
- `GET /finance/summary` (tiles, cartões do topo, donut, orçamento), `GET /finance/reports/cashflow?months=6`,
  `GET /finance/goals`, `GET /finance/transactions`, `POST /finance/simulate`.
- Cálculos puros em `src/lib/finance-calc.ts` (`kpiTiles`, `cashflowAxis`, `cashflowBars`, `goalProgress`,
  `goalMeterText`, `monthsText`), testados em `finance-calc.test.ts`.

### Layout (de cima para baixo)
1. `PageHeader` "Finanças" + mês; ações **Nova meta** (`btn glass`) e **Lançamento** (`btn ink`).
2. Faixa KPI `.kpi-band.fin-kpi`: **Saldo total** (vidro neutro; número verde se positivo, vermelho se negativo;
   "em N contas"), **Entradas do mês** (céu, `--tile-1`; "poupou X%"), **Saídas do mês** (coral, `--tile-4`;
   "mais em {categoria}"), **Reserva** (limão, `--tile-3`; "N meses" ou "— meses"; "R$ X guardados"). Dinheiro com count-up.
3. `.fin-top`: Saldo + contas, Reserva de emergência (anel), Este mês — conteúdo igual ao anterior, cartões `.fin-card`.
4. `.fin-mid`: Fluxo de caixa em largura total — barras duplas hachuradas (`--series-in` / `--series-out`), eixo Y com
   4 marcas em `moneyRound`, rótulo do mês com 3 letras. Lente: coluna em foco com hachurado leve de `--fill`, barras
   ficam sólidas e a pílula de tinta mostra mês, entradas e saídas. Sem mouse/foco, a lente fica no mês atual.
5. `.fin-cats`: **Gastos por categoria** (donut `SpendDonut` do Início, top 5 + "Outras") ao lado do Orçamento do mês.
6. Metas: medidor `.fin-meter` (trilho hachurado, preenchimento `--c-finance-ring`, laranja `--c-vault-ring` quando
   atrasada/vencida) com "Faltam N meses · R$ X/mês", "Sem prazo definido" ou "Meta alcançada"; o percentual só chega a
   100% quando a meta está concluída.
7. Lançamentos (`.list` já é vidro) + Simulador com campos de 44px, raio 14, unidade (R$ / %) dentro do campo, botão `ink`.

### Estados
| Onde | Carregando | Vazio | Erro |
|---|---|---|---|
| Tela | 4 tiles-esqueleto (`.kpi-skeleton`) + 3 blocos | — | Cartão "Não deu para carregar suas finanças agora." + **Tentar de novo** |
| Fluxo de caixa | Esqueleto 236px | "Sem lançamentos nos últimos meses." (eixo e grade visíveis) | "Não deu para carregar agora." + **Tentar de novo** |
| Gastos por categoria | (usa o resumo) | "Nenhum gasto neste mês" | (herda o erro da tela) |
| Reserva | — | "— meses" quando não há gasto médio | — |

### Acessibilidade
- Fluxo de caixa: uma parada no Tab; setas, Home e End trocam de mês com `aria-live`; colunas `aria-hidden`;
  tabela `sr-only` (mês, entradas, saídas, saldo) dentro de `div.sr-only`. Mesmo padrão do §6 (não há `role="img"` por
  barra: seriam 12 paradas redundantes com a tabela).
- Medidor da meta: `role="meter"` com `aria-valuetext` ("40% da meta. Faltam 6 meses · R$ 500/mês").
- Campos do simulador com rótulo visível e unidade no nome acessível; unidade visual `aria-hidden`.
- Saldo colorido só no tile de vidro neutro (pastel + verde/vermelho não passaria AA).
- Movimento reduzido: sem entrada dos cartões, barras e medidor parados, lente e pílula sem deslizar.

### Decisões (e por quê)
1. **Tokens existentes, não novos.** Não há `--c-sky`/`--c-coral`/`--c-lemon`: os tons vêm de `--tile-1/3/4` (já
   variam por paleta) e as barras de `--series-in/out` (contraste ≥ 3:1 como marca gráfica nos dois temas).
2. **Saldo em vidro neutro.** É o único número com sinal; manter a cor semântica pedia um fundo neutro.
3. **Donut ao lado do Orçamento**, e o fluxo de caixa em largura total: as duas leituras de categoria ficam juntas.
4. **Botões do cabeçalho na mesma altura** (`btn glass` sem `sm`) para alinhar com o `btn ink`.

### Ficou para depois
- Redundância entre a faixa KPI e os cartões do topo (saldo, entradas/saídas): propor na etapa 7 que o topo vire
  "Contas" + "Reserva" e que "Este mês" saia.
- `src/components/CashflowChart.tsx` ficou sem uso (pode ser removido pelo dev).

## 14. Etapa 5 — Cofre (designer, entregue 2026-12-05, aguardando QA)

### Dados (só rotas existentes; nenhuma rota nova)
- `GET /vault/status`, `GET /vault/entries[?status=]`, `GET /vault/entries/:id`, `POST /vault/entries/:id/reveal`
  (agora também pelo botão Copiar da lista), rotas de setup, destrancar, salvar, excluir, gerar e força que já existiam.
  Nenhuma lógica de segurança mudou: o token, a sessão de 10 min, o 423 e a guarda de saída continuam iguais.
- Vencimento em `src/lib/vault-calc.ts` (24 testes em `vault-calc.test.ts`): `expiryStatus`, `daysUntilExpiry`,
  `expiryLabel`, `expiryAriaLabel`, `expiresAtFromDays`, `localToday`. Datas civis em UTC (sem efeito de fuso).
- A API não manda data de vencimento: manda `daysUntilExpiry` (no fuso do usuário). A tela calcula
  `expiresAt = hoje + daysUntilExpiry` e passa pelas funções acima, então o selo sempre bate com o número da API.

### Identidade
Laranja-queimado em vez do acento da paleta, em todas as 4 paletas: `--c-vault-solid` nos preenchimentos com texto
branco (botão `.btn.ink.vault-ink`, passo atual; 5.6:1 claro, 5.0:1 escuro), `--c-vault` em ícones e contornos,
`--c-vault-ring` em lavagens (10–15%) e linhas. Sem tile pastel e sem número sensível em destaque: a única contagem
na tela aberta continua sendo a de códigos de recuperação, em texto corrido.

### Layout
| Tela | O quê |
|---|---|
| Setup | Glifo + "Cofre de senhas" + frase. Cartão de vidro `.vault-setup-card` com o indicador `.vault-steps` no topo (3 círculos ligados por linha: atual preenchido, anterior com contorno e ✓, futuro cinza; rótulo curto abaixo) e o formulário do passo. Botões Continuar/Verificar em `btn ink lg vault-ink`. |
| Destrancar | Cartão de vidro `.vault-lock-card`: `LockKeyhole` em círculo de 64px (`--c-vault-ring` 15%, ícone `--c-vault`), "Cofre trancado", contagem de senhas/vencidas, formulário, **Destrancar** em `btn ink lg vault-ink`, troca para código de recuperação. "Esqueci a palavra mestre" fica fora do cartão. Erro sacode o cartão. |
| Aberto | `PageHeader` "Cofre" com subtítulo "Destrancado · tranca sozinho em [9:59]" (tempo numa `.pill`); ações **Trancar** (`btn glass`) e **Nova senha** (`btn ink vault-ink`). Aviso de códigos acabando (inalterado). Busca de 44px, raio 14, ícone `Search` dentro do campo, + segmentado Todas/Vencidas/Vencendo. Lista `.list.vault-list` em vidro. Gerador à direita (≥ 960px), controles na cor do Cofre. |
| Linha da lista | `KeyRound` em círculo `--c-vault-ring` 10% · nome / "site · usuário · categoria" · pontos de força · selo de vencimento · botão Copiar à direita. A linha é um `div`; a área principal é um botão (abre a folha) e Copiar é outro botão (não há botão dentro de botão). |
| Folha da senha | `Sheet.vault-sheet`: campos de 44px/raio 14 (`.input`), Mostrar/Ocultar e Copiar como antes, **Gerar** em `btn glass sm` com `Dices`, **Salvar** em `btn ink vault-ink`, **Cancelar** em `btn glass`, **Excluir** em `btn ghost` vermelho (`.vault-delete`). |
| Celular (≤ 720px) | Cartões com padding menor; busca em linha inteira; pontos de força somem da linha (o selo fica); Copiar e botões da senha com 44px. |

### Selo de vencimento
| Situação | Selo | Nome acessível |
|---|---|---|
| Venceu (`daysUntilExpiry < 0`) | vermelho "Vencida" (dica: "Venceu há N dias") | "Senha vencida" |
| Vence hoje | âmbar "Vence hoje" | igual |
| Vence amanhã | âmbar "Vence amanhã" | igual |
| Vence em 2–14 dias | âmbar "Vence em N dias" | igual |
| Em dia | sem selo | — |

A janela da tela é **14 dias**, a mesma da API (`EXPIRING_WINDOW_DAYS`). O pedido original era 30, mas com 30 a lista
mostraria "Vence em 20 dias" em senhas que o filtro "Vencendo (N)", o aviso e o selo do Início não contam. `vault-calc`
usa 30 como padrão (testado: 30 dias = "soon", 31 = "ok") e recebe a janela por parâmetro; se o dono quiser 30, muda a
constante da API e `SOON_DAYS` em `Vault.tsx` juntos. O selo antigo "N d" (idade) das senhas em dia saiu: a idade
continua na folha ("Senha criada/alterada em … (N dias)").

### Estados
| Estado | Comportamento |
|---|---|
| Carregando | Esqueleto 400px (status) e 300px (lista), como antes. |
| Vazio | Cartão "Cofre vazio" / "Nada encontrado" (inalterado). |
| Erro | Destrancar: mensagem em `role="alert"` + sacudida; bloqueio temporário com horário. Copiar: toast de erro; 423 tranca a tela como os demais caminhos. |
| Sucesso | "Senha copiada", "Senha salva", "Senha forte gerada e salva", "Senha excluída". |

### Acessibilidade
- Indicador: `<ol aria-label="Etapas da configuração">`; cada passo com `aria-label="Passo N de 3: {nome}"` (+ ", concluído"),
  o atual com `aria-current="step"`; círculo e rótulo visual são `aria-hidden`.
- Selo com `aria-label` completo; Copiar com "Copiar senha de {nome}"; busca "Buscar senhas" (`type="search"`).
- Mostrar/ocultar da nova senha: "Mostrar senha"/"Ocultar senha" + `aria-pressed` (antes era só "Mostrar").
- Folha abre com foco em **Nome** (`initialFocus="#vault-entry-title"`).
- Selo âmbar com texto misturado a 80% com `--label` (o âmbar puro ficava em ~4.2:1 sobre o vidro claro).
- Movimento reduzido: cartões sem entrada, sem sacudida, indicador sem transição.

### Decisões (e por quê)
1. **Indicador próprio, não o `Segmented`.** O segmentado é um controle de escolha; etapas não são clicáveis e
   precisam de "feito / atual / por vir".
2. **`--c-vault-solid` no botão e no passo atual**, não `--c-vault`: no escuro `--c-vault` é claro e o texto branco
   não passaria AA.
3. **Copiar na lista sem revelar.** É o uso mais comum (copiar e colar no site); a senha vai direto para a área de
   transferência, nunca aparece na tela nem no log.
4. **Janela de 14 dias** (ver acima): o selo não pode discordar do filtro e dos avisos.
5. **Classe `.vault-ink` em vez de `style={{ '--btn-tint' }}`**: não existe `--btn-tint` no design system; uma classe
   evita estilo inline repetido e funciona nos dois temas.

### Ficou para depois
- Exclusão de senha ainda usa `window.confirm`: trocar pela folha de confirmação das etapas 2 e 3 (dev).
- `RecoveryCodes`, `ResetVaultSheet` e `RegenerateCodesSheet` mantêm os botões antigos (`primary`); alinhar ao
  `vault-ink` no polimento (etapa 7).
- Regras antigas em `screens.css` (`.steps`, `.favicon`, `.search`, `.vault-step`) ficaram sem uso na tela e podem ser
  removidas quando o QA aprovar.

### Capturas
Não feitas nesta entrega: o acesso ao navegador foi negado na sessão do designer. O QA deve capturar em
`docs/design/capturas/etapa5/` (setup passos 1–3, destrancar, lista com selos, folha nova/edição; claro/escuro,
celular/desktop), sem segredo TOTP, QR ou códigos de recuperação visíveis.

## 15. Etapa 6 — Ajustes, Avisos, Login, /guide e /version (designer, entregue 2026-12-07, aguardando QA)

### Dados
Nenhuma rota nova, nenhuma lógica mudou. Login continua com `GET /auth/status`, `POST /auth/login|register` e
`login-entry.ts` intacto; Avisos com as mesmas rotas de listar, ler, ler tudo, verificar e excluir.

### Layout
| Tela | O quê |
|---|---|
| Login | `Backdrop` (o mesmo do shell, `components/Shell.tsx`) passa a ser renderizado pela própria `LoginPage` (saiu do `App.tsx`), cobrindo a tela inteira (`position: fixed; inset: 0`). `main.login` é uma grade centralizada (`place-content: center`, `min-height: 100dvh`): ≥ 720px anéis à esquerda + cartão à direita; < 720px só o cartão, largura total, `padding: var(--s-4)` na tela. Cartão `.login-card.card`: vidro forte (`--glass-strong`), raio `--r-xl`, até 400px. Marca no lugar do título: monograma "P" igual ao `.brand-mark` da barra superior (40px, raio 13, `--ink`/`--on-ink`, `--font-display`) + "PlanLife" em `--label-2` e **DRB** em `--label`. |
| Ajustes | `PageHeader` "Ajustes" (subtítulo muda com o interruptor da IA). Grade 2 colunas, 1 coluna em ≤ 720px (antes 900px). Cada `Section` é um grupo de vidro: cabeçalho (ícone em tile + título em `--label`) separado por fio de 1px `--separator`; o conteúdo vai em `.settings-body`. Linhas `.settings-row` com `padding: var(--s-3) 0` e fio entre elas: Aparência (Tema / Paleta) e Cofre (prazo / códigos de recuperação / tranca sozinho / zona de perigo). Perfil, Conta e IA continuam formulários. Os 3 ícones decorativos abaixo do Tema (monitor/sol/lua) saíram. |
| Avisos | `PageHeader` "Avisos"; subtítulo com pílula âmbar do número + "não lido(s)", ou "Tudo em dia". Ações "Verificar agora" (`btn glass`) e "Marcar tudo como lido" (`btn ink`). Grupos Hoje / Ontem / Esta semana / Anteriores com cabeçalho `.list-group-head` (caption, `--label-3`, `padding: var(--s-2) var(--s-3)`). Lista `.list.notif-list` em vidro; linha: ícone em círculo de 36px na cor do tipo, título + corpo, hora relativa, ponto de não lido, excluir à direita. |
| /guide e /version | `PageHeader` com o título do documento (fallback "Guia de uso" / "Versão do sistema") e o subtítulo de antes. Sumário `.pd-toc` em vidro (`--glass`, fio `--separator`, `--r-lg`, `padding: var(--s-3)`, `backdrop-filter: blur(20px)`). ≥ 1024px: coluna de 240px **à direita** do conteúdo, `position: sticky; top: var(--s-4)`, rola por dentro se for maior que a tela. < 1024px: antes do conteúdo, recolhido num `<details>` "Nesta página" que mostra a seção atual; escolher uma seção fecha. Links em `--label-2`; o ativo em `--label`, peso 600, com fundo `--fill` e fio de 2px à esquerda. |

### Estados
| Onde | Carregando | Vazio | Erro | Sucesso |
|---|---|---|---|---|
| Login | Botão com spinner (inalterado) | — | `form-error` com `role="alert"` (inalterado) | Entra no app |
| Ajustes | (inalterado por seção) | Cofre não configurado: frase "Configure o cofre na aba Cofre…" | Toasts de erro (inalterado) | Toasts "Perfil salvo", "Prazo de troca atualizado"… |
| Avisos | Esqueleto 300px; subtítulo "Carregando avisos…" | "Nenhum aviso" + explicação (inalterado) | **Novo:** "Não deu para carregar os avisos agora." + "Tentar de novo" (antes um erro aparecia como "Nenhum aviso" e "Tudo em dia") | "Tudo marcado como lido", "N aviso(s) novo(s)", "Nada novo por enquanto" |
| /guide, /version | `DocsPageLoading` (inalterado) | — | (inalterado) | — |

### Microcopy nova
"Carregando avisos…", "Não deu para carregar os avisos agora.", "Tentar de novo", "Excluir aviso: {título}",
"Nesta página" (resumo do sumário recolhido).

### Acessibilidade
- Login: a marca é o `<h1>` da tela (nome acessível "PlanLifeDRB"; o "P" é `aria-hidden`), para a página continuar
  com um título.
- Avisos: cabeçalhos de grupo são `<h2>` (a página tem `<h1>`; pular para `h3` quebraria a hierarquia) e nomeiam a
  `section` (`aria-labelledby`). Ponto de não lido com `role="img"` + `aria-label="Não lido"` (sem o papel, o rótulo
  num `<i>` é ignorado por leitores de tela). Excluir com o título do aviso no nome. Excluir com 44×44 no celular.
  Pílula âmbar com o texto misturado a 80% com `--label` (mesmo ajuste do selo do Cofre).
- Sumário: `<details>/<summary>` nativo (teclado e leitor de tela sem JS extra), resumo com 44px, links com 44px no
  celular e foco visível. O link ativo continua com `aria-current="location"`.
- Movimento reduzido: o fundo do login fica parado (regra do `.backdrop` já existente), o cartão do login entra sem
  animação, a seta do sumário gira sem transição.

### Decisões (e por quê)
1. **Backdrop dentro da `LoginPage`**, não no `App.tsx`: a tela fica autocontida e não há dois fundos.
2. **Marca como `<h1>`** e não `<div>` (o pedido sugeria `div`): sem isso a tela de login ficaria sem título.
3. **Anéis ao lado do cartão em ≥ 720px**, flutuando sobre o fundo (sem painel próprio): sobrepor os anéis ao cartão
   entre 720 e 1000px tampava o formulário.
4. **Sumário à direita no desktop**, recolhido no celular: o conteúdo é o que importa; no celular os chips antigos
   ocupavam meia tela antes do texto.
5. **Ativo do sumário em `--label` + fio**, não no acento: a paleta Mono tem acento preto, e o fio dá uma pista além
   do peso da fonte.
6. **Pílula só quando há não lidos.** Com tudo lido, o subtítulo "Tudo em dia" basta; duas pistas iguais seriam ruído.
7. **Tokens existentes.** O pedido citava `--sep`, `--fs-xs` e `--blur`, que não existem no DESIGN.md: usei
   `--separator`, `--t-caption` e `blur(20px)` (o mesmo valor já usado em `app.css`).
8. **Tiles de paleta mantidos** (raio `--r-md`, ~72px de altura): com 40px não cabem amostra, nome e dica. Ficam como
   na etapa 1.

### Ficou para depois
- Campo de tema e paleta na conta (PL-039).
- `.list-header` (maiúsculas) continua em uso em outras telas; unificar com `.list-group-head` no polimento (etapa 7).
- Regra `.theme-preview` removida do CSS junto com os ícones.

### Capturas
Não feitas: o acesso ao navegador foi negado nesta sessão. O QA deve capturar em `docs/design/capturas/etapa6/`
(login claro/escuro celular/desktop, Ajustes, Avisos com e sem não lidos, /guide e /version no desktop com o sumário
fixo e no celular recolhido/aberto), sem dados pessoais visíveis.

## 16. Etapa 7 — Polimento (designer, entregue 2026-12-07, aguardando QA)

Divisão do bundle (`App.tsx`, `vite.config.ts`) feita em paralelo por outro agente; esta seção cobre só o visual.

### Auditoria de contraste nas 8 combinações
Calculada (WCAG 2.x) com as cores compostas de cada paleta × tema, no pior caso: vidro (`--glass`) sobre `--bg` e
sobre cada uma das 3 manchas do fundo. Resultado completo e tabela antes/depois em `apps/web/DESIGN.md` › Contraste.
- **Passavam:** `--label-2` sobre `--bg` (≥ 7.7:1) e sobre vidro (≥ 5.9:1), `--label-3` sobre vidro (≥ 4.7:1),
  pílula neutra, badge branco sobre vermelho (≥ 5.2:1), contador das abas ativa/inativa (≥ 9.2 / 6.6:1), aba ativa,
  botão primário `--on-tint` sobre `--tint-fill` (pior: ocean escuro 4.88:1) e foco (pior: pastel claro 4.90:1).
- **Falhavam (texto de 12px sobre wash da mesma cor):** `.pill.green/.red/.amber` em todas as paletas (pior 3.49:1,
  vermelho no pastel escuro); acento sobre `--tint-soft` no pastel claro/escuro e ocean escuro (pior 3.97:1); selo
  "Vencida" do Cofre no escuro (pior 3.58:1); contador âmbar de Avisos no pastel escuro (4.43:1).
- **Correção:** a regra que já existia para texto pequeno sobre wash (tom misturado com `--label`) passou a valer em
  todo lugar, com 70%. Novo token `--tint-text` (acento 70% + `--label`) para texto no acento sobre `--tint-soft`:
  `.pill.indigo`, `.btn.tinted`, item ativo do menu "Mais" e do menu das abas, botão ligado do painel da IA, chip do
  /guide, aviso de desatualizado, avatar de iniciais. Hover de `.btn.tinted` de 24% para 18%. Pior caso depois: 4.52:1.

### `prefers-contrast: more`
Bloco em `tokens.css`, depois das paletas: vidro opaco (`--glass` e `--glass-strong` = `--surface`), contorno
`--label-3` em todo painel, sem `--shadow-glass`, `--separator`/`--separator-strong` = `--label` 30%/45%,
`--label-2`/`--label-3` = `--label` 85%/65%, `--tint-text` com 55% de acento.

### Limpeza
- CSS órfão removido de `screens.css`: `.steps` (e filhos), `.vault-step`, `.search` (e filhos), `.favicon`. Nenhum
  `.ts`/`.tsx` usava (o setup do Cofre usa `.vault-steps`/`.vault-step-item`, que ficam).
- `.list-header` unificado: o único uso (Histórico da meta em `Finance.tsx`) passou a `.list-group-head`; a regra
  saiu de `app.css`. O cabeçalho perde as maiúsculas, como nos Avisos.
- **BUG-QA-O1:** `SOON_WINDOW_DAYS` = 14 (era 30); `Vault.tsx` importa a constante em vez de repetir o 14. Os testes
  de `vault-calc` passaram a testar a fronteira de 14/15 dias e a janela de 30 só quando passada explicitamente.

### Decisões (e por quê)
1. **70% e não 80%**: com 80% o pastel escuro ainda ficava em 4.1–4.4:1 sobre a mancha índigo.
2. **Vidro = `--surface` no contraste alto**, não `--bg`: com `--bg` o cartão sumia no fundo, só o contorno o separava.
3. **Contorno com `inset`**: `--glass-edge` já é `inset` nos temas; manter evita deslocar o layout.

### Ficou para depois
- Redundância KPI × cartões do topo em Finanças (§13) e botões `primary` das folhas de recuperação do Cofre (§14).
- Capturas das 8 combinações e do modo contraste alto (DevTools › Rendering › `prefers-contrast: more`) em
  `docs/design/capturas/etapa7/`: o QA deve fazer.
