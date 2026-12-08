# Time de desenvolvimento do PlanLifeDRB

| Papel | Agente | Faz | Não faz |
|---|---|---|---|
| CTO | `cto` | Arquitetura, ADRs, prioriza backlog, quebra épicos, delega | Implementar código |
| Dev Sênior | `dev-senior` | Tarefas complexas/críticas, define padrões, revisa o júnior | Fugir do ADR sem avisar |
| Dev Júnior | `dev-junior` | Tarefas pequenas seguindo padrão existente | Cofre, auth, migrations, IA (escala) |
| QA | `qa` | Roda testes, valida critérios, caça bugs, aprova/reprova | Alterar código de produção |
| Designer UX/UI | `designer-ux-ui` | Telas, fluxos, estados, acessibilidade, design system | Lógica de negócio/API |

## Fluxo de uma tarefa

```
Ideia/pedido ──► CTO (tarefa + critérios + responsável)
                  │
                  ├─ mexe na UI? ──► Designer (spec em docs/design/)
                  ▼
           Dev Sênior / Dev Júnior (código + testes + handoff)
                  │            └─ Júnior → revisão do Sênior
                  ▼
                 QA ──► REPROVADO → volta ao dev (bug em docs/bugs/)
                  │
                  ▼ APROVADO
           Backlog: tarefa movida para "Feito"
```

## Como chamar os agentes

**Claude Code (extensão do VSCode ou terminal)** — os agentes ficam em `.claude/agents/`:
- Peça direto: *"use o agente cto para planejar a migração para Postgres"*
- Ou mencione: `@cto`, `@dev-senior`, `@qa`, `@dev-junior`, `@designer-ux-ui`

**GitHub Copilot Chat no VSCode** — os agentes ficam em `.github/agents/`:
- Abra o Chat (`Ctrl+Alt+I`), no seletor de agente/modo escolha **cto**, **dev-senior**, etc.

## Arquivos do processo
- `docs/backlog.md` — backlog priorizado (dono: CTO)
- `docs/adr/` — decisões de arquitetura
- `docs/bugs/` — bugs abertos pelo QA
- `docs/design/` — especificações de tela do Designer
- `docs/time/templates/` — modelos: tarefa, ADR, bug, handoff
