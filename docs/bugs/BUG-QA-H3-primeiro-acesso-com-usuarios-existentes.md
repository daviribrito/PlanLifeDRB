# BUG — Tela deslogada mostra "Primeiro acesso" com usuários existentes

- **Severidade:** baixa
- **Área:** api, web
- **Tarefa relacionada:** nenhuma
- **Status:** fechado (verificado pelo QA em 2026-12-03 no navegador: sem usuários, com usuários e cadastro aberto, cadastro fechado com usuários e API fora do ar; `/auth/status` só com booleanos)

## Passos para reproduzir
1. API com cadastro aberto e ao menos um usuário.
2. Abrir o app sem sessão.

## Esperado
Abrir em entrar, com opção de criar conta. "Primeiro acesso" só sem nenhum usuário; com cadastro fechado, só entrar.

## Obtido
"Primeiro acesso: crie sua conta pessoal.", em criar conta e sem caminho para entrar. A API só informava `registrationOpen`.

## Impacto
Quem já tinha conta não conseguia entrar pela tela.

## Correção
- `GET /api/auth/status` ganhou `hasUsers` (booleano), com resposta validada por Zod estrito: sem contagem nem e-mails.
- `apps/web/src/lib/login-entry.ts` decide tela inicial, texto e alternância; sem `hasUsers`, não supõe primeiro acesso.

Testes: `apps/api/test/auth.test.ts` e `apps/web/src/lib/login-entry.test.ts`.

## Ambiente
Navegador com API e Vite temporários isolados (cadastro aberto, sem e com usuário), Windows 11. Cadastro fechado só em testes.