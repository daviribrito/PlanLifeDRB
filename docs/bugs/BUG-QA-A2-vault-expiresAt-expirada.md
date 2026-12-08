# BUG — VaultSessionStore.expiresAt devolve data já vencida (handoff dizia "null")

- **Severidade:** baixa
- **Área:** api
- **Tarefa relacionada:** refatoração de desempenho (dev-senior)
- **Status:** aberto

## Passos para reproduzir
1. `store.create('u1', dek)`; avançar o relógio além do TTL, sem `touch`/`create` depois.
2. `store.expiresAt(token)`.

## Esperado
`null` (como o handoff declarou) ou, no mínimo, comportamento documentado.

## Obtido
Devolve o ISO já vencido. Só vira `null` depois de um `touch()` do dono ou de um `create()` varrer. Em `vault.service.status()` o `touch` roda antes (só se há `cfg`), então na prática é raro; sem impacto de segurança (DEK continua inacessível: `touch`/`isUnlocked` checam a expiração).
Teste: `apps/api/test/perf-equivalence-edge.test.ts` (VaultSessionStore: bordas).

## Ambiente
API, vitest.
