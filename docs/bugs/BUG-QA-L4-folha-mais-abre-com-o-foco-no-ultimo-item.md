# BUG — Folha "Mais" (celular/tablet) abre com o foco em "Usar tema claro/escuro", não no primeiro link

- **Severidade:** baixa (acessibilidade)
- **Área:** web
- **Tarefa relacionada:** Reformulação visual "Vidro calmo", etapa 1 (barra inferior)
- **Status:** corrigido, verificado pelo QA (2026-12-04): foco em Cofre aos 0, 100, 400 e 800 ms; Tab preso; Esc devolve o foco ao botão Mais

## Correção (designer, 2026-12-04)
- **Causa:** o efeito do `Sheet` focava o primeiro botão que não fosse `.icon-btn` (o de tema) e vencia o efeito do `TabBar`.
- **`Sheet`:** ganhou a prop `initialFocus` (seletor).
- **`TabBar`:** passa `initialFocus=".more-list a"` e o efeito antigo do pai foi removido.
- **Resultado:** a folha abre com o foco em "Cofre". As outras folhas não mudam (sem a prop, mantêm o comportamento padrão).

## Passos para reproduzir
1. Largura menor que 1024 px. Focar o botão "Mais" na barra inferior e apertar Enter (ou clicar).
2. Olhar `document.activeElement` logo depois (0, 30, 120 e 400 ms).

## Esperado
`docs/design/reformulacao-visual.md` §6 e o comentário em `Dock.tsx`: a folha foca o primeiro link (Cofre).

## Obtido
O foco fica no último item, o botão "Usar tema escuro/claro", em todas as medições. Leitor de tela e teclado começam
pelo fim da lista. O restante do comportamento passou: `role="dialog"`, `aria-modal`, nome "Mais", Tab preso na folha
(12 Tabs seguidos permaneceram dentro), Esc fecha e o foco volta ao botão "Mais".

Captura: `docs/design/capturas/qa-etapa1/BUG-QA-L4-folha-mais-foco-no-ultimo-item.jpg` (a folha ainda está translúcida na
transição; o anel de foco aparece em "Usar tema claro").

## Ambiente
768 px, tema escuro, paleta Mono, instância isolada.
