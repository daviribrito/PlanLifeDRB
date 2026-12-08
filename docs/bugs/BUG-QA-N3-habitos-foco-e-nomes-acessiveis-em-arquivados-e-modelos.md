# BUG — Hábitos: foco se perde ao arquivar/restaurar, "Restaurar" sem nome do hábito, foco inicial no último modelo

- **Severidade:** baixa
- **Área:** web (acessibilidade)
- **Tarefa relacionada:** Reformulação visual, etapa 3 (Hábitos, tela)
- **Status:** aberto

## Passos para reproduzir
1. Editar um hábito → **Arquivar**. Depois, em **Ver arquivados**, clicar **Restaurar**.
2. Com dois ou mais arquivados, navegar com leitor de tela pelos botões da lista.
3. Clicar **Adicionar hábito** (primeira abertura, modelos ainda carregando).

## Esperado
1. Foco vai para um ponto previsível (ex.: o título "Seus hábitos", o cartão restaurado ou o botão "Ver arquivados").
2. Cada botão diz de qual hábito é: "Restaurar Hábito antigo" (como já faz "Excluir Hábito antigo").
3. Foco inicial no primeiro modelo (spec §12: "foco inicial no primeiro campo").

## Obtido
1. Depois de arquivar e de restaurar, `document.activeElement` fica em `body` (a folha fecha e o gatilho some).
2. Todos os botões se chamam só "Restaurar".
3. O foco cai em "Personalizado", o último item: na montagem da folha só ele existe (os modelos são esqueleto), e a folha
   foca o primeiro focável naquele momento. Mesmo padrão do BUG-QA-L4.

## Sugestão
1. Mover o foco explicitamente após arquivar/restaurar.
2. `aria-label={\`Restaurar ${h.name}\`}`.
3. Focar o primeiro modelo quando `templates.data` chegar (ou focar o título da folha na abertura).

## Ambiente
Instância isolada, tema escuro, paleta Mono, 1440 px, 04/12/2026.
