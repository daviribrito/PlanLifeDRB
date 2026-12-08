# BUG — Mapa de calor: tons 1 e 2 (e "não feito") abaixo de 3:1 contra o cartão

- **Severidade:** baixa
- **Área:** web (acessibilidade visual)
- **Tarefa relacionada:** Reformulação visual, etapa 3 (Hábitos, tela)
- **Status:** aberto

## Passos para reproduzir
1. Hábito com meta de minutos (ex.: 30 min) e dias com poucos minutos (5 e 20 min).
2. Medir o contraste de cada célula `.hd` contra o fundo do cartão (cor da célula composta sobre o fundo, fórmula WCAG).

## Esperado
WCAG 1.4.11 (componentes gráficos que transmitem informação): ≥ 3:1 contra o fundo adjacente, ou outra pista além da
cor. O spec §12 diz "cor nunca é a única pista".

## Obtido (Leitura, cor índigo; as 4 paletas dão o mesmo, porque o tom vem da cor do hábito)
| Tema | tom 1 | tom 2 | tom 3 | tom 4 | não feito |
|---|---|---|---|---|---|
| Escuro | 1,69 | 2,29 | 3,19 | 3,93 | 1,21 |
| Claro | 1,64 | 2,26 | 3,31 | 4,21 | 1,15 |

Um dia feito com poucos minutos (tom 1) e um dia não feito diferem só por cor, com pouca diferença. Pelo teclado a leitura
diz o estado de cada dia (ok), mas o mapa do cartão não tem tabela `sr-only` nem pista visual além da cor.

## Sugestão
Subir o tom 1 para ≥ 3:1 contra o cartão (e afinar 2–4 a partir dele), ou dar ao "não feito" um traço/contorno
que o diferencie de "feito com poucos minutos".

## Ambiente
Instância isolada, 1440 px, temas claro e escuro × Mono/Pastel/Ocean/Sage, 04/12/2026. Medição por script no navegador
(texto novo da tela: nenhuma falha de 4,5:1 nas 8 combinações, fora as dicas "Como é calculado" ocultas).
