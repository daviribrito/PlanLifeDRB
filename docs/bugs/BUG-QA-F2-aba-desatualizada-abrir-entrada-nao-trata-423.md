# BUG — Aba desatualizada: abrir uma senha depois do reset em outra aba abre a folha vazia em vez de ir para a configuração

- **Severidade:** baixa
- **Área:** web
- **Tarefa relacionada:** PL-028 (critério "Outra aba com o Cofre aberto: após o reset, a próxima ação recebe 423 e a tela vai para trancado/configuração sem erro genérico"; spec §4.7)
- **Status:** fechado (verificado pelo QA em 2026-12-02 com duas abas reais: Cofre trancado em uma e apagado em outra mostram o aviso certo na aba desatualizada, sem folha vazia)

## Passos para reproduzir
1. Aba A: Cofre aberto com 3 senhas listadas (não recarregar depois).
2. Aba B (mesmo usuário): **Ajustes → Cofre de senhas → Apagar Cofre e começar de novo**, concluir o reset.
3. Aba A: clicar em uma senha da lista (ela já estava em cache).

## Esperado
A próxima ação na aba A recebe 423, o app consulta o status e leva à configuração com "Este Cofre foi apagado em outra aba ou aparelho."

## Obtido
A folha de edição abre (título vindo do cache da lista, campos vazios, "Senha atual" mascarada) e a tela continua em "Destrancado · tranca sozinho em ...". O `GET /vault/entries/:id` responde 423 (visto na rede) mas `EntrySheet` não trata o erro da consulta de detalhe (só trata 423 em revelar, copiar e salvar). Só ao clicar em **Mostrar senha** (ou Copiar/Salvar) o app mostra o toast correto e vai para a configuração. Nenhum dado vaza (o servidor respondeu 423) e não há erro genérico, mas o usuário vê uma folha de uma senha que já não existe.

## Impacto
Cosmético/confuso, só na janela entre o reset em outra aba e a primeira ação "de escrita/revelar". Em condições normais a aba também se corrige ao refocar (refetch da lista), o que não ocorreu no painel de teste por não disparar o evento de foco.

## Sugestão (não aplicada pelo QA)
Em `EntrySheet`, tratar `detail.error` com status 423 como os demais (`onClose(); onLocked()`).

## Ambiente
API e Vite temporários isolados, Windows 11, painel de navegador embutido com duas abas, tema escuro desktop.
