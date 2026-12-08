# BUG — Contraste abaixo de 4.5:1 na pílula de contagem regressiva no tema claro (Pastel, Ocean, Sage)

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** Reformulação visual "Vidro calmo", etapa 1 (Início, cartão "Hoje")
- **Status:** corrigido, verificado pelo QA (2026-12-04): pílula claro 6,84 a 14,73 e escuro 8,17 a 12,39; "A seguir" no pior dos 18 tons testados 4,98 (claro) e 7,55 (escuro)

## Correção (designer, 2026-12-04)
Em `apps/web/src/styles/home.css`, dentro de `.next-up`:
- **Pílula:** fundo opaco `color-mix(acento 10%, --surface)` e texto `color-mix(acento 75%, --label)`.
- **"A seguir":** texto `color-mix(tom do item 45%, --label)`. O ponto continua na cor pura.

Contraste calculado (cores compostas):

| Elemento | Claro | Escuro |
|---|---|---|
| Pílula | Mono 14.7 · Pastel 6.86 · Ocean 7.25 · Sage 7.38 | ≥ 8.1 |
| "A seguir", pior dos 13 tons (amarelo) | 5.0 | 8.0 |

Tabela registrada em `apps/web/DESIGN.md` › Contraste.

## Passos para reproduzir
1. Tema claro. Ter um próximo item hoje do tipo evento (tom índigo).
2. Em Ajustes → Aparência escolher Pastel, Ocean ou Sage e olhar a pílula "em 8 h 57" (`.pill.indigo`, 12 px).

## Esperado
Texto pequeno com pelo menos 4.5:1 (AA).

## Obtido
Medido com os fundos compostos (aproximação; os cartões de vidro são translúcidos sobre o fundo):

| Tema/paleta | Contraste | Mínimo |
|---|---|---|
| claro/Pastel | 3,85 | 4,5 |
| claro/Ocean | 4,15 | 4,5 |
| claro/Sage | 4,26 | 4,5 |
| claro/Mono | 12,2 | ok |
| escuro (4 paletas) | 5,0 a 9,3 | ok |

Também no limite: "A seguir" (`.next-label`, 14 px, índigo fixo `rgb(88,86,214)`) fica em 4,49 no claro/Mono e não segue a
paleta. O anel de foco passou nos 8 casos (4,9 a 17,6). Os demais textos medidos (119 elementos por caso) passaram em
todos os casos, exceto os itens acima. A pílula depende da cor do tipo do item: o pior caso é o evento (índigo).

Captura: `docs/design/capturas/qa-etapa1/BUG-QA-L2-contraste-pilula-contagem-light-pastel.jpg`.

## Ambiente
Tema claro, 1440 px, instância isolada. Método: contraste calculado no navegador a partir das cores computadas.
