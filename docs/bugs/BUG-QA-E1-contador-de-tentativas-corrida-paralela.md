# BUG — Contador de tentativas do Cofre contornável por requisições paralelas (e um erro em voo apaga o bloqueio)

- **Severidade:** média (não bloqueia o PL-027: o `unlock` já tinha o mesmo defeito; a regeneração o herda e o reset tem uma variante)
- **Área:** api
- **Tarefa relacionada:** PL-027 (ADR 0006 §1–§2); defeito de origem pré-existente no `unlock`
- **Status:** verificado (QA, 2026-12-02) — contagem atômica no SQL sem regravar bloqueio vigente; bloqueio reavaliado depois do scrypt em unlock, recovery-codes e reset. Testes: `apps/api/test/vault-lock-race.test.ts`. Probe repetido em API real isolada: 5 pedidos paralelos errados em cada uma das três rotas contaram 5 (attemptsLeft 4,3,2,1,0), gravaram `lockedUntil` e o seguinte deu 423; lote misto de 12 pedidos (4 unlock + 4 recovery-codes + 4 reset) terminou com 5 respostas 401 e 7 respostas 423 e bloqueio mantido; credencial certa durante o bloqueio continua 423.

## Passos para reproduzir
1. API temporária isolada, usuário com Cofre configurado e aberto (token do Cofre válido).
2. Disparar 5 requisições **simultâneas** com credencial errada para cada rota abaixo (`Promise.all`):
   - `POST /vault/recovery-codes` com palavra mestre errada;
   - `POST /vault/reset` com senha de login errada;
   - `POST /vault/unlock` com palavra mestre errada (pré-existente).
3. Consultar `GET /vault/status`.

## Esperado
Cada tentativa errada conta 1 no contador compartilhado; ao chegar a `VAULT_MAX_ATTEMPTS` (5) o Cofre bloqueia (`locked_until`) e permanece bloqueado.

## Obtido
- `recovery-codes`: as 5 respostas vieram `401 attemptsLeft=4` (o lote inteiro contou como **1** tentativa; sem bloqueio).
- `unlock`: as 5 respostas vieram com o mesmo `attemptsLeft` (idem).
- `reset`: a leitura é refeita depois do `await`, então conta certo, mas a resposta que termina por último (já em voo antes do bloqueio) regrava `failed_attempts=1, locked_until=NULL` e **apaga o bloqueio** recém-gravado (`status.lockedUntil` voltou `null` após o lote; uma resposta chegou a mostrar `attemptsLeft=0`).

Causa: `registerFailure()` calcula `failed_attempts + 1` a partir de um `cfg` lido **antes** do `await` do scrypt (`unwrap`/verificador) e sempre grava `locked_until` (inclusive `NULL`). Em `regenerateRecoveryCodes` e `unlock` o `cfg` é antigo; em `reset` é relido, mas sem rechecar o bloqueio.

## Impacto
Quem tem um token de login (reset) ou do Cofre (regeneração) consegue adivinhar a credencial em lotes paralelos sem esgotar o limite de 5. Para o `unlock`, é o mesmo furo contra a palavra mestre. O reset só apaga dados (não revela nada), mas o limite que o ADR promete fica fraco.

## Sugestão (não aplicada pelo QA)
Tornar a contagem atômica no SQL: `UPDATE vault_config SET failed_attempts = failed_attempts + 1 WHERE user_id = ? RETURNING failed_attempts, locked_until`, decidir o bloqueio sobre o valor devolvido e nunca sobrescrever um `locked_until` ainda futuro com `NULL`. Teste com `Promise.all` de 5 tentativas erradas esperando `locked_until` preenchido e 423 na seguinte.

## Ambiente
API temporária em porta própria (Node portátil, banco SQLite temporário), Windows 11, via HTTP. Sem UI.
