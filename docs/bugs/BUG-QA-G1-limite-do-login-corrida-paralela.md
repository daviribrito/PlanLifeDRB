# BUG — Limite de tentativas do login contornável por requisições paralelas (e um acerto em voo zera o bloqueio)

- **Severidade:** média
- **Área:** api
- **Tarefa relacionada:** achado do dev-senior na correção do BUG-QA-E1 (PL-027); o login já tinha o defeito
- **Status:** fechado (verificado pelo QA em 2026-12-02 por HTTP contra API isolada: lotes de 14 palpites erram no máximo 5 vezes, o resto recebe 429; acerto durante o bloqueio recebe 429; contador em voo liberado após lotes, abortos e erros)

## Passos para reproduzir
1. Usuário cadastrado, contador de tentativas zerado.
2. Disparar 12 `POST /api/auth/login` **simultâneos** com senha errada (`Promise.all`).
3. Variante: com 4 falhas anteriores, disparar 5 erradas juntas.
4. Variante: um login com a senha certa termina o scrypt, mas só segue depois de 5 falhas de outros pedidos.

Testes: `apps/api/test/login-race.test.ts` (antes da correção, 8 dos 10 falhavam).

## Esperado
No máximo 5 palpites avaliados por e-mail a cada 15 minutos; os demais recebem 429 `TOO_MANY_REQUESTS`. Um pedido em voo não passa por um bloqueio atingido enquanto esperava nem o zera.

## Obtido
- Os 12 palpites foram avaliados (12 respostas 401); com 4 falhas anteriores, os 5 do lote também.
- O acerto em voo respondeu 200, abriu sessão e zerou o contador.
- O mesmo valia com as falhas vindas do reset sem Cofre, que usa o mesmo limite.

Causa: toda falha era contada, mas `assertLoginAllowed` só rodava antes do `await` do scrypt.

## Impacto
Quem envia em lote testa mais senhas de login do que o limite promete.

## Correção
- `login()` reavalia o limite depois do scrypt, com a senha certa ou errada e com o e-mail existente ou não (mesma resposta), antes de contar, zerar ou abrir sessão. Não há `await` entre conferir e gravar.
- No máximo 5 verificações simultâneas por e-mail; a excedente recebe o mesmo 429 sem rodar o scrypt e não conta como falha.
- Limites (5 em 15 min) e contrato inalterados. O reset sem Cofre já reavaliava depois da espera (BUG-QA-E1); agora há teste cruzado login × reset.

## Ambiente
Testes vitest (SQLite em memória, relógio falso), Windows 11, Node portátil. Sem UI.
