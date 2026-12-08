# BUG — Tela Hábitos conta "x vezes por semana" que ainda não começou em "Faltam N hoje" (Início e menu não contam)

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** Reformulação visual, etapa 3 (Hábitos, tela) / BUG-QA-N1
- **Status:** aberto

## Passos para reproduzir
1. Ter hábitos ativos e criar um "x vezes por semana" com `startDate` numa data futura (a tela não oferece data de
   início; a API e o assistente aceitam). Ex.: 3x, início 14/12/2026, hoje 04/12/2026.
2. Abrir Hábitos e comparar com o contador da aba "Hábitos" no menu e com "Hábitos de hoje" no Início.

## Esperado
Os três iguais. Depois do BUG-QA-N1, `GET /habits/today` só lista `today.scheduled` (o "x vezes" que não começou fica fora).

## Obtido
Tela Hábitos: "0 de 6 feitos hoje", pílula "Faltam 6 hoje", KPI "Hoje 0/6". Menu: "5 hábitos faltam hoje"; Início: 0/5.
`todayProgress` (`apps/web/src/lib/habits-calc.ts`) usa `h.today.scheduled || h.frequencyType === 'times_per_week'`, a regra
antiga; o cartão (`Habits.tsx`, `due = h.today.scheduled || flexible`) também trata o hábito como "para hoje", e o check
rápido dele recebe 400 da API ("Data anterior ao início do hábito").

Teste que documenta: `apps/web/src/lib/habits-calc.qa.test.ts`.
Captura: `docs/design/capturas/qa-etapa3/BUG-QA-N2-faltam-6-na-tela-e-5-no-menu.jpg`.

## Sugestão
Usar só `h.today.scheduled` (para "x vezes" a API já devolve `true` a partir do início) em `todayProgress` e no `due` do cartão;
no cartão de hábito que ainda não começou, desabilitar o check com "Começa 14 dez".

## Ambiente
Instância isolada (API e Vite em portas próprias), tema escuro, paleta Mono, 1440 px, 04/12/2026 18:45.
