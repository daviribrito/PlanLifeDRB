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

## Branches: `dev` → `main`

| Branch | Para quê | O que acontece no push |
|---|---|---|
| `dev` | Padrão do dia a dia: todo commit e push vai para cá | CI (`.github/workflows/ci.yml`) + deploy de **preview** da Vercel, usado para homologar, com dados no schema `planlifedrb_dev` (ADR 0007) |
| `main` | Produção | CI + deploy de **produção** em https://plan-life-drb.vercel.app/, schema `planlifedrb` |

1. Implementar e commitar em `dev` e dar push (`git push`, upstream já é `origin/dev`).
2. Esperar o CI ficar verde e homologar no deploy de preview da branch `dev` na Vercel.
3. Homologado: levar para produção com um pull request `dev` → `main` (o CI roda de novo no PR) ou com `git switch main`, `git merge --ff-only dev`, `git push` e `git switch dev`.
4. Nunca commitar direto em `main`; correções urgentes também passam por `dev`.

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
