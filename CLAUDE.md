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
- Repositório GitHub: https://github.com/daviribrites/PlanLifeDRB (público). Branches: `dev` (padrão de trabalho, homologação) e `main` (produção).
- Vercel (front): https://plan-life-drb.vercel.app/ — deploy de produção a cada push em `main`; push em `dev` gera deploy de preview para homologar. PL-035 concluído em 2026-12-08.
- CI: `.github/workflows/ci.yml` roda testes, typecheck e build em push para `dev`/`main` e em PR para `main`.

## Comandos
- `npm test` — testes da API · `npm run typecheck`
- `npm test -w supabase` · `npm run validate -w supabase`
- `npm run build:web`

## Regras
- Commits e pushes vão para `dev`, nunca direto para `main`. Só vai para `main` depois do CI verde e da homologação no preview de `dev` (fluxo em `docs/time/README.md`).
- Backend primeiro, frontend depois.
- Toda rota nova: validação Zod + teste.
- Cofre: nunca logar segredos, nunca enviá-los para a IA.
- Toda tabela nova no Supabase tem RLS.
- Homologação usa o schema `planlifedrb_dev` no mesmo projeto Supabase (ADR 0007): consultas da API sempre qualificadas com `planlifedrb.`; migration nova → `npm run render:dev -w supabase` e commitar `supabase/migrations-dev/`.
- Decisões de arquitetura viram ADR em `docs/adr/`.
- Mudou campo ou tela? Atualize `apps/api/src/modules/devdocs/manifest.ts` (página `/docfilescode`, ADR 0008), inclusive as tabelas do banco que o campo lê e grava (`tables`); o teste `devdocs.test.ts` falha se uma âncora sumir, se uma tabela não existir ou se um campo com API não listar as tabelas.
- Versão única do produto (SemVer) no `package.json` da raiz; toda entrega aprovada pelo QA entra em `[Não lançado]` no `CHANGELOG.md`. Regras de versão, build e feature flags: ADR 0005.
- `docs/produto/version.md` (página `/version`) e `docs/produto/guia.md` (página `/guide`) são conteúdo do app: atualizar quando o comportamento mudar. Em `version.md`, nada de ambiente local, comandos ou nomes de variáveis secretas.

## Time
Veja `docs/time/README.md`. Papéis: `cto`, `dev-senior`, `dev-junior`, `qa`, `designer-ux-ui`.
