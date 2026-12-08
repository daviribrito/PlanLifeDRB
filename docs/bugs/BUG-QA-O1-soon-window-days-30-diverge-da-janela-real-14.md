# BUG — `SOON_WINDOW_DAYS` exportado vale 30, mas o JSDoc e a UI usam 14

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** etapa 5 — Cofre (reformulação visual "Vidro calmo")
- **Status:** verificado pelo QA (2026-12-07)
- **Correção (etapa 7):** `SOON_WINDOW_DAYS = 14` em `apps/web/src/lib/vault-calc.ts`, alinhado com a API e o JSDoc.

## Passos para reproduzir
1. Abrir `apps/web/src/lib/vault-calc.ts`.
2. Verificar linha 11: `export const SOON_WINDOW_DAYS = 30;`
3. Ler o JSDoc acima da constante: *"A tela usa a mesma janela da API (14) para concordar com o filtro 'Vencendo'."*
4. Verificar `apps/web/src/pages/Vault.tsx`, linha 25: `const SOON_DAYS = 14;`
5. Verificar a API em `apps/api/src/routes/vault.ts`: `EXPIRING_WINDOW_DAYS = 14`.

## Esperado
`SOON_WINDOW_DAYS` exportado deve valer `14`, alinhado com:
- a constante interna da UI (`SOON_DAYS = 14` em Vault.tsx);
- a janela da API (`EXPIRING_WINDOW_DAYS = 14`);
- o próprio JSDoc da constante.

## Obtido
`SOON_WINDOW_DAYS = 30` é exportado, criando contradição entre:
- o valor da constante (30 dias);
- o JSDoc que documenta 14 dias;
- o valor efetivamente usado pela UI e pela API (14 dias).

Consequência: qualquer consumidor externo que importe `SOON_WINDOW_DAYS` para calcular status receberá uma janela errada (30 em vez de 14), gerando pílulas "Vencendo" ausentes para entradas que a API já considera vencendo.

Os 24 testes de `vault-calc.test.ts` usam `SOON_WINDOW_DAYS=30` como padrão e um teste isolado valida 14 dias explicitamente, o que mascara o defeito na suíte automática.

## Ambiente
Detectado por análise estática de código durante QA da etapa 5.
Não depende de tema, viewport ou navegador.
