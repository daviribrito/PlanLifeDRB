# BUG — Dica "Como é calculado" diz "até hoje", mas o mês inclui lançamentos com data futura

- **Severidade:** baixa
- **Área:** web (texto) / api (regra do mês)
- **Tarefa relacionada:** Reformulação visual "Vidro calmo", etapa 1 (Início)
- **Status:** corrigido (texto), verificado pelo QA (2026-12-04): a dica diz "inclusive as com data mais adiante no mês" e bate com o tile e com Finanças (R$ 1.026 e R$ 3.974 nos dois)

## Correção (designer, 2026-12-04)
**Escolha: ajustar o texto, sem filtrar no front.**
- O número continua igual ao da tela Finanças e ao do donut "Gastos por categoria".
- A comparação continua mês inteiro contra mês inteiro.
- Filtrar até hoje exigiria buscar a lista de lançamentos só para o tile, e as outras telas seguiriam com outro total.

**Novos textos de "Como é calculado":**
- Saldo: "Entradas menos saídas lançadas no mês atual, inclusive as com data mais adiante no mês, comparado ao mês anterior inteiro (não aparece se ele não teve lançamentos)…"
- Gastos: "Saídas lançadas no mês atual, inclusive as com data mais adiante no mês, comparado ao mês anterior inteiro (não aparece se ele não teve saídas)…"

O guia também foi ajustado. Mudar a regra para "até hoje" fica como decisão de API, com o CTO.

## Passos para reproduzir
1. Lançar uma saída de R$ 999 com data no fim do mês atual (futura) e outras saídas com data até hoje.
2. Abrir o Início e abrir "Como é calculado" nos tiles "Saldo do mês" e "Gastos do mês".

## Esperado
Texto e número coerentes: a dica diz "Saídas do mês atual (até hoje)".

## Obtido
`/dashboard` › `finance.month` e `/finance/reports/month` somam o mês inteiro, inclusive datas futuras. Com saídas de
R$ 2.975 até hoje e R$ 999 em 31/12, o tile mostra R$ 3.974 (e a categoria "Futuro" aparece em "Gastos por categoria").
O selo compara esse total do mês inteiro com o mês anterior inteiro. A dica promete "até hoje".

## Sugestão
Ajustar o texto para "do mês atual (inclui lançamentos futuros do mês)" ou filtrar até hoje na API (decisão do CTO,
vale também para Finanças).

Captura: `docs/design/capturas/qa-etapa1/BUG-QA-L1-dica-ate-hoje-inclui-futuro.jpg`.

## Ambiente
Tema escuro, paleta Mono, 1440 px, instância isolada.
