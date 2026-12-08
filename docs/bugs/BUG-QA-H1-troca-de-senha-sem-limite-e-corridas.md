# BUG — Troca da senha de login sem limite de tentativas e com corridas durante a troca

- **Severidade:** alta
- **Área:** api (e botão em Ajustes)
- **Tarefa relacionada:** sequência do BUG-QA-G1
- **Status:** fechado (verificado pelo QA em 2026-12-03: suíte independente com scrypt real em `apps/api/test/qa-i-password-change.test.ts` e navegador isolado; limite 5/15 min, rajadas paralelas, corridas com login, troca e reset, 400 sem deslogar, 429 em Ajustes e no login)

## Passos para reproduzir
1. Com uma sessão válida, enviar 6 ou mais `POST /api/auth/password` com a senha atual errada.
2. Segurar um login com a senha antiga no fim do scrypt, concluir a troca e soltar o login.
3. Duas trocas simultâneas, de sessões diferentes, com a mesma senha atual.
4. Segurar um `POST /api/vault/reset` com a senha antiga, concluir a troca e soltar o reset (com e sem Cofre).

Testes: `apps/api/test/password-change.test.ts` (antes da correção, 12 dos 13 falhavam).

## Esperado
Até 5 palpites em 15 minutos, depois 429. Trocada a senha, nada que conferiu a antiga continua valendo.

## Obtido
- Palpites ilimitados na senha atual.
- O login abria sessão depois da troca (200); as duas trocas respondiam 204; o reset era aceito com a senha antiga.
- **Não reproduziu:** login concluído enquanto o hash novo é gerado. A transação da troca já revogava essa sessão (teste mantido).

## Impacto
Uma sessão roubada permitia adivinhar a senha de login, e quem tinha a senha antiga podia manter acesso após a troca.

## Correção
- A troca usa o limite do login: mesmo contador por e-mail, mesmas 5 vagas simultâneas, mesma reavaliação após o scrypt.
  Contador único porque um separado daria 5 palpites extras a cada 15 min. Custo aceito: erros na troca bloqueiam o login
  (e vice-versa) até 15 min; quem só sabe o e-mail já conseguia bloquear o login.
- O reset com Cofre configurado segue no contador do Cofre (ADR 0006 §1), que também bloqueia.
- `settlePasswordCheck` (login e troca) relê o hash na mesma parte síncrona que aceita a senha e, no login, cria a sessão.
  O `UPDATE` da troca só vale se o hash conferido ainda for o atual. O verificador do reset relê o hash após o scrypt.
- Contrato mantido: senha atual errada é 400 `BAD_REQUEST` (não 401, não desloga); excesso é 429 `TOO_MANY_REQUESTS`.
  Só o texto do 429 mudou, para servir às três rotas.
- Em Ajustes, "Trocar senha" fica desabilitado durante o envio.

## Ambiente
Testes vitest (SQLite em memória) e navegador com API e Vite temporários isolados, Windows 11, Node portátil.