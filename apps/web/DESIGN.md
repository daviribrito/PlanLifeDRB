---
name: PlanLifeDRB
description: Painel pessoal em "vidro calmo" — painéis translúcidos sobre um fundo que respira, tinta escura para navegar e agir, tons pastel para os números do dia.
colors:
  bg: "#eceef1"
  surface: "#ffffff"
  glass: "rgba(255, 255, 255, 0.58)"
  glass-strong: "rgba(255, 255, 255, 0.74)"
  label: "#121216"
  label-2: "rgba(40, 42, 52, 0.84)"
  label-3: "rgba(40, 42, 52, 0.72)"
  label-4: "rgba(40, 42, 52, 0.28)"
  fill: "rgba(20, 22, 30, 0.06)"
  separator: "rgba(40, 42, 52, 0.12)"
  ink: "#141418"
  on-ink: "#ffffff"
  tint-mono: "#17171b"
  tint-pastel: "#5856d6"
  tint-ocean: "#1d5fbf"
  tint-sage: "#3c6a4c"
  tile-1: "#cfe6fb"
  tile-2: "#cdeedd"
  tile-3: "#e6f2b4"
  tile-4: "#fbd4c9"
  on-tile: "#111114"
  up: "#0f6a31"
  down: "#a3121f"
  routine: "#5856d6"
  habits: "#1d7d36"
  recurring: "#0071a4"
  finance: "#0a7671"
  vault: "#ad4a00"
  alert-red: "#c50012"
  bg-dark: "#0b0b0d"
  surface-dark: "#17171a"
  glass-dark: "rgba(255, 255, 255, 0.055)"
  label-dark: "#f5f5f7"
  tab-pill-dark: "#f2f2f4"
typography:
  display:
    fontFamily: "'Urbanist', 'Avenir Next', Avenir, 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 1.25rem + 1.3vw, 2.375rem)"
    fontWeight: 600
    letterSpacing: "-0.025em"
  kpi:
    fontFamily: "{typography.display.fontFamily}"
    fontSize: "2rem"
    fontWeight: 650
  body:
    fontFamily: "'Urbanist', 'Avenir Next', Avenir, 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
  mono:
    fontFamily: "ui-monospace, 'SF Mono', 'Cascadia Mono', Consolas, monospace"
rounded:
  xs: "6px"
  sm: "10px"
  md: "14px"
  lg: "22px"
  xl: "26px"
  pill: "999px"
spacing:
  base: "4px"
  scale: "4 8 12 16 20 24 32 40 48"
components:
  control-height: "40px"
  dock-width: "64px"
  tabbar-height: "64px"
  page-max: "1320px"
  switch: "48x28px"
---

# Design System: PlanLifeDRB

> Reformulação "Vidro calmo" (dez/2026, etapa 1: shell + Início). Especificação, mapeamento de dados e plano das
> próximas etapas: `docs/design/reformulacao-visual.md`. Referência visual: template "Corbel" (21st.dev) — recriado
> em CSS próprio com tokens, sem código copiado.

## Visão geral

**Estrela-guia: "Vidro calmo".** O app é um lugar tranquilo para olhar o dia. O fundo é uma cor base com três
manchas radiais desfocadas que derivam devagar (22–32 s). O conteúdo fica em painéis de vidro translúcido. Duas
coisas são escuras e densas, a **tinta**: a navegação (dock, barra inferior, pílula da aba ativa) e as ações
principais. Os números do dia aparecem em **tiles pastel** com texto escuro. Um único **cartão de destaque**
escuro concentra o "como está o dia".

Continua valendo do sistema anterior: matizes de módulo com significado fixo, números tabulares, rótulos em
português simples, alvos ≥ 44px no toque e tudo funcionando sem movimento.

Mudou de propósito em relação ao "Native Citizen":
- Tipografia própria (Urbanist/Avenir) no lugar da fonte do sistema, base 14px peso 500.
- Navegação lateral (dock vertical) em telas largas, barra flutuante no celular.
- Tiles KPI no topo do Início (antes vetados), sempre com dado real e explicação "Como é calculado".
- Vidro nos cartões (antes só no dock e folhas).

## Cores

