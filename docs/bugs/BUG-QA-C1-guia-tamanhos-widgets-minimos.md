# BUG — Guia diz que todo cartão do Início vai de 1 a 4 colunas/linhas, mas há tamanhos mínimos

- **Severidade:** baixa
- **Área:** web (conteúdo: docs/produto/guia.md)
- **Tarefa relacionada:** PL-025 (seção "Personalizar o Início")
- **Status:** VERIFICADO — verificado pelo QA em 2026-12-01: guia diz "tamanho mínimo ... até 4 colunas/linhas" (conferido em /guide); suítes verdes. (histórico: corrigido pelo dev-senior, aguardando QA (dev-senior, 2026-12-01: texto do guia agora diz "tamanho mínimo … até 4"; teste em `apps/web/src/lib/produto-md.test.ts`))

## Passos para reproduzir
1. Ler em /guide "Personalizar o Início", passo 3: "cada cartão vai de 1 até 4 colunas de largura e de 1 até 4 linhas de altura".
2. Início > Editar Início (1280 px) e tentar reduzir "Hoje" ou "Meta da semana" abaixo de 2×3, ou "Finanças" abaixo de 2×2.

## Esperado
O texto bate com a tela.

## Obtido
Os mínimos em `apps/web/src/lib/home-widgets.ts`: Hoje 2×3, Meta da semana 2×3, Finanças 2×2, Hábitos 1×2, Planos 1×2, Cofre 1×1; máximo 4. O guia promete 1 a 4 para todos.
Sugestão de texto: "cada cartão tem um tamanho mínimo e vai até 4 colunas e 4 linhas".

## Ambiente
Desktop 1280, instância isolada.
