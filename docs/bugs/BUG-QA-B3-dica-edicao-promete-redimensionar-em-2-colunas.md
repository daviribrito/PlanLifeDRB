# BUG — Faixa de 2 colunas (721–1080 px): a dica do modo edição promete redimensionar, mas não há como

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** Início (Home.tsx `hw-editbar` / HomeGrid.tsx `wide`)
- **Status:** verificado

## Passos para reproduzir
1. Janela com 900 px, Editar Início.
2. Ler a barra: "Arraste para reordenar e use a alça do canto (ou os botões) para redimensionar. No teclado: setas movem, Shift + setas redimensionam."
3. Procurar a alça/botões.

## Esperado
Texto coerente com o que existe (ou controles de tamanho disponíveis).

## Obtido
Em 721–1080 px (2 colunas) e em ≤720 px (1 coluna) não existe `.hw-resize` nem `.hw-stepper` (0 elementos, medido); só ocultar e mover. Shift+setas só fala "Tamanhos só podem ser alterados em telas largas." (via aria-live, sem aviso visual). O texto da barra continua prometendo o redimensionamento. O `aria-label` do widget já varia certo ("Finanças, posição 1 de 3. Setas movem.").
Obs.: nessa faixa praticamente todo widget ocupa a largura toda (A, C, D têm largura mínima 2), então o tamanho salvo (ex.: F 3×1) é só limitado, sem perda do valor na conta.

## Ambiente
Tema escuro, 900 px e 375 px.

## Correção (dev-senior)
- Texto ajustado por faixa (mantida a regra de que tamanho só ajusta em tela larga). `Home.tsx` (só a dica do modo edição) agora tem duas variantes e o CSS (`screens.css`, mesmas faixas do `useColumns()` do HomeGrid) mostra uma só:
  - > 1080 px: texto anterior (alça/botões, Shift + setas).
  - ≤ 1080 px: "Arraste para reordenar (no toque, pela alça). No teclado: setas movem. O tamanho dos widgets só pode ser ajustado em telas largas."
- Verificado: 1280 px → dica larga, 6 `.hw-resize`; 900 px e 375 px → dica estreita, 0 `.hw-resize`.

## Verificação (qa, 2026-12-01)
1280: dica larga e 6 alças; 900 e 375: dica estreita ("O tamanho dos widgets só pode ser ajustado em telas largas."), 0 alças.
