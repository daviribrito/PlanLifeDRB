# BUG — Dois cadastros simultâneos com o mesmo e-mail: um responde 500

- **Severidade:** baixa
- **Área:** api
- **Tarefa relacionada:** nenhuma (achado do QA ao testar o BUG-QA-I1)
- **Status:** corrigido, verificado pelo QA (2026-12-03)

## Passos para reproduzir
1. API com cadastro aberto (`REGISTRATION=open`).
2. Disparar dois `POST /api/auth/register` ao mesmo tempo com o mesmo e-mail.

Teste: `apps/api/test/qa-i-password-change.test.ts` ("BUG-QA-I2"; era `it.fails`, agora `it`) e `register-race.test.ts`.

## Esperado
Um 201 e um 409 `CONFLICT` ("E-mail já cadastrado").

## Obtido
Um 201 e um 500 (violação da restrição `UNIQUE` de `users.email` vinda do `INSERT`, sem tradução).

Causa: mesma janela do BUG-QA-I1 (checagem de duplicidade antes do `await hashPassword`, `INSERT` depois).

## Impacto
Só a mensagem de erro: a restrição do banco impede a duplicata. Um duplo clique rápido em "Criar conta" pode mostrar erro genérico.

## Correção
O `INSERT` traduz só a violação UNIQUE de `users.email` para o 409 de sempre; outros erros de banco seguem 500. Em
`first-user`, o segundo pedido recebe 403 (cadastro fechado), que vem antes.

## Ambiente
Vitest (SQLite em memória), Windows 11, Node portátil.
