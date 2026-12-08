# BUG — Hábito "x vezes por semana" com início numa semana futura conta meta x no Início (e 0 em `/habits/weekly`)

- **Severidade:** baixa
- **Área:** api
- **Tarefa relacionada:** PL-039 / reformulação visual, etapa 3 (Hábitos, backend)
- **Status:** VERIFICADO — QA em 2026-12-04: por HTTP, weekly e Início iguais (7/22 nos dois; antes 7/20 × 7/23),
  nenhuma divergência entre `stats.thisWeek` e a semana atual, "x vezes" futuro fora de `/habits/today`; os ajustes em
  `perf-equivalence.test.ts` isentam só esse caso. (histórico: corrigido, aguardando QA (dev-senior, 2026-12-04))

## Passos para reproduzir
1. Criar um hábito `times_per_week` (ex.: 3x) com `startDate` numa semana que ainda não começou (ex.: hoje 04/12/2026, início
   14/12/2026). A tela não oferece data de início, mas a API e o assistente (`create_habit`) aceitam.
2. Comparar `GET /api/habits/:id` (`stats.thisWeek`), `GET /api/dashboard` (`weekProgress.habits`) e `GET /api/habits/weekly`.

## Esperado
O hábito ainda não existe nesta semana: meta 0 nos três lugares (como já acontece com `daily` e `weekdays` de início futuro).
A semana atual de `/habits/weekly` igual a `stats.thisWeek` e o total igual ao do Início, como o contrato da etapa 3 promete.

## Obtido
- `stats.thisWeek` = `{ done: 0, target: 3, percent: 0 }` e o Início soma essa meta 3: na instância de QA, hábitos da semana
  **7/23 (30%)** no Início.
- `/habits/weekly` dá meta 0 para essa semana: total **7/20 (35%)**.

Causa: em `habit-stats.ts`, `thisWeek()` usa `target = timesPerWeek` para `times_per_week` sem olhar o início; `weekProgress()`
zera semanas inteiras antes do início. O comportamento novo (`weekly`) é o certo; o do Início é anterior a esta entrega.

Teste que documenta: `apps/api/test/qa-n-habits-weekly.test.ts` ("RISCO item 5").

## Sugestão
Em `thisWeek()`/`computeStats`, meta 0 quando a semana inteira é anterior a `startDate` (mesma regra de `weekProgress`), e
ajustar o teste acima para exigir igualdade. Conferir também `completionRate30d` e `today()` (que lista `times_per_week` sempre).

## Correção (dev-senior, 2026-12-04)
- **Regra única** `weekCount` em `apps/api/src/modules/habits/habit-stats.ts`, usada por `stats.thisWeek` (Início:
  `/dashboard` e `/dashboard/week-progress`) e por `weekProgress` (`/habits/weekly`). Nada mais duplica a regra;
  `weeklyTarget` (auxiliar exportado) segue a mesma.
  - Semana inteira antes do início: 0/0 em qualquer frequência (o hábito ainda não existe).
  - "x vezes" que começa no meio da semana: **meta x cheia** nessa semana. Por quê: é o que `/habits/weekly` já fazia
    (aprovado pelo QA) e o que a sequência em semanas exige (a semana do início é a 1ª e só conta se tiver x
    check-ins); proporcional daria metas fracionadas e mudaria a sequência; zero ignoraria check-ins feitos de verdade.
    Contrapartida registrada no backlog (PL-039): começando no fim da semana, 100% pode ser impossível nessa semana.
  - Check-in antigo numa semana que ficou antes do início (início adiado por edição) não conta em lugar nenhum.
- `completionRate30d`: já dava 0 com início futuro (`from > hoje`), sem mudança.
- `today()` ("Hábitos de hoje" do Início): não lista mais "x vezes" antes do início (o filtro somava todo "x vezes",
  mas `isScheduled` já marca "x vezes" como programado a partir do início, então o acréscimo só incluía os não começados).
- Testes: "RISCO item 5" exige igualdade nos três lugares; bloco BUG-QA-N1 em `apps/api/test/habits-weekly.test.ts`
  (3 frequências × início na segunda, hoje, quinta futura e semana que vem; início adiado; "Hábitos de hoje");
  `perf-equivalence.test.ts` passa a tratar a divergência intencional do oráculo antigo.

## Ambiente
API isolada (porta temporária, banco temporário), 04/12/2026, fuso America/Sao_Paulo.
