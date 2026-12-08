# BUG — Suíte da API estoura o timeout de 5 s sob carga (scrypt real em paralelo)

- **Severidade:** baixa (só a suíte; nenhum efeito em produção)
- **Área:** api (testes)
- **Tarefa relacionada:** PL-036 (`vault-setup-limit.test.ts`), BUG-QA-H1 (`password-change.test.ts`)
- **Status:** mitigado pelo QA (`testTimeout`/`hookTimeout` de 60 s em `apps/api/vitest.config.ts`); dev-senior confirma

## Passos para reproduzir
1. `npm test -w apps/api` em máquina com 8 threads e outros processos Node ativos, antes da mudança de config.

## Esperado
Suíte verde, como em cada arquivo rodado sozinho.

## Obtido
Falha de `TestTimeoutError: Test timed out in 5000ms` em 4 de 4 execuções completas (1 a 4 testes por rodada, sempre
nos testes com muitos scrypt de N=2^15): `vault-setup-limit.test.ts` ("uso legítimo… refazer 8 vezes",
"coincidir conta e não zera", "repetir a pendente entre os palpites") e `password-change.test.ts`
("corpo inválido não conta; trocar a senha zera o contador…"). Isoladas, passam (o mais lento leva ~3,4 s).
Os testes novos do QA (22 testes de scrypt) aumentaram a carga e pioraram o quadro.

## Correção aplicada
`testTimeout: 60_000` e `hookTimeout: 60_000` em `apps/api/vitest.config.ts` (não é código de produção). Depois: 337/337
verdes em 3 execuções seguidas. Sugestão ao dev-senior: manter, ou baixar o custo dos testes com `kdf` mais leve injetável.

## Ambiente
Windows 11, Node portátil 26, vitest 5.1.2 (`pool: forks`), i5-1135G7 (8 threads), API e Vite do usuário rodando ao mesmo tempo.
