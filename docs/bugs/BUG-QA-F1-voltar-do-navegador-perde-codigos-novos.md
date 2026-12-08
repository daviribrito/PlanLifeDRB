# BUG — Botão Voltar do navegador fecha a folha e perde os 8 códigos novos ainda não confirmados

- **Severidade:** média (não bloqueia o PL-028; recomendado corrigir antes do corte 0.2.0)
- **Área:** web
- **Tarefa relacionada:** PL-028 (spec `docs/design/cofre-reset-e-codigos.md` §6, "Regras de uma vez só")
- **Status:** fechado (verificado pelo QA em 2026-12-02 no navegador: setup e regeneração em Ajustes e no Cofre; recusar mantém códigos e histórico, confirmar navega, depois de "Guardei", Sair e sessão expirada não perguntam; confirm nativo real só pôde ser testado no caminho Cancelar)

## Passos para reproduzir
1. Abrir o app, ir para **Início** e tocar em **Cofre** no dock (navegação dentro do app, de modo que o histórico tenha uma entrada anterior).
2. Com o Cofre aberto, **Gerar novos** → palavra mestre + código do app → **Gerar novos códigos**. Os 8 códigos aparecem; **não** marcar "Guardei".
3. Acionar o **Voltar** do navegador (ou o gesto de voltar no celular).

## Esperado
Os códigos só somem depois de "Guardei" (spec §6: sem X, sem Esc, sem clique no scrim, `beforeunload` ao sair). O Voltar não deveria destruí-los em silêncio.

## Obtido
O app volta para `/` e a folha com os códigos é desmontada, sem confirmação. Os 8 códigos antigos já foram invalidados no servidor e os novos nunca foram vistos. Ao voltar ao Cofre, o contador mostra "Códigos de recuperação · 8 de 8 disponíveis" (falsa segurança: o usuário não conhece nenhum). Esc, X e scrim estão corretamente bloqueados; o `beforeunload` cobre recarregar/fechar a aba, mas não cobre navegação interna do roteador (o Voltar não descarrega a página).

## Impacto
Perda do segundo fator de reserva sem aviso. Não há perda de senhas e é recuperável: com o Cofre aberto e o app autenticador, basta gerar novos códigos de novo (o servidor aceita; o aviso `vault_security` registra). Se o usuário só perceber depois de perder o celular, a única saída é apagar o Cofre. O passo 3 do setup usa o mesmo componente; o Voltar nele não foi testado. Risco real em celular (gesto de voltar). Avaliação: média, porque exige uma ação deliberada e tem recuperação simples, mas a falha é silenciosa e o contador reforça a falsa impressão.

## Sugestão (não aplicada pelo QA)
Enquanto houver códigos não confirmados na tela, interceptar a navegação do roteador (por exemplo `useBlocker` do React Router, ou empurrar uma entrada de histórico ao abrir os códigos e reabrir/confirmar no `popstate`) e pedir confirmação; manter o `beforeunload` para recarregar/fechar.

## Ambiente
API e Vite temporários isolados (portas próprias, banco temporário, usuário de teste), Windows 11, painel de navegador embutido, tema escuro desktop. Reproduzido uma vez; comportamento confirmado pela leitura do código (nenhum bloqueio de roteador em `RecoveryCodes`/`RegenerateCodesSheet`).
