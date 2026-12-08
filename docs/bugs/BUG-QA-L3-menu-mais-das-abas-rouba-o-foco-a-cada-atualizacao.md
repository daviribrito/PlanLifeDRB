# BUG — Menu "Mais" das abas devolve o foco ao primeiro item a cada atualização de dados

- **Severidade:** baixa (acessibilidade)
- **Área:** web
- **Tarefa relacionada:** Reformulação visual "Vidro calmo", etapa 1 (barra superior)
- **Status:** corrigido, verificado pelo QA (2026-12-04): com um refetch do `/dashboard` durante o menu aberto, o foco ficou em `/cofre`; Esc devolve o foco ao botão

## Correção (designer, 2026-12-04)
Em `Shell.tsx` › `MoreMenu`:
- `onClose` foi guardado em ref.
- O efeito agora tem dependências `[]`: foca o primeiro link e instala os ouvintes só ao abrir.
- Esc continua fechando e devolvendo o foco ao botão "Mais".

## Passos para reproduzir
1. Largura entre 1024 e 1439 px (3 abas e "Mais").
2. Abrir "Mais" (teclado ou mouse) e mover o foco para o segundo item (Cofre).
3. Esperar a próxima atualização periódica do `/dashboard` (60 s) ou voltar à aba do navegador.

## Esperado
O foco fica onde o usuário o deixou.

## Obtido
O foco volta para o primeiro item (Finanças). Medido: antes `/cofre`, depois de uma atualização `/financas`.

Causa provável: em `Shell.tsx`, `MoreMenu` tem `useEffect(..., [onClose])` e o pai passa `onClose={() => setMenu(false)}`,
uma função nova a cada renderização. Cada renderização do `PillTabs` (a consulta do `/dashboard` dos contadores re-renderiza)
refaz o efeito, que chama `focus()` no primeiro link e reinstala os ouvintes.

## Sugestão
`useCallback` no `onClose`, ou focar o primeiro link só na montagem (efeito com `[]` e `onClose` guardado em ref).

Captura: não há imagem (comportamento temporal); a evidência é a medição de `document.activeElement` descrita acima.

## Ambiente
1280 px, tema claro, instância isolada (Vite em desenvolvimento).
