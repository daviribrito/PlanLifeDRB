# BUG — `until` inválido no JSON da recorrência derruba a agenda inteira (só em recorrência semanal)

- **Severidade:** baixa
- **Área:** api
- **Tarefa relacionada:** refatoração de desempenho (dev-senior)
- **Status:** verificado

## Passos para reproduzir
1. Evento semanal com `recurrence` corrompido no banco: `{"freq":"weekly","interval":1,"until":"2026-02-30"}`.
2. `expandOccurrences(src, '2026-01-01', '2026-12-31')` (usado por `GET /api/routine/range|week|day`, Início, notificações).
3. Teste que documenta: `apps/api/test/perf-equivalence-edge.test.ts` ("until inválido").

## Esperado
Comportamento consistente com daily/monthly e com a versão anterior (não lançar).
Alternativa aceitável: lançar em todas as frequências, e tratar o erro por evento em `range()`.

## Obtido
- weekly: `Error: Data inválida: 2026-02-30` (`toDayNumber(hardEnd)`); como `range()` não isola por evento, 1 evento corrompido derruba a agenda inteira do usuário (500).
- daily/monthly: não lançam (comparam strings). A versão anterior (oráculo) também não lançava em weekly.
- Mesmo efeito: `startDate` de hábito inválido faz `computeStats` lançar e a listagem de hábitos inteira falha.
O dev declarou o risco; o ponto novo é a inconsistência entre frequências e o raio de impacto (um registro ruim quebra tudo). Entrada normal é validada por Zod, então só ocorre com edição manual/corrupção do banco.

## Ambiente
API, node:sqlite, vitest.

## Correção (dev-senior)
Critério adotado: equivalência exata com o oráculo (`apps/api/test/legacy/oracle.ts`), inclusive em "lança / não lança" e na mensagem de erro.

**Recorrência semanal (`apps/api/src/modules/routine/recurrence.ts`)** — regressão real, corrigida.
O laço antigo comparava strings (`d <= hardEnd`) e nunca parseava o fim; o novo convertia `hardEnd` com `toDayNumber`, que lança.
Agora: se `hardEnd` é data válida, usa `toDayNumber` como antes (caminho rápido inalterado); se não, `lastDayAtOrBefore` acha por busca binária o maior dia cuja string é `<= hardEnd`, no intervalo que o laço pode alcançar (`[n-1, n+MAX_ITER]`). Datas `YYYY-MM-DD` válidas ordenam lexicograficamente na ordem cronológica, então isso reproduz exatamente o `<=` por string (~15 formatações de data, só no caso corrompido). Ganho de desempenho preservado.
daily/monthly já comparavam strings e não mudaram.

**`startDate` de hábito inválido (`apps/api/src/modules/habits/habit-stats.ts`)** — parcialmente pré-existente.
Verificado contra o oráculo:
- `times_per_week` (qualquer caso) e `daily`/`weekdays` com `startDate <= hoje` (comparação de string, ex.: `2026-02-30` do caso relatado): **o oráculo também lançava** "Data inválida" (via `startOfWeek`/`addDays`/`weekday` no início). Comportamento pré-existente, mantido sem mudança.
- `daily`/`weekdays` com `startDate` inválido e `> hoje` (ex.: `abc`, `2026-13-40`, `9999-99-99` com hoje = 2026-12-01): o oráculo **devolvia números**, a versão otimizada lançava — regressão, alinhada. `startDayNumber` acha o 1º dia na janela `hoje+1..hoje+7` (único trecho consultado após hoje, pela meta da semana) cuja string é `>= startDate`.
O raio de impacto do caso pré-existente (um hábito corrompido derruba a listagem de hábitos) continua; isolar erro por registro em `range()`/listagem é melhoria fora do escopo e pode virar item de backlog.

**Testes:** `apps/api/test/perf-equivalence-edge.test.ts`, bloco "datas corrompidas (JSON no banco) — BUG-QA-A1" (substitui o antigo bloco "risco declarado", que afirmava o lançamento): compara resultado/erro com o oráculo para 12 `until` inválidos (`''`, `abc`, `1`, `2026-13-40`, `2026-02-30`, `2026-04-31`, `9999-99-99`...) × daily/weekly/monthly × intervalos × byWeekday × 4 janelas, e exige que não lance; e 10 `startDate` inválidos × 3 frequências × 3 "hojes". Ambos falharam antes da correção e passam depois.
