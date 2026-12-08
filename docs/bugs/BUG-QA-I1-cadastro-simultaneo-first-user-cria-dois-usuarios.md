# BUG — Dois cadastros simultâneos em modo `first-user` criam dois usuários

- **Severidade:** média
- **Área:** api
- **Tarefa relacionada:** achado do dev-senior na correção do BUG-QA-H1 (visto no código); confirmado pelo QA
- **Status:** corrigido, verificado pelo QA (2026-12-03)

## Passos para reproduzir
1. API com `REGISTRATION=first-user` (padrão) e banco sem usuários.
2. Disparar dois `POST /api/auth/register` ao mesmo tempo, com e-mails diferentes.

Teste: `apps/api/test/qa-i-password-change.test.ts` ("BUG-QA-I1"; era `it.fails`, agora `it`) e
`apps/api/test/register-race.test.ts`.

## Esperado
Um 201 e um 403 ("Cadastro permitido apenas para o primeiro usuário"); `users` com uma linha.

## Obtido
Dois 201 e duas linhas em `users`, cada uma com sessão válida.

Causa (pelo código): `register` confere `COUNT(*) FROM users` e só depois faz `await hashPassword(...)` (scrypt); o `INSERT`
acontece depois da espera, sem nova conferência. Os dois pedidos veem zero usuários.

## Impacto
Quem conhece a URL antes do dono (instância recém-criada) pode abrir uma segunda conta mesmo com cadastro "só o primeiro
usuário". Em instância de uso pessoal, exige corrida e estar no ar sem o dono ter se cadastrado: por isso média.

## Correção
`register` gera o hash antes e reconfere se o cadastro está aberto na mesma transação do `INSERT` e da sessão, sem `await`.
O perdedor recebe o mesmo 403. No Postgres isso não basta: cuidado registrado no PL-006.

## Ambiente
Vitest (SQLite em memória), Windows 11, Node portátil. Sem UI.
