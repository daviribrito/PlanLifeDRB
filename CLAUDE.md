# PlanLifeDRB — instruções do projeto

Sistema pessoal: Início, Rotina/Agenda, Hábitos, Finanças, Cofre de Senhas (senha mestre + 2FA, alerta de 90 dias), notificações e chat de IA configurável (ex.: Gemini) que cria rotinas/planos na agenda.

## Estrutura
| Pasta | O quê |
|---|---|
| `apps/api` | API Fastify + Zod + node:sqlite, testes vitest |
| `apps/web` | Front React + Vite + TS. Design system: `apps/web/DESIGN.md`, `apps/web/PRODUCT.md` |
| `supabase/` | Migrations (schemas `ecossistema` e `planlifedrb`, RLS), testes PGlite, gerador do `TESTVALIDATIONS.md` |
| `docs/` | Design brief, backlog, ADRs, bugs, specs de design, fluxo do time |
| `.claude/agents/` | Time de agentes (Claude Code) |
| `.github/agents/` | Os mesmos agentes para o Copilot Chat do VSCode |

## Ambiente
- Node é **portátil** em `.tools/node` (não há Node instalado no sistema). Em todo shell: `$env:PATH = "$PWD\.tools\node;$env:PATH"`. O terminal integrado do VSCode já faz isso (`.vscode/settings.json`).
- Subir tudo: `.\dev.ps1` → API em http://127.0.0.1:3333, front em http://localhost:5173.
- A pasta ainda **não** é repositório git. Decisão do dono (2026-12-01): a Vercel será ligada a um repositório GitHub
  (build com SHA do commit, ADR 0005); preparação do repositório no PL-035.

## Comandos
- `npm test` — testes da API · `npm run typecheck`
- `npm test -w supabase` · `npm run validate -w supabase`
- `npm run build:web`

## Regras
- Backend primeiro, frontend depois.
- Toda rota nova: validação Zod + teste.
- Cofre: nunca logar segredos, nunca enviá-los para a IA.
- Toda tabela nova no Supabase tem RLS.
- Decisões de arquitetura viram ADR em `docs/adr/`.
- Versão única do produto (SemVer) no `package.json` da raiz; toda entrega aprovada pelo QA entra em `[Não lançado]` no `CHANGELOG.md`. Regras de versão, build e feature flags: ADR 0005.
- `docs/produto/version.md` (página `/version`) e `docs/produto/guia.md` (página `/guide`) são conteúdo do app: atualizar quando o comportamento mudar. Em `version.md`, nada de ambiente local, comandos ou nomes de variáveis secretas.

## Time
Veja `docs/time/README.md`. Papéis: `cto`, `dev-senior`, `dev-junior`, `qa`, `designer-ux-ui`.
