# BUG — Guia usa "revelar" mas o botão se chama "Mostrar senha"; guia/versão não respeitam a flag assistente_ia

- **Severidade:** baixa
- **Área:** web (conteúdo: docs/produto/guia.md e version.md)
- **Tarefa relacionada:** PL-025 / PL-024
- **Status:** VERIFICADO — verificado pelo QA em 2026-12-01: rótulos "Mostrar senha"/"Ocultar senha"/"Copiar senha" batem com Vault.tsx; /guide com assistente_ia desligada sem nenhum trecho do assistente (21 FAQs, Atalhos íntegros, âncoras ok, busca "assistente" vazia); ligada mostra tudo (25 FAQs). (histórico: corrigido pelo dev-senior, aguardando QA (dev-senior, 2026-12-01: rótulos "Mostrar senha"/"Copiar senha"; trechos do assistente em `<!-- flag: assistente_ia -->`, alternativas em `<!-- flag: !assistente_ia -->`; /guide espera as flags. O item "Assistente de IA" em Ajustes ficou no guia porque a tela de Ajustes ainda mostra a seção com a flag desligada. /version não foi filtrada: é a documentação técnica e a tabela já mostra "Desligada"))

## Passos para reproduzir
1. FAQ/guia do Cofre: "use **copiar** ou **revelar**". Na tela do Cofre os botões são ícone de olho com aria-label "Mostrar senha" / "Ocultar senha" e "Copiar senha".
2. Subir a API com FEATURE_FLAGS=assistente_ia=off e abrir /guide.

## Esperado
1. Rótulo igual ao da interface (ou descrever o ícone de olho).
2. Com o assistente desligado, o guia não manda "tocar no botão colorido / Ctrl+K" nem tem seção do assistente (o conteúdo já suporta `<!-- flag: chave -->`, usado só para inicio_layout_personalizavel).

## Obtido
1. Termo "revelar" não existe na UI.
2. Seção "Assistente de IA", atalho Ctrl+K, e FAQs do assistente continuam visíveis com a flag desligada (e a tabela da /version mostra "Desligada", coerente).

## Ambiente
Desktop 1280, instância isolada, assistente_ia=off.