Todos os valores ficam em `src/styles/tokens.css`. Os componentes nunca usam hex cru (exceções: amostras do
seletor de paleta, fundo branco do QR e o botão do switch).

### Três camadas
1. **Escala** (tipo, raio, espaço, movimento): igual em tudo.
2. **Tema** (`data-theme="light|dark"`): neutros, vidro, tinta, status e matizes de módulo.
3. **Paleta** (`data-palette="mono|pastel|ocean|sage"`): só acento (`--tint*`), manchas do fundo (`--blob-*`),
   tiles (`--tile-1..4`), cartão de destaque (`--feature-a/b`), medidor (`--gauge-a/b`), orb da IA (`--orb-*`) e,
   no escuro, a pílula das abas (`--tab-pill`).

Tema e paleta ficam no `localStorage` (`plan.theme`, `plan.palette`) e são aplicados por um script no
`index.html` antes da primeira pintura. Paleta padrão: **mono**.

| Paleta | Acento claro / escuro | Clima |
|---|---|---|
| Mono | #17171b / #f2f2f4 (texto escuro sobre ele) | preto e branco, padrão |
| Pastel | #5856d6 / #a5a3ff (preenchimento #5e5ce6) | o índigo original do PlanLife |
| Ocean | #1d5fbf / #7cb6ff (preenchimento #2f6fd0) | azul profundo |
| Sage | #3c6a4c / #9fd0ad (preenchimento #3d6b4c) | verde sálvia |

