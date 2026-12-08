# BUG — Evento com título longo estoura o card "Hoje" e gera rolagem horizontal da página

- **Severidade:** média (em 375 px a página inteira ganha rolagem horizontal)
- **Área:** web
- **Tarefa relacionada:** Início (CSS `.timeline` em apps/web/src/styles/screens.css, ~linha 288); provavelmente pré-existente, mas o widget Hoje tem largura mínima de 2 colunas e agora aparece em qualquer posição
- **Status:** verificado

## Passos para reproduzir
1. Criar um evento hoje com título longo e com espaços, ex.: "Reunião de planejamento com a equipe de produto e design - revisão trimestral" (76 caracteres) com 08:00.
2. Abrir o Início (widget Hoje visível), em 1280 px ou 375 px.
3. Olhar a linha da lista do dia e os círculos de "concluir".

## Esperado
O título sofre `text-overflow: ellipsis` (a classe já pede `overflow:hidden; white-space:nowrap`) e o check de concluir continua dentro do card.

## Obtido
A linha passa da borda direita do card; o check fica cortado/fora do card; em 1280 px a página ganha 1 px de rolagem horizontal (`scrollWidth 1281 > 1280`) e em 375 px `scrollWidth` chega a 657 px com o card cortado.
Causa: `.timeline` é `display:grid` sem `grid-template-columns: minmax(0, 1fr)`; a coluna implícita `auto` cresce com o conteúdo `nowrap` e o `min-width:0` do `.grow` não tem efeito.
Verificado: injetando `.timeline { grid-template-columns: minmax(0,1fr) }` pelo DevTools a rolagem desaparece (`scrollWidth > innerWidth` passa de true para false).

## Ambiente
Tema claro e escuro, desktop 1280 e mobile 375, Vite dev, instância isolada.

## Correção (dev-senior)
- `screens.css`: `.timeline { grid-template-columns: minmax(0, 1fr) }` (a coluna deixa de crescer com o título `nowrap`, o `min-width:0` do `.grow` passa a valer e o título ganha reticências) e `.timeline .t { flex-shrink: 0 }` (a hora não encolhe no lugar do título). Check já tinha `flex-shrink: 0`.
- Mesmo padrão na lista "Importantes da semana" do mesmo card (`.upcoming ul` com `minmax(0, 1fr)`, `.upcoming .when` sem encolher e `overflow-wrap: anywhere` no título, que ali quebra linha em vez de truncar).
- Verificado em instância isolada com os títulos de 76+ caracteres: 1280 px → `scrollWidth` 1265 (≤ 1280), linha e check terminam em 605 px dentro do card (borda 625), título com reticências; 375 px → `scrollWidth` 375, check em 339 dentro do card (borda 359).

## Verificação (qa, 2026-12-01)
1280 px: scrollWidth 1265, linhas e título terminam em 605 (borda do card 625), reticências no título de 76 caracteres; Importantes: sem overflow (título sem espaços quebra linha). 375 px: scrollWidth 375, linhas em 339 (card 359).
