# BUG — Sair da página durante "Gerando…" ou "Verificar" perde os códigos de recuperação

- **Severidade:** média
- **Área:** web
- **Tarefa relacionada:** PL-028, sequência do BUG-QA-F1
- **Status:** fechado (verificado pelo QA em 2026-12-03 no navegador, resposta atrasada: Voltar e links perguntam em "Verificar" e "Gerando…", resposta no meio de uma saída recusada mantém a guarda, falha e sessão expirada soltam; diálogo `confirm` nativo não exercitado)

## Passos para reproduzir
1. Gerar novos códigos (Cofre ou Ajustes) ou confirmar a configuração do Cofre com a rede lenta.
2. Antes da resposta, usar o Voltar do navegador ou um link.

## Esperado
Pedir confirmação desde o início do envio até "Guardei"; soltar se o envio falhar.

## Obtido
A página saía sem perguntar; o servidor já tinha trocado os códigos. A guarda só ligava em `RecoveryCodes`, depois da
resposta. Pela leitura do código, um status relido durante o "Verificar" também trocava a configuração pela tela trancada.

## Impacto
Perda silenciosa do segundo fator de reserva.

## Correção
- A guarda passou para `RegenerateCodesSheet` e `VaultSetup`; `codesLeaveText` escolhe o texto do momento.
- `useLeaveGuard` não é religada quando só o texto muda: a resposta pode chegar no meio de uma volta recusada.
- A página do Cofre fica na configuração desde o envio (`finishingSetup`) e se solta na falha.
- `leave-guard.ts` e `main.tsx` não mudaram: a guarda continua instalada antes do roteador (BUG-QA-F1).

Testes: `apps/web/src/lib/useLeaveGuard.test.ts`.

## Ambiente
Painel de navegador embutido, API e Vite temporários isolados, Windows 11. `window.confirm` substituído por um registro das
perguntas; o diálogo nativo não foi exercitado nesta correção. Saída por `history.back()` e cliques disparados por script.