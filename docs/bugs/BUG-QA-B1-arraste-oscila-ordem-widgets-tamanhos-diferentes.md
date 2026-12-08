# BUG — Arrastar um widget sobre outro de tamanho diferente faz a ordem oscilar a cada movimento do mouse

- **Severidade:** média
- **Área:** web
- **Tarefa relacionada:** widgets móveis/redimensionáveis do Início (HomeGrid.tsx, `startDrag`)
- **Status:** verificado

## Passos para reproduzir
1. Layout padrão (A 2×4, C 2×3, B 2×3, D 2×3, E 2×2, F 2×1), 1280 px, Editar Início.
2. Pegar o widget pequeno F (Cofre) e levar o cursor até a parte de baixo do widget alto A (Hoje) (~90% da altura de A).
3. Segurar o botão e mexer o mouse 1–2 px (ou qualquer `pointermove`, até com coordenadas idênticas).

Reprodução automatizada (eventos de ponteiro sintéticos, 12 `pointermove` no mesmo ponto, 80 ms entre eles):
`FACBDE@C | ACFBDE@A | FACBDE@C | ACFBDE@A | ...` (ordem visual @ widget sob o cursor).
Com jitter de ±2 px por 30 eventos: 30 trocas seguidas entre `FACBDE` e `ACFBDE`.

## Esperado
Depois de uma troca, a ordem fica estável enquanto o cursor não se afastar do ponto (histerese), sem piscar.

## Obtido
Cada `pointermove` troca a ordem. Causa: ao mover F para antes de A, a grade reflui e o ponto sob o cursor passa a ser o widget C; no evento seguinte `over (C) !== last (A)`, F vai para a posição de C, a grade reflui de novo e o cursor volta a ficar sobre A. A guarda `over === last` só impede repetir o MESMO alvo, não o ciclo A↔C. Com widgets do mesmo tamanho não acontece (testado D→F, A→E, C→D: uma troca só, estável).

## Sugestão (não aplicada, não altero código de produção)
Histerese: só aceitar nova troca depois que o cursor sair do retângulo do widget sobre o qual ocorreu a última troca, ou exigir que o ponteiro passe do centro do alvo; ou calcular o alvo sempre contra os retângulos da ordem original (congelados no início do arraste).

## Ambiente
Tema escuro, desktop 1280, Vite dev, instância isolada. Item 7 do roteiro do revisor.

## Correção (dev-senior)
- Decisão de troca extraída para função pura `nextDragState` em `apps/web/src/lib/home-drag.ts` (usada por `startDrag` em `HomeGrid.tsx`), com histerese:
  1. depois de uma troca, eventos são ignorados até o DOM refletir a nova ordem (o `style.order` de cada widget bate com a ordem calculada), para não decidir com a geometria velha;
  2. no primeiro evento com o layout novo, o widget que ficou sob o cursor é "fixado" junto com o seu retângulo, sem trocar;
  3. enquanto o ponteiro estiver dentro desse retângulo não há troca (sem troca o layout não muda, então o retângulo continua válido); só ao sair dele e entrar em outro widget há nova troca.
- Reprodução: `apps/web/src/lib/home-drag.test.ts` simula a grade (4 colunas, `row dense`) com o layout padrão; com a lógica antiga o teste de tremor ±2 px deu **30 trocas** (igual ao relatado); com a nova, 1 troca. Também cobre: 12 eventos no mesmo ponto (estável em `FACBDE`), evento antes do refluxo ignorado, sair do retângulo fixado e entrar em A troca (`AFCBDE`), mesmo tamanho (D sobre B → `ACDBEF`, uma vez), ponteiro sobre o próprio widget não troca.
- Navegador (instância isolada, 1280 px, eventos sintéticos como no relatório): F sobre ~90% da altura de A com 30 `pointermove` (±2 px, 80 ms) → `ACBDEF` → `FACBDE`, **1 troca**, depois `FACBDE@C` estável até soltar. Esc no meio do arraste cancela (ordem intacta, aria-live "Movimento cancelado."); seta para a direita no teclado move e mantém o foco (aria-live "Cofre de senhas movido para a posição 2 de 6.").

## Verificação (qa, 2026-12-01)
1280 px, instância isolada: arraste com mouse real (F sobre ~90% da altura de A) trocou uma vez e ficou estável; arraste sintético com 30 pointermove (±2 px, 80 ms) → ACBDEF para FACBDE, 1 troca. Esc no meio do arraste cancelou (aria-live "Movimento cancelado."). Teclado: seta move e mantém o foco; Shift+seta redimensiona.
