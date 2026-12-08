# BUG — Ajustes monta a seção "Assistente de IA" durante o carregamento das flags (flash + chamadas à API) com `assistente_ia` desligada

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** Ajustes oculta "Assistente de IA" com `assistente_ia` desligada (QA do dev-junior)
- **Status:** verificado pelo QA (2026-12-01) — `Settings.tsx` só monta a seção com `useFlag('assistente_ia') === true`; enquanto as flags carregam, a seção e o trecho do subtítulo ficam de fora.
  - Evidência (instância isolada, `/api/version` atrasado 2,5 s): flag off, 5 recargas, 0 requisições a `/api/ai/*` (log do proxy) e subtítulo curto o tempo todo; flag on, seção só aos ~2,98 s (após `/api/version`), `/api/ai/providers` e `/api/ai/settings` disparados depois (~2,95 s), config salva intacta; `/api/version` 503 → seção aparece pelo padrão do canal. API 198 + web 58 testes, typecheck (api/web) e build:web ok.

## Passos para reproduzir
1. Subir API com `FEATURE_FLAGS=assistente_ia=off` e o front (instância isolada).
2. Logado, abrir `/config` com recarga completa (F5 / navegação direta).
3. Em `performance.getEntriesByType('resource')` ver as requisições feitas.

## Esperado
Com a flag desligada o componente `AiSection` nunca é montado ("não monta o componente"): nenhuma chamada a `/api/ai/providers` e `/api/ai/settings`, e o subtítulo nunca cita o assistente.

## Obtido
`useFlag` devolve `undefined` enquanto `/api/version` carrega, e `Settings.tsx` só esconde com `=== false`. Resultado: na recarga, `AiSection` monta antes da resposta de `/api/version` (`/api/ai/providers` e `/api/ai/settings` disparados ~2 ms depois de `/api/version`, antes da flag chegar), e a seção e o subtítulo "…assistente de IA…" aparecem por um instante e depois somem (pisca). Dados salvos não são afetados.

## Sugestão
Tratar `undefined` como "ainda carregando": renderizar a seção só com `useFlag(...) === true` (ou um esqueleto), como o guia já faz ao esperar o estado das flags.

## Ambiente
Desktop, Chromium do app, tema claro/escuro; API 0.1.1 em instância isolada.