### Regras
**Significado não muda com a paleta.** Status (`--success`, `--warning`, `--danger`, `--info`), selos de variação
(`--up`, `--down`), vermelho de alerta e matizes de módulo são iguais nas quatro paletas. O Cofre é sempre
laranja-queimado (`--c-vault` #ad4a00) e o plano de estudos usa o ícone `CalendarRange` em azul recorrente.

**Rotina tem cor própria.** `--c-routine` (#5856d6, escuro #8e8cff) separa a cor do módulo Rotina do acento, que
agora varia por paleta. Anéis "Meta da semana", check padrão e ícones da rotina usam `--c-routine`.

**Tinta para navegar e agir.** `--ink` (#141418) é a cápsula do dock, da barra inferior, do toast e do botão
`.btn.ink`. No escuro a pílula das abas inverte (`--tab-pill` claro, texto escuro).

**"Hoje" e "agora" em tinta, vermelho só para alerta (etapa 2).** O número do dia de hoje (grade, faixa da semana,
mês) e a linha do agora usam o par `--tab-pill` / `--on-tab-pill`, que acompanha tema e paleta. O vermelho
(`--danger`) fica só para atraso, erro e exclusão.

**Tiles pastel com texto escuro sempre.** `--on-tile` (#111114) sobre `--tile-*` dá ≥ 12:1 nos dois temas; o
selo de variação usa `--up`/`--down` sobre um fundo branco translúcido (≥ 5:1).

**Categorias de gráfico fixas.** `--cat-1..6` (donut de gastos) não mudam com a paleta e vêm sempre com legenda,
valor e %.

### Contraste (WCAG 2.x, calculado sobre as cores compostas; vidro composto sobre `--bg`)
| Par | Razão |
|---|---|
| `--label` sobre vidro claro | 17.6:1 |
| `--label-2` / `--label-3` sobre vidro claro | 8.2:1 / 5.6:1 |
| `--label-3` sobre vidro escuro | 6.4:1 |
| `--on-ink` sobre `--ink` | 18.4:1 |
| `--on-tile` sobre o pior tile (12 tons, 2 temas) | 10.0:1 |
| `--up` / `--down` sobre selo branco 70% no pior tile | 5.7:1 / 6.7:1 |
| Branco sobre acento claro: pastel / ocean / sage | 5.65 / 6.10 / 6.25:1 |
| Branco sobre preenchimento escuro: pastel / ocean / sage | 5.06 / 4.88 / 6.17:1 |
| Texto escuro sobre o botão claro do mono escuro | 16.7:1 |
| Anel de foco (acento) sobre `--bg`, pior caso (pastel claro) | 4.90:1 (demais ≥ 5.3:1) |
| Pílula de contagem regressiva (12px): acento 75% + `--label` sobre acento 10% opaco; claro mono / pastel / ocean / sage | 14.7 / 6.86 / 7.25 / 7.38:1 (escuro ≥ 8.1:1) |
| "A seguir" (tom do item 45% + `--label`) sobre o wash de 12% do item, pior dos 13 tons (amarelo #ffcc00) | claro 5.0:1 / escuro 8.0:1 |
| Mapa de dias (`.hd`), aro 1,5px dos tons 1–2 (`--heat-edge` = cor 55% + `--label`) sobre o cartão, pior das 12 cores | claro ~4.0:1 (amarelo) / escuro ~7:1 (índigo) |
| Mapa de dias, aro 1,5px de "não feito" (`--label-3`) sobre o cartão | claro 5.6:1 / escuro 6.4:1 |

**Auditoria da etapa 7 (8 combinações, pior caso = vidro sobre a mancha mais escura/clara do fundo).** Passavam:
`--label-2`/`--label-3` (≥ 5.9 / ≥ 4.7:1), `.pill` neutra (≥ 4.8:1), badge branco sobre `--c-red-solid` (≥ 5.2:1),
contador nas abas (≥ 6.6:1), botão primário (≥ 4.88:1) e foco (≥ 4.9:1). Falhavam e foram corrigidos com a regra do
texto pequeno sobre wash (tom 70% + `--label`):

| Par (12px sobre wash) | Antes, pior caso | Depois, pior caso |
|---|---|---|
| `.pill.green` / `.red` / `.amber` | 3.90 / 3.49 / 3.95:1 (pastel escuro) | 4.58 / 4.55 / ≥ 4.6:1 |
| Acento sobre `--tint-soft` (`.pill.indigo`, `.btn.tinted`, item ativo de menu) | 3.97:1 (pastel escuro) | 5.02:1 (`--tint-text`) |
| Selo "Vencida" do Cofre | 3.58:1 (pastel escuro) | 4.66:1 |
| Contador âmbar das notificações (era 80%) | 4.43:1 (pastel escuro) | ≥ 4.6:1 |

Novo token **`--tint-text`** = `color-mix(in srgb, var(--tint) 70%, var(--label))`: todo texto no tom do acento sobre
`--tint-soft` usa ele. O hover de `.btn.tinted` caiu de 24% para 18% de acento (ficava em 4.07:1).

**Contraste alto (`prefers-contrast: more`):** vidro opaco (`--glass` = `--surface`), contorno `--label-3` em todo
painel, sem sombra de vidro, separadores 30%/45% de `--label`, `--label-2`/`--label-3` = `--label` 85%/65% e
`--tint-text` com 55% de acento. Medido: `--label-3` ≥ 5.8:1, pílulas ≥ 6.8:1.

Antes da correção do BUG-QA-L2, a pílula usava o acento puro sobre `--tint-soft` translúcido (3.85:1 no pastel claro) e
"A seguir" usava o tom do item puro (4.49:1 com o índigo; menos com laranja ou amarelo).

**Regra do texto pequeno sobre wash:** texto colorido de 11–13px sobre um wash da mesma cor mistura o tom com `--label`
(45–75%). A cor pura do item fica para pontos, barras e anéis.

**Mapa de dias dos hábitos (BUG-QA-N4):** o preenchimento dos tons 1–2 e de "não feito" continua suave; quem garante
os 3:1 é o aro interno de 1,5px (tons 1–2: `--heat-edge`; não feito: `--label-3`, como o ponto "não feito" da
semana). Tons 3–4 já passavam (o 4 tem aro de 2px com a mesma mistura).

Aceito e conhecido: barras hachuradas, a comparação semanal (`.hb-wk`), a grade de horários (`.hb-hr`) e o mapa do
Início ficam abaixo de 3:1 em alguns níveis; o valor exato está sempre no tooltip, na tabela `sr-only` e no
`aria-live`.

## Tipografia

- **Família:** Urbanist → Avenir Next → Avenir → Segoe UI Variable → system-ui. Nenhuma fonte é baixada; quem não
  tem Urbanist/Avenir cai no Segoe/sistema com o mesmo peso.
- **Base:** 14px, peso 500, `strong` 650. Mono só para senhas, códigos e segredos.
- **Título de página:** 28–38px (clamp), peso 600, -0.025em, palavras sobem de uma máscara (`RiseTitle`).
- **Número KPI:** 32px peso 650 tabular (24px em tiles estreitos).
- **Escala:** 28 / 22 / 18 / 15 (título de cartão, semibold) / 14 / 13 / 12 / 11.
- **Regra tabular:** todo número que muda usa algarismos tabulares (`.num`).

## Layout

- Coluna central até 1320px. Em ≥ 1024px a página ganha `padding-left` = largura do dock + 32px.
- **Barra superior:** grade `1fr auto 1fr` com marca, abas e avatar.
- **Início:** cabeçalho → faixa de alerta (se houver) → faixa KPI fixa (4 colunas; 2 em ≤ 1180px) → grade de
  widgets móveis (4 colunas; 1 no celular).
- Breakpoints: 1440 (todas as abas visíveis), 1024 (dock vertical ↔ barra inferior), 720 (celular), 480/230
  (ajustes finos de tiles e números).
- No celular a página reserva a altura da barra inferior + 48px no rodapé.

## Superfícies e profundidade

- **Vidro** (`--glass`, `--glass-strong`): cartões, listas, barra de abas, avatar, folha. Sempre com
  `backdrop-filter: blur(...) saturate(...)`, `--glass-edge` (aro interno de 1px) e `--shadow-glass` (sombra longa
  e difusa). No escuro o vidro é branco 5,5–8,5%.
- **Opaco** (`--surface`): conteúdo de folhas, washes, campos internos.
- **Poço** (`--well`): trilho do segmentado, fundo de inputs e trilhas de progresso.
- **Tinta:** dock, barra inferior, toast, tooltip de gráfico, botão `.btn.ink`.
- **Destaque:** gradiente `--feature-a → --feature-b`, só no cartão "Índice do dia".

## Formas

Inputs e painéis internos 14px; cartões de vidro 22px; folhas e painel da IA 26px; botões, pílulas, abas, toast e
dock são cápsulas completas. Monograma da marca: quadrado 40px com raio 12px.

## Componentes

### Navegação
- **Dock vertical (≥ 1024px):** cápsula de tinta fixa à esquerda, 64px de largura, botões de 44px com ícone, dica
  ao passar o mouse/focar (`.dock-tip`) e ponto à esquerda na página ativa. Grupos: Início, Rotina, Hábitos,
  Finanças, Cofre | Avisos (ponto de não lidos), Ajustes | alternar tema.
- **Barra inferior (< 1024px):** cápsula de tinta flutuante com Início, Rotina, Hábitos, Finanças e **Mais**. O
  "Mais" abre uma folha com Cofre, Avisos (contador), Ajustes, Guia de uso, Versão do sistema e alternar tema; o
  foco vai para o primeiro link.
- **Abas em pílula (barra superior, ≥ 1024px):** trilho de vidro; a aba ativa recebe uma pílula escura cujas bordas
  esquerda (`--pl`) e direita (`--pr`) animam separadamente — a borda da frente corre (300ms), a de trás alcança
  (560ms, +40ms), dando o efeito de esticar. O texto claro é uma cópia das abas recortada por `clip-path` com as
  mesmas variáveis. Badges: hábitos que faltam hoje e senhas vencidas/vencendo. Abaixo de 1440px aparecem 3 abas +
  **Mais** (menu disclosure); se a página ativa está no menu, o botão assume o nome dela e recebe a pílula.
- **Avatar:** iniciais em vidro, leva a Ajustes.
- **Pular para o conteúdo (`.skip-link`, etapa 2):** primeiro item do Tab, cápsula de tinta escondida acima da tela
  que desce ao receber foco e leva o foco ao `<main>`. Ordem no DOM: pular → marca → abas → avatar → dock → conteúdo
  (o dock vem antes do conteúdo no Tab; visualmente continua fixo).

### Cabeçalho de página (`PageHeader`)
Título com palavras subindo de uma máscara, subtítulo, **pílula de status ao vivo** (`LivePill`, ponto verde
pulsando quando há algo acontecendo) e ações à direita (à esquerda no celular).

### Tile KPI (`KpiTile`)
Cartão pastel (`data-tone` 1–4), rótulo, botão "Como é calculado" (tooltip, Esc fecha), número com count-up
(expo-out), selo de variação (seta + texto; verde favorável, vermelho desfavorável, neutro "≈"; **some quando não há
base de comparação**, regras em `docs/design/reformulacao-visual.md` §3 e cálculo em `src/lib/home-calc.ts`), legenda,
mini-gráfico (barras, sparkline, anel ou equalizador; some em tiles ≤ 230px) e link tracejado. Hover sobe 3px.

### Cartão de destaque com medidor (`DayGauge`)
Gradiente da paleta, 31 marcas que acendem até o valor, arco e botão girando (1300ms), valor "17/100".
`role="meter"` com `aria-valuenow`.

### Gráficos do Início
- **Barras mensais hachuradas (`MonthBars`):** 12 meses, linha zero, linha de média com rótulo à esquerda, barras
  com hachura (`repeating-linear-gradient`), negativas em vermelho, mês atual sólido. Uma **lente** desliza até a
  barra em foco (520ms) com tooltip. Teclado: setas, Home/End. `aria-live` anuncia mês e valor; tabela `sr-only`.
- **Mapa de calor (`RhythmHeatmap`):** 4 períodos × 7 dias, 5 níveis (`--heat-0` + 4 misturas do acento).
  Foco itinerante por setas, tooltip, legenda "Menos → Mais", tabela `sr-only`.
- **Donut (`SpendDonut`):** top 5 categorias + "Outras", lacunas de 1,4°, centro com a fatia selecionada; a legenda
  são botões `aria-pressed` que destacam a fatia e esmaecem as demais.

### Controles
- **Botões:** cápsula 40px (32 `sm`, 48 `lg`). Primário = acento; `.glass` = vidro; `.ink` = tinta; `.ghost` =
  texto. Ícone 40/32px. Pressionar escala 0.97.
- **Segmentado:** trilho `--well`; um "polegar" (`.seg-thumb`) desliza até o botão pressionado.
- **Inputs:** 40px, raio 14, fundo `--well`; foco com anel do acento.
- **Switch:** 48×28, verde ligado, botão branco com mola.
- **Check:** círculo 24px (34 nos cartões de hábito), cor do item ou `--c-routine`.

### Rotina (etapa 2)
- **Cabeçalho:** subtítulo = período visível; pílula ao vivo "Agora: X · até HH:MM", "HH:MM X · em N", "Nada mais
  hoje" ou "Dia livre hoje" (cálculo em `src/lib/routine-calc.ts`). Ações: "Plano de estudos" (`.btn.glass` com
  `CalendarRange`) e "Novo evento" (primário).
- **Barra de ferramentas (`.rt-toolbar`):** segmentado Dia/Semana/Mês, navegação em `icon-btn glass` com rótulo
  ("Semana anterior", "Hoje", "Próxima semana") e **pílula de resumo** em vidro (itens, horas planejadas,
  concluídos/concluíveis com barra em `--c-routine`). Eventos e hábitos não entram no "concluíveis".
- **Faixa da semana (`.rt-strip`, só na vista Dia):** 7 botões `aria-pressed`; o dia escolhido recebe a pílula de
  tinta, hoje fica sublinhado e um ponto marca dia com itens.
- **Grade (`TimeGrid`):** vidro, hora a 52px, coluna de hoje com `--c-routine` a 5%, blocos com raio 10. **Foco
  itinerante**: só um bloco entra no Tab; setas andam entre blocos (←/→ pulam para o dia com itens mais próximo, no
  horário mais próximo), Home/End vão ao primeiro/último do dia, Enter abre. Cada bloco tem `aria-label` completo
  (título, data, horário, tipo, repete, importante, concluído). Troca de período é anunciada num `aria-live`.
- **Vazio:** pílula de vidro no meio da grade, "Semana livre." / "Dia livre." + como criar.
- **Carregando:** esqueleto da grade. **Erro:** cartão `.rt-error` "Não deu para carregar a agenda agora." com
  "Tentar de novo".
- **Folha de evento:** abaixo de "Repetir", uma frase em `aria-live` resume a regra ("Toda seg, qua e sex ·
  09:00–10:00, até 31/01/2027"). Salvar fica bloqueado até a definição do evento carregar.
- **Planos de estudo:** tiles `CalendarRange`; vazio com "Criar um plano". Excluir abre uma **folha de confirmação**
  ("Excluir plano e sessões", foco inicial em Cancelar, não fecha enquanto exclui) — nada de `window.confirm`.

- **Relógio da pílula ao vivo:** vira no minuto cheio do relógio (`msToNextMinute`) e recalcula ao voltar para a
  aba. Item sem fim mostra o fim desenhado (+30 min), nunca "até" vazio (BUG-QA-M1).

### Hábitos (etapa 3)
- **Cabeçalho:** subtítulo "sex, 4 dez · X de Y feitos hoje"; pílula ao vivo "Faltam N hoje" / "Falta 1 hoje" /
  "Tudo feito hoje" / "Nada programado hoje" (cálculos em `src/lib/habits-calc.ts`).
- **Faixa KPI:** Hoje (anel), Meta da semana (ritmo + mini barras de 8 semanas), Maior sequência (com unidade
  `kpi-unit`), Horário mais comum (equalizador por período: madrugada, manhã, tarde, noite; empate fica com o mais cedo).
- **Cartão de hábito (`.hb-card`):** nome é botão que abre o detalhe; `NotebookPen` abre "Registrar"; o check grande
  mantém a explosão. Pílulas de sequência/frequência, bloco "Esta semana" (7 pontos seg→dom + barra) e o mapa.
- **Mapa de dias (`Heatmap`, `.hd`):** colunas = semanas, linhas seg→dom, rótulos seg/qua/sex/dom e meses. **5 tons**
  na cor do hábito: com meta de minutos, < 50% = 1, < 100% = 2, < 150% = 3, ≥ 150% = 4 (aro); sem meta ou sem minutos
  = 3; tons 1–2 com aro `--heat-edge`. Não feito = `--heat-0` com aro `--label-3`; folga = `--heat-0` a 45%; antes do
  início = só contorno. **Hoje não feito é "em aberto"**, nunca
  "não feito". Hábito "x vezes" sem marcação no dia diz "sem marcação" (não há falha diária).
- **Hábito novo (< 14 dias):** em vez do mapa quase vazio, "Primeiras duas semanas" (`FreshDays`, 2×7) com frase de
  incentivo; dias futuros com contorno.
- **Semana a semana (`WeekMatrix`, `.hb-wk`):** linhas Total + um por hábito, colunas = semanas (12, 26 ou 53, pelo
  segmentado). Tom por % da meta: 0, < 40, < 70, < 100, 100. Semana atual hachurada com aro; antes do início só
  contorno a 55%. Com > 12 colunas rola na horizontal e o nome fica grudado à esquerda.
- **Horários dos check-ins (`HoursMap`, `.hb-hr`):** 7×24, linhas seg→dom (a API usa 0 = domingo), eixo 00h/06h/
  12h/18h, 5 tons em `--c-habits-ring`. Filtro por hábito e período (30 dias, 90 dias, 12 meses). Frase de cobertura
  "N de M check-ins com horário" explica os retroativos que ficam de fora.
- **Gráficos navegáveis:** um ponto de Tab por gráfico; setas/Home/End andam numa célula, linha de leitura embaixo
  (`.hb-readout`) muda no hover e no teclado, `aria-live` só anuncia movimentos do teclado, tabela `sr-only` com tudo.
- **Folhas:** detalhe do hábito (números, mapa do ano, barras de 12 semanas, horários de 90 dias, notas recentes;
  rodapé Editar/Registrar), Registrar (chips dos últimos 7 dias, minutos 0–1440, nota até 500 com contador,
  "Desmarcar o dia"), editar (Arquivar, Excluir), confirmação de exclusão (foco em Cancelar). Uma folha por vez,
  nunca aninhada; nada de `window.confirm`.
- **Arquivados:** "Ver arquivados" no fim da página carrega sob demanda, com Restaurar e Excluir.

### Caderno Preto
- **Papel preto (`.nb-paper`):** o único lugar escuro grande da tela, e escuro nos dois temas e nas 4 paletas (é um
  caderno preto). Tokens próprios `--nb-*` em `tokens.css`: papel `#121214` (escuro `#151518`), texto `#ecebe6`
  (15.7:1), secundário 62% (6.6:1), dica 50% (4.6:1), grade de pontos de 4,5% a cada 22px. Não é um "cartão de
  destaque": não usa o gradiente da paleta.
- **Tipos com tom fixo:** Conversar `--nb-k-conversar` (azul claro), Anotação `--nb-k-anotar` (o próprio texto), Ideia
  `--nb-k-ideia` (âmbar, também o cursor e a seleção). Todos ≥ 9.8:1 sobre o papel; chip ativo = texto no tom sobre o tom a 18% (≥ 6.7:1).
- **Lista:** vidro, busca em cápsula, segmentado Todas/Conversar/Anotações/Ideias, item ativo em tinta, fixadas primeiro.
- **Escrita:** coluna de 68ch, título 26–38px peso 600, texto 17px com altura de linha 1.75 que cresce com o conteúdo.
  Salvamento automático com estado em `role="status"` (Salvando… / Salvo / Não salvou).
- **Modo foco:** portal no body, tela cheia acima do dock e do orb (z 120), texto 19px; a barra fica a 50% e acende no
  hover/foco. Esc sai e o cursor volta para onde estava. Sem animação com `prefers-reduced-motion`.
- **Celular (≤ 900px):** uma coluna; com página aberta, só o papel e um botão Voltar.
- Excluir abre folha de confirmação com foco em Cancelar; nada de `window.confirm`.

### Toast
Pílula de tinta no rodapé central (acima da barra inferior no celular), ícone em círculo menta (ok) ou vermelho
(erro), sobe com ease-out.

### Folhas e IA
Folhas de 26px com aro de vidro; no celular, a folha "Mais" ancora embaixo. Orb da IA de 60px no canto inferior
direito (acima da barra no celular), gradiente da paleta. O orb e o atalho Ctrl/⌘+K somem quando a flag da IA está
desligada.

### Widgets do Início
Continuam móveis e redimensionáveis (flag `inicio_layout_personalizavel`), layout salvo na conta. Novos: **G**
Índice do dia, **H** Saldo mensal, **I** Ritmo da agenda, **J** Gastos por categoria. Layouts salvos antes deles
não mudam: aparece um convite "Adicionar ao Início / Agora não".

## Ícones

`lucide-react`, tamanhos 10–32 conforme o contexto; o traço é definido no CSS pela largura (`--icon-stroke-*`),
nunca no JSX. `Sparkles` = IA e só IA. Um conceito, um ícone em todas as telas (Cofre = `LockKeyhole`, plano de
estudos = `CalendarRange`). Ícones ao lado de texto são `aria-hidden`; botões só de ícone têm `aria-label`.

## Movimento

- Curva padrão `cubic-bezier(.16, 1, .3, 1)`; mola só no check, selo e switch.
- Entrada da página sem blur; cartões entram escalonados (`--i` × 60ms, sobem 26px e escalam de 0.985, 760ms).
- Título: palavras sobem em 80ms + 70ms por palavra.
- Fundo: manchas derivam em 26/32/22s.
- Count-up dos números ~900ms; medidor 1300ms; lente 520ms; abas 300/560ms.
- **`prefers-reduced-motion`:** fundo parado, títulos e cartões aparecem prontos, count-up pula para o valor,
  pílula e lente trocam sem deslizar. Verificado: 0 animações rodando.

## Faça

- Use vidro para conteúdo, tinta para navegar e para a ação principal, pastel só nos tiles KPI.
- Mostre dado real em todo KPI, com "Como é calculado" e selo de variação com cor pelo significado.
- Dê a todo gráfico tooltip, teclado, `aria-live` ou tabela `sr-only` e legenda.
- Teste as 4 paletas nos 2 temas ao mexer em cor.

## Não faça

- Não use cor de paleta para status; não pinte o Cofre de outra cor.
- Não crie KPI com número inventado ou sem explicação.
- Não ponha mais de um cartão de destaque escuro por tela.
- Não use hex cru em componente; adicione token.
- Não crie logo: o monograma "P" é provisório até o produto ter marca.
- Não coloque tabelas `sr-only` direto em contêineres que medem largura: embrulhe em `<div className="sr-only">`.
