# BUG — Selo de comparação do Início aparece mesmo sem base de comparação

- **Severidade:** média
- **Área:** web
- **Tarefa relacionada:** Reformulação visual "Vidro calmo", etapa 1 (Início)
- **Status:** corrigido, verificado pelo QA (2026-12-04): conta nova, só este mês, ontem sem compromissos e saldo anterior zero conferidos na UI e em `home-calc` (testes)

## Correção (designer, 2026-12-04)
- Cálculos movidos para `apps/web/src/lib/home-calc.ts`.
- **Regras de "sem base":**
  - **Agenda:** ontem desconhecido ou com 0 compromissos.
  - **Hábitos:** nenhuma meta.
  - **Saldo:** mês anterior fora da série (procurado pelo mês, não por `length-2`) ou com entradas e saídas iguais a 0.
  - **Gastos:** mês anterior fora da série ou com 0 saídas.
  - Nesses casos a função devolve `null` e o selo não aparece.
- **Documentação:** `docs/design/reformulacao-visual.md` §3.
- **Testes:** `home-calc.test.ts` cobre conta nova, mês anterior vazio, mês anterior só com entradas, saldo anterior zero com movimento, negativos e ausência de NaN/Infinity.

## Passos para reproduzir
1. Criar uma conta nova (sem compromissos, hábitos nem lançamentos) e abrir o Início.
2. Olhar os tiles "Agenda de hoje", "Saldo do mês" e "Gastos do mês".
3. Variação: na mesma conta, lançar só neste mês uma entrada de R$ 1.000 e uma saída de R$ 200 (mês anterior vazio).

## Esperado
`docs/design/reformulacao-visual.md` §4: "Sem base para comparar: o selo some (nunca aparece '+0%' enganoso)".
Conta nova: nenhum selo. Mês anterior sem movimento: nenhum selo de variação financeira.

## Obtido
- Conta vazia: "igual a ontem" (agenda 0 contra 0) e "≈ novembro" nos dois tiles financeiros (R$ 0 contra R$ 0).
- Mês anterior vazio: "+R$ 800 acima de novembro" (saldo) e "+R$ 200 acima de novembro" (gastos, em vermelho, tom `bad`).
  É uma comparação com um mês sem dados, apresentada como variação real.
- Causa: `Home.tsx` usa `cashflow.data[length-2]` sempre que existe (a API devolve 12 meses, zerados quando vazios) e
  `moneyDelta`/`countDelta` não tratam a base zerada como ausente (`prev` com `incomeCents` e `expenseCents` iguais a 0;
  ontem sem nenhum compromisso).
- Sem NaN, Infinity nem divisão por zero (o ramo `p === null` evita isso). O problema é só de regra de exibição.

Captura: `docs/design/capturas/qa-etapa1/BUG-QA-L5-selo-sem-base-de-comparacao.jpg`.

## Ambiente
Tema claro, paleta Ocean, 1440 px, instância isolada, build do front em desenvolvimento.
