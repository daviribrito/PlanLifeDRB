# BUG — Pílula ao vivo mostra "Agora: X · até" sem horário quando o item não tem hora de fim

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** Reformulação visual "Vidro calmo", etapa 2 (Rotina)
- **Status:** VERIFICADO — QA em 2026-12-04, no navegador (instância isolada): item sem fim iniciado 18:36 mostra
  "Agora: QA sem fim · até 19:06"; item das 18:42 assumiu a pílula às 18:42:00,077 (virada no minuto cheio).
  (histórico: corrigido, aguardando QA (designer, 2026-12-04, junto da etapa 3))

## Correção
`liveStatus` (`apps/web/src/lib/routine-calc.ts`) devolve `endsAt` no estado "now", formatado com `hhmm` a partir do
fim desenhado (`span(o).e`, que já assume +30 min sem fim). `Routine.tsx` usa `live.endsAt` em vez de
`live.occ.endTime ?? ''`. Testes em `routine-calc.test.ts` (item sem fim, fim ≤ início, virada para o próximo item).
O relógio da pílula agora vira no minuto cheio (`msToNextMinute`) e recalcula em `visibilitychange`.
Conferido no navegador: "Agora: Revisão sem fim · até 18:46". Captura:
`docs/design/capturas/etapa3/BUG-QA-M1-rotina-agora-ate-com-horario.jpg`.

## Passos para reproduzir
1. Criar um evento de hoje com hora de início e sem hora de fim (o front não deixa, mas a API aceita `endTime: null`; o assistente de IA e importações podem criar assim).
2. Abrir a Rotina quando o horário atual estiver dentro dos 30 minutos que a grade assume para o item.

## Esperado
"Agora: LIVE-3 sem fim · até 10:56" (início + 30 min, como o desenho da grade e o resumo já assumem).

## Obtido
"Agora: LIVE-3 sem fim · até " (horário vazio). `Routine.tsx` usa `live.occ.endTime ?? ''`. `liveStatus` já devolve o tempo que falta (`endsIn`, 29 min no teste), então o dado correto existe.

Teste que documenta o dado: `apps/web/src/lib/routine-calc.qa.test.ts` ("BUG-QA-M1").

## Sugestão
Calcular o fim a partir de `nowMin + endsIn` (ou `span(o).e`) e formatar com `hhmm`.

Captura: `docs/design/capturas/qa-etapa2/BUG-QA-M1-agora-ate-sem-horario-de-fim.jpg`.

## Ambiente
Tema escuro, paleta Mono, 1440 px, instância isolada, 04/12/2026 10:27.
