<!--
  Conteúdo da página /guide (atrás do login). Importado no build.
  Convenções para quem implementa:
  - Headings são estáveis: gere âncoras a partir do texto (slug) ou use o comentário "anchor:" logo abaixo
    de cada "##". Não renomeie headings sem atualizar links internos.
  - "## Perguntas frequentes": cada "###" é um item do acordeão (pergunta = heading, resposta = conteúdo até o próximo "###").
  - "<!-- anim: ... -->" = sugestão de animação/ilustração naquele ponto.
  - "<!-- flag: chave -->" ... "<!-- /flag -->" = trecho que só aparece quando a feature flag está ligada;
    "<!-- flag: !chave -->" ... "<!-- /flag -->" = trecho que só aparece quando ela está desligada.
    O marcador pode ficar sozinho numa linha (inclusive entre linhas de tabela ou de lista) ou no meio do texto.
    Tudo que fala do assistente fica dentro de "flag: assistente_ia".
  - Rótulos de botões entre aspas devem bater com a interface; se a interface mudar, ajuste aqui.
-->

# Guia de uso

O PlanLifeDRB junta sua agenda, seus hábitos, suas finanças e suas senhas num lugar só<!-- flag: assistente_ia -->, com um assistente
que organiza tudo para você a partir de uma conversa<!-- /flag -->. Este guia mostra como fazer cada coisa e responde às
dúvidas mais comuns.

<!-- anim: ilustração de abertura com os cinco ícones do dock entrando em sequência -->

## Primeiros passos
<!-- anchor: primeiros-passos -->

**Entrar**

1. Abra o PlanLifeDRB e informe seu e-mail e sua senha.
2. Na primeira vez, crie a conta e confirme pelo link que chega no seu e-mail.

**Navegar**

- **No computador**: aparece um menu por vez, e você escolhe qual em **Ajustes → Aparência → Menu**.
  - **Lateral** (padrão): a barra escura à esquerda (o *dock*) leva a **Início**, **Rotina**, **Hábitos**,
    **Finanças**, **Cofre**, **Avisos** e **Ajustes**; passe o mouse sobre um ícone para ver o nome. Um ponto ao lado
    do sino indica avisos não lidos.
  - **Superior**: as **abas** no topo levam às mesmas áreas; em telas menores aparecem três abas e o resto fica em
    **Mais**. O número numa aba mostra o que está pendente (hábitos que faltam hoje, senhas para trocar). O sino de
    **Avisos** e o botão de tema ficam ao lado do círculo com suas iniciais.
- **No celular**: a barra escura no rodapé tem **Início**, **Rotina**, **Hábitos**, **Finanças** e **Mais**. Em
  **Mais** ficam **Cofre**, **Avisos** (com o número de não lidos), **Ajustes**, **Guia de uso**, **Versão do sistema**
  e a troca de tema.
<!-- flag: assistente_ia -->
O botão redondo no canto inferior direito abre o **Assistente**.
<!-- /flag -->

As confirmações (por exemplo, "Salvo") aparecem numa pílula escura no rodapé da tela.

<!-- anim: dock — destacar cada item ao passar o mouse, com o rótulo aparecendo -->

**Primeira configuração recomendada**

1. Em **Ajustes → Perfil**, confira seu nome e seu **fuso horário** (ele define o que é "hoje" e a hora dos avisos).
<!-- flag: assistente_ia -->
2. Em **Ajustes → Assistente de IA**, conecte uma IA (veja [Assistente de IA](#assistente-de-ia)).
<!-- /flag -->
3. Em **Hábitos**, escolha dois ou três hábitos dos modelos prontos.
4. Em **Cofre**, configure sua palavra mestre se quiser guardar senhas.

## Atalhos
<!-- anchor: atalhos -->

| Atalho | O que faz |
|---|---|
<!-- flag: assistente_ia -->
| **Ctrl + K** (Windows) / **⌘ + K** (Mac) | Abre e fecha o Assistente, de qualquer tela. |
| **Esc** | Fecha o Assistente ou a janela aberta. |
| **Enter** | Envia a mensagem ao Assistente. |
| **Shift + Enter** | Quebra a linha na mensagem, sem enviar. |
<!-- /flag -->
<!-- flag: !assistente_ia -->
| **Esc** | Fecha a janela aberta. |
<!-- /flag -->
| **Clique duplo** na grade da Rotina | Cria um evento naquele dia e horário. |
| **Clique** num dia (visão Mês) | Abre aquele dia na visão Dia. |
| **Setas**, **Home**, **End** na grade da Rotina | Andam entre os itens; **Enter** abre o item em foco. |
| **Tab** logo ao abrir uma tela | Mostra **Pular para o conteúdo**, que leva direto à página. |
| **Esc** no modo foco do Caderno Preto | Sai do modo foco. |

<!-- flag: assistente_ia -->
<!-- anim: teclas Ctrl/⌘ + K "pressionando" e o painel do assistente subindo -->
<!-- /flag -->

## Início
<!-- anchor: inicio -->

O Início é o resumo do seu dia. Ele se atualiza sozinho a cada minuto.

Ao lado do título, uma pílula mostra o que está acontecendo agora: o próximo compromisso de hoje, quantos hábitos
você já fez ou "Tudo em dia hoje".

**Números do dia** (os quatro cartões coloridos do topo). Toque no **i** de cada um para ver como é calculado.

- **Agenda de hoje**: itens na agenda hoje, comparado com ontem, e quantos você concluiu.
- **Hábitos na semana**: quanto da meta semanal de hábitos você já cumpriu, comparado com o ritmo esperado até
  hoje, contando só os dias programados de cada hábito (um hábito de segunda a sexta espera 2 de 5 na terça).
- **Saldo do mês**: entradas menos saídas lançadas no mês (inclusive as com data mais adiante no mês), comparado com
  o mês anterior.
- **Gastos do mês**: total de saídas lançadas no mês (mesma regra), comparado com o mês anterior, e a categoria em que
  você mais gastou.

A comparação só aparece quando há com o que comparar. Ela não aparece se ontem não teve compromissos, se você ainda
não tem hábitos com meta ou se o mês anterior não teve lançamentos (ou saídas, no caso dos gastos).

Cartões:

- **Índice do dia**: um medidor de 0 a 100 com quanto do dia já foi cumprido (hábitos de hoje e itens da agenda
  que se marcam como concluídos).
- **Saldo mensal**: barras com o saldo dos últimos 12 meses e a linha da média. Passe o mouse, toque ou use as
  setas do teclado para ver o valor de cada mês.
- **Gastos por categoria**: as categorias em que você mais gastou no mês. Toque numa categoria da legenda para
  destacá-la.
- **Ritmo da agenda**: em que dias e períodos (madrugada, manhã, tarde, noite) sua agenda costuma ficar cheia nas
  últimas 4 semanas. Quanto mais escuro, mais itens.
- **Hoje**: o próximo compromisso em destaque (com contagem regressiva) e a linha do tempo do dia. Itens já
  passados ficam apagados; tarefas, estudos e treinos têm um círculo para marcar como concluídos.
- **Importantes nos próximos dias**: eventos que você marcou como importantes.
- **Hábitos de hoje**: marque com um toque; a chama mostra sua sequência.
- **Meta da semana**: três anéis — Total, Hábitos e Agenda recorrente — e a porcentagem de cada item
  (veja [como a porcentagem é calculada](#como-funciona-a-meta-semanal-em-porcentagem)).
- **Finanças**: saldo total, entradas e saídas do mês, reserva de emergência e metas.
- **Planos de estudo** e **Cofre de senhas**: andamento dos planos (inclusive os que ainda vão começar) e situação
  das suas senhas.
- Uma faixa de alerta aparece no topo quando há senha vencida ou orçamento estourado; toque em **Resolver**.

**Como fazer**

- Trocar entre tema claro e escuro rapidamente: botão de sol/lua no fim do dock, ou ao lado das suas iniciais com o
  menu superior (no celular, em **Mais**).
- Ir para seus ajustes: toque no círculo com suas iniciais, no canto superior direito.

<!-- anim: anéis da meta da semana preenchendo ao carregar -->

<!-- flag: inicio_layout_personalizavel -->
### Personalizar o Início

Você pode organizar os cartões do Início do seu jeito, e o arranjo fica **salvo na sua conta**: entrando
de outro computador ou celular, o Início aparece igual.

1. No topo do Início, toque em **Editar Início**.
2. **Arraste** um cartão para mudar a ordem.
3. **Redimensione** puxando a alça do canto do cartão ou usando os botões **−** e **+** de largura e de altura:
   cada cartão tem um tamanho mínimo (o menor em que o conteúdo dele cabe sem cortar) e pode crescer até
   4 colunas de largura e 4 linhas de altura. Em telas estreitas (celular)
   os cartões ficam empilhados e só a ordem muda.
4. **Oculte** um cartão pelo botão de olho riscado. Os ocultos aparecem na faixa **Ocultos**, no topo:
   toque no nome de um deles para mostrá-lo de novo.
5. Toque em **Concluir**. As mudanças são salvas sozinhas enquanto você edita; **Concluir** só garante
   que a última foi gravada.

Pelo teclado: com um cartão em foco, as **setas** movem o cartão e **Shift + setas** mudam o tamanho.

Para voltar ao arranjo original, toque em **Restaurar padrão** durante a edição.

Se você já tinha arrumado o Início antes dos cartões **Índice do dia**, **Saldo mensal**, **Ritmo da agenda** e
**Gastos por categoria** existirem, eles começam ocultos e um aviso oferece **Adicionar ao Início** (ou **Agora não**).

<!-- anim: cartão sendo arrastado e outro se acomodando no espaço livre -->
<!-- /flag -->

## Rotina / Agenda
<!-- anchor: rotina -->

Sua agenda em visões **Dia**, **Semana** e **Mês**. As setas avançam e voltam; **Hoje** volta para a data atual.
A linha escura atravessando a grade marca a hora atual, e o dia de hoje aparece com o número destacado.

Ao lado do título, uma pílula mostra o que está acontecendo agora ("Agora: Reunião · até 11:00"), o próximo item de
hoje ("14:00 Dentista · em 2 h") ou "Dia livre hoje". Acima da grade, um resumo do período mostra quantos itens há,
quantas horas estão planejadas e quantas tarefas, estudos e treinos você já concluiu.

Na visão **Dia** (a que abre no celular), uma faixa com os sete dias da semana permite pular de um dia para outro; um
ponto embaixo do dia indica que ele tem itens.

**Pelo teclado**: aperte **Tab** até a grade e use as **setas** para andar entre os itens (para os lados, vai ao dia
seguinte ou anterior que tem itens), **Home**/**End** para o primeiro e o último do dia e **Enter** para abrir. O
primeiro **Tab** de qualquer tela oferece **Pular para o conteúdo**, que vai direto à página sem passar pelo menu.

Tipos de item: **Evento**, **Tarefa**, **Estudo**, **Treino**, **Hábito** e **Lembrete**.

**Criar um evento**

1. Toque em **Novo evento** (ou dê um clique duplo no horário desejado na grade).
2. Preencha título, tipo, data e horário (ou marque "dia inteiro").
3. Opcional: **Repetir** (diário, semanal com os dias escolhidos, ou mensal) e até quando; **lembrete**
   (padrão: 15 minutos antes); **importante**; cor; descrição. Abaixo de **Repetir**, uma frase resume a regra
   (por exemplo, "Toda seg, qua e sex · 09:00–10:00, até 31/01/2027").
4. Salve. Se o horário colidir com outro compromisso, o PlanLifeDRB avisa.

**Alterar ou excluir um evento que se repete**

1. Toque na ocorrência.
2. Em **Aplicar alterações em**, escolha **Só esta**, **Desta em diante** ou **Todas**.
3. Salve ou exclua.

**Concluir**: tarefas, estudos e treinos podem ser marcados como feitos ocorrência por ocorrência (na própria
Rotina ou no Início).

**Criar um plano de estudos**

1. Toque em **Plano de estudos**.
2. Cole o roteiro de tópicos (na ordem em que quer estudar), escolha por quanto tempo (dias, semanas ou meses),
   os dias da semana e o horário.
3. Veja a pré-visualização: quantas sessões, até quando, e se há conflitos com sua agenda.
4. Confirme. As sessões entram na agenda, com revisões periódicas, e o plano aparece em **Planos de estudo**, abaixo
   da grade, com o progresso.

**Acompanhar um plano:** toque no plano para abrir o andamento. Lá você vê as sessões atrasadas, as próximas e as
feitas, e marca cada sessão como feita (é a mesma marcação da agenda, então o progresso aparece nos dois lugares e no
Início). Em **Editar** você troca o nome e a descrição; as sessões com o nome antigo passam a usar o novo.

Excluir um plano (lixeira ao lado dele, ou **Excluir plano** dentro dele) pede confirmação, porque remove também todas
as sessões dele da agenda.

<!-- flag: assistente_ia -->
**Perguntas da IA no dia de estudo:** numa sessão de estudo (de um plano ou do tipo Estudo), toque em **Perguntas da
IA**. Ele aparece no evento, nas sessões de hoje e atrasadas do plano e, no Início, no ícone de brilho ao lado da sessão
de hoje. A IA conectada cria 5 perguntas fáceis, 5 médias e 5 difíceis sobre o tema do dia (por exemplo, "Servidor
SQL") e você responde em cada caixa. Em **Corrigir respostas**, ela diz o que ficou certo, parcial ou errado, com uma
frase do que faltou e o gabarito. Para passar: 11 de 15 e pelo menos 3 das 5 difíceis (parcial vale meia).

Depois disso a decisão é sua:
- **Concluir sessão:** marca como feita, tendo passado ou não.
- **Responder de novo as que errei:** revisa e corrige só as que faltaram.
- **Deixar para amanhã:** a sessão fica em aberto e passa para o dia seguinte, com as perguntas e respostas junto;
  o resto do plano segue igual.

As perguntas em andamento ficam salvas neste aparelho até você concluir a sessão.
<!-- /flag -->

<!-- anim: sessões de um plano de estudos "caindo" na grade da semana -->

## Hábitos
<!-- anchor: habitos -->

**Adicionar um hábito**

1. Toque em **Adicionar hábito**.
2. Escolha um modelo pronto (Estudar Inglês, Academia, Desenvolvimento de Software, Leitura, Meditação,
   Beber 2L de água, Dormir antes das 23h, Caminhada, Corrida, Diário, Revisar finanças) ou crie o seu.
3. Defina a frequência:
   - **Todo dia**;
   - **Dias da semana** (ex.: seg, qua e sex);
   - **Vezes por semana** (ex.: 3 vezes, em qualquer dia).
4. Opcional: minutos por dia, horário de lembrete, ícone e cor.

**Marcar como feito**: toque no círculo do cartão (ou no Início). Tocar de novo desmarca. Quando você
completa a meta da semana, o cartão comemora.

**Registrar minutos e nota**: toque no ícone de caderno do cartão (**Registrar**). Escolha o dia (hoje ou um dos
últimos 7), informe os minutos e, se quiser, uma nota de até 500 caracteres. Se o dia já estava marcado, dá para
corrigir ou **Desmarcar o dia**.

**No topo da tela**

- **Hoje**: quantos hábitos de hoje você já fez.
- **Meta da semana**: quanto da meta semanal você cumpriu, comparado com o ritmo esperado, e as últimas 8 semanas.
- **Maior sequência**: o hábito com a sequência atual mais longa.
- **Horário mais comum**: em que parte do dia (madrugada, manhã, tarde ou noite) você mais marca hábitos.

**O que cada número do cartão significa**

- **Dias seguidos** (ou **semanas seguidas**, para hábitos "vezes por semana"): sua sequência atual. O dia de
  hoje ainda não feito **não** quebra a sequência; ela só quebra se um dia programado passar em branco.
- **Recorde**: a maior sequência que você já fez.
- **Em 30 dias**: quanto você cumpriu dos dias programados nos últimos 30 dias.
- **Esta semana**: um ponto por dia (segunda a domingo), feitos / meta da semana e a porcentagem.
- **Mapa de calor**: cada quadradinho é um dia (colunas = semanas, de segunda a domingo). Quanto mais forte a cor,
  mais minutos em relação à sua meta de minutos (sem meta, todo dia feito tem o mesmo tom). Hoje, enquanto não
  for marcado, fica **em aberto**. Passe o mouse (ou use as setas do teclado) para ver a data, os minutos, a hora
  da marcação e a nota.
- **Hábito novo**: nas duas primeiras semanas, o cartão mostra só esses 14 dias, em vez de um mapa quase vazio.

**Detalhe do hábito**: toque no nome do hábito para ver o último ano, as últimas 12 semanas, os horários em que
você costuma marcar e as notas recentes.

**Semana a semana**: uma linha por hábito (e o Total), uma coluna por semana, com a cor mais forte quanto mais da
meta você cumpriu. Escolha 12 semanas, 26 semanas ou 1 ano. A semana atual aparece listrada, porque ainda está em
andamento. Enquanto não houver nenhum check-in no período, a seção avisa "Ainda não há semanas registradas" (ou
"Nenhum check-in nas últimas semanas", se o hábito já é antigo) em vez de mostrar a grade vazia.

**Horários dos check-ins**: um mapa de dia da semana × hora com quando você marca seus hábitos, no seu fuso.
Filtre por hábito e por período (30 dias, 90 dias ou 12 meses). Só entram marcações feitas no próprio dia: as
feitas depois (de um dia que passou) contam no hábito, mas ficam sem horário.

**Editar, arquivar ou excluir**: no detalhe, toque em **Editar**. Arquivar tira o hábito da lista sem apagar o
histórico; em **Ver arquivados**, no fim da tela, você restaura ou exclui de vez.

<!-- anim: mapa de calor acendendo da esquerda para a direita -->

## Finanças
<!-- anchor: financas -->

**Contas**: cadastre suas contas (corrente, poupança, investimento, reserva, dinheiro) com o saldo inicial.
O saldo total soma todas.

**Lançar uma entrada ou saída**

1. Toque em novo lançamento.
2. Escolha **Saída** ou **Entrada**, o valor, a conta, a categoria, a data e uma descrição.
3. Salve. Filtre a lista por **Todos**, **Entradas** ou **Saídas**.

Nos valores, o ponto separa o milhar e a vírgula separa os centavos: **1500**, **1.500** e **1.500,00** são
R$ 1.500,00. Embaixo do campo aparece como o valor vai ser gravado.

**Orçamento por categoria**

1. Defina um limite mensal para uma categoria (ex.: Alimentação).
2. A barra muda de cor ao chegar a 80% do limite e você recebe um aviso quando ele é ultrapassado.
3. No mês seguinte, copie os limites do mês anterior para não refazer tudo.

**Metas**

1. Crie uma meta com valor-alvo e, se quiser, um prazo (ex.: "Notebook novo", "Reserva de 6 meses").
2. Registre **aportes** (e **retiradas**) conforme guarda dinheiro.
3. A meta mostra a porcentagem, quanto falta e quanto guardar por mês para chegar no prazo. Situações:
   **No ritmo**, **Atrasada**, **Prazo vencido**, **Sem prazo**, **Concluída**.

**Reserva de emergência**: o recomendado é guardar **6 meses** dos seus gastos médios (média das saídas dos
últimos 3 meses). Se você tiver uma meta do tipo reserva de emergência, ela é usada como base; senão, contam
as contas do tipo reserva.

**Fluxo de caixa**: gráfico de entradas e saídas dos últimos meses.

**Simulador**: quanto você terá guardando um valor por mês a uma taxa, ou quanto precisa guardar para chegar
a um objetivo. Não grava nada.

<!-- anim: barras do fluxo de caixa subindo; anel da reserva preenchendo -->

## Cofre de Senhas
<!-- anchor: cofre -->

Um lugar protegido para suas senhas, com duas camadas: uma **palavra mestre** que só você sabe e um código do
**app autenticador** no celular (Google Authenticator, Microsoft Authenticator, Authy ou similar).

**Configurar (uma vez)**

1. Abra **Cofre**.
2. **Palavra mestre**: crie uma com pelo menos 12 caracteres. Uma frase longa é forte e fácil de lembrar.
   Ela não pode ser igual à sua senha de login. **Anote em lugar seguro: ela não pode ser recuperada.**
   Recomeçar com a mesma palavra é livre; depois de 5 palavras diferentes em 15 minutos, a configuração, o login e a
   troca da senha de login ficam bloqueados por até 15 minutos. Erros na senha de login contam no mesmo limite.
3. **App autenticador**: escaneie o QR code com o app do celular e digite o código de 6 dígitos que aparecer.
   Se a configuração for refeita em outra aba enquanto isso, a tela volta para a palavra mestre: continue e escaneie o
   QR code novo.
4. **Códigos de recuperação**: você recebe 8 códigos. Copie e guarde fora do computador (papel, gerenciador
   de senhas). Cada um vale uma vez e serve se você perder o celular.

<!-- anim: três etapas do setup com o cadeado fechando no final -->

**Destrancar**: palavra mestre + código de 6 dígitos do app. Sem o celular, toque em **Perdi o celular — usar
código de recuperação**.

**Guardar uma senha**

1. Com o Cofre aberto, toque em **Nova senha**.
2. Preencha título (ex.: Banco), usuário, site, categoria e observações.
3. Digite a senha **ou** gere uma senha forte automaticamente (escolha tamanho e tipos de caracteres).
4. Salve.

**Usar uma senha**: abra a entrada e use os botões ao lado da senha: **Mostrar senha** (ícone de olho; toque de
novo para **Ocultar senha**) ou **Copiar senha**. Para só copiar, use o botão de copiar à direita de cada senha na
lista, sem abrir a entrada. As senhas nunca aparecem na lista.

**Trocar senhas antigas**: cada senha tem um prazo de troca (padrão: **90 dias**, ajustável em
**Ajustes → Cofre de senhas**). Ela aparece como **Vencendo** nas últimas 2 semanas do prazo e como **Vencida**
depois dele: na lista, um selo mostra **Vencida** (vermelho) ou **Vence em N dias** (âmbar). Use os filtros
**Vencidas** e **Vencendo**. Ao trocar uma senha, as 5 anteriores ficam no histórico
da entrada.

**Trancar**: toque em **Trancar**. O Cofre também tranca sozinho (veja [por que o cofre trancou](#por-que-o-cofre-trancou-sozinho)).
O tempo restante aparece no topo da tela.

**Gerar novos códigos de recuperação.** Com o Cofre aberto, toque em **Gerar novos** no rodapé da lista (ou em
**Ajustes → Cofre de senhas → Gerar novos códigos**). Confirme com a palavra mestre e o código do app. Os 8 códigos
novos aparecem uma única vez: copie ou baixe o .txt, marque **Guardei os códigos em um lugar seguro** e conclua. Se
você tentar sair enquanto eles são gerados ou antes de marcar, o app pede confirmação. Os códigos anteriores, usados ou não, deixam de valer.

**Apagar o Cofre e começar de novo.** Na tela do Cofre trancado, toque em **Esqueci a palavra mestre** (ou use
**Ajustes → Cofre de senhas → Apagar Cofre e começar de novo**). Informe a senha de login e digite **APAGAR COFRE**.
Todas as senhas guardadas são apagadas para sempre; depois, remova a conta antiga do PlanLifeDRB no app autenticador
e configure o Cofre de novo.

## Avisos
<!-- anchor: avisos -->

Os avisos aparecem em **Avisos** e o número no dock mostra os não lidos. Você é avisado sobre:

| Aviso | Quando |
|---|---|
| Compromisso chegando | Dentro do tempo de lembrete do evento (padrão: 15 minutos antes). |
| Evento importante | Hoje ou amanhã. |
| Tarefa atrasada | Tarefa de hoje cujo horário já passou sem conclusão. |
| Hábito pendente | Hábito de hoje não feito, depois do horário de lembrete (ou das 20h, se não houver). Não vale para hábitos "vezes por semana". |
| Senhas vencidas / vencendo | Lembrete semanal enquanto houver senhas nessa situação. |
| Segurança do Cofre | Quando o Cofre é apagado ou novos códigos de recuperação são gerados. |
| Orçamento estourado | Quando uma categoria passa do limite no mês. |
| Meta com prazo próximo / atrasada | Prazo em até 30 dias, ou ritmo abaixo do necessário. |

**Como fazer**

- Abrir o assunto: toque no aviso.
- Marcar um como lido ou não lido, excluir, ou **marcar todos como lidos**.

Avisos lidos há mais de 30 dias são apagados automaticamente. Os avisos são calculados enquanto você está com
o PlanLifeDRB aberto; não há notificação no celular nem por e-mail.

<!-- anim: sino balançando de leve quando chega aviso novo -->

## Caderno Preto
<!-- anchor: caderno -->

O **Caderno Preto** é o seu caderno pessoal: um lugar para guardar o que você quer conversar com alguém, anotar ou
idealizar. Cada página tem um tipo:

| Tipo | Para quê |
|---|---|
| Conversar | Assuntos para levar a uma pessoa ou reunião. |
| Anotação | Notas soltas do dia a dia. |
| Ideia | Ideias para lapidar depois. |

**Como fazer**

- Criar: **Nova página**. O cursor já começa no título; **Enter** leva ao texto.
- Escrever: tudo salva sozinho logo depois que você para de digitar. O canto da página mostra **Salvando…** e,
  quando tudo o que você escreveu já foi gravado, **Salvo**. Até lá, fechar a aba pede confirmação.
- Escrever sem distração: o botão **Modo foco** abre a página em tela cheia, sem menus. **Esc** volta.
- Achar uma página: busque por qualquer palavra do título ou do texto, ou filtre por **Conversar**, **Anotações** ou **Ideias**.
- Deixar à mão: **Fixar no topo**. Tirar da lista sem apagar: **Arquivar** (as arquivadas ficam em **Arquivo**).
- Apagar de vez: **Excluir página** pede confirmação.

<!-- flag: assistente_ia -->
O que você escreve no caderno fica só na sua conta e não é enviado ao assistente de IA.
<!-- /flag -->


<!-- flag: assistente_ia -->
## Assistente de IA
<!-- anchor: assistente-de-ia -->

Converse em português e o assistente **faz** por você: cria eventos e planos de estudo, adiciona hábitos,
marca hábitos como feitos, lança gastos, cria metas e orçamentos, simula investimentos e responde sobre sua
agenda e suas finanças.

**Conectar as IAs (uma vez)**

1. **Ajustes → Assistente de IA → IAs conectadas**.
2. Em **Gemini** (tem uso gratuito), **Claude** ou **OpenAI**, toque em **Conectar**, cole a chave de API (o link
   para obter a chave aparece abaixo do campo) e, se quiser, escolha o modelo.
3. **Salvar** e depois **Testar**. Pode conectar mais de uma.

**Qual IA responde**

No modo **Automático** (padrão), o assistente olha o pedido antes de enviar:

- **Pedidos simples** (criar, mover ou apagar um evento, marcar um hábito, lançar um gasto, consultar a agenda) vão
  para o **Gemini**.
- **Pedidos complexos** (plano de estudos, organizar a semana, análises, simulações, várias ações de uma vez) vão
  para o **Claude**.

Abaixo de cada resposta aparece qual IA respondeu e por quê. Para trocar na hora, diga ou escreva **"usa o Claude"**,
**"muda pro Opus"** ou **"volta pro Gemini"**, ou escolha a IA no topo do painel; **"volta pro automático"** desfaz.
Se o pedido citar uma IA no meio da frase (por exemplo, "queria saber no Google como…"), o assistente não troca
sozinho: pergunta por qual IA fazer, com botões, e você responde tocando, escrevendo ou falando ("pelo Claude").
Em Ajustes dá para escolher quem atende cada tipo de pedido ou fixar sempre a mesma IA. Se a IA escolhida falhar
antes de fazer qualquer coisa (por exemplo, limite do plano gratuito), o assistente tenta outra conectada e avisa.

**Falar com o assistente**

Toque no **microfone** ao lado de Enviar e fale o pedido; o texto aparece enquanto você fala e é enviado quando você
para. A resposta é lida em voz alta, começando por qual IA foi usada. O ícone de alto-falante no topo do painel liga
ou desliga a leitura das respostas escritas. A voz usa o reconhecimento do próprio navegador (Chrome, Edge ou Safari;
na primeira vez ele pede permissão para o microfone).

**Usar**

1. Toque no botão colorido no canto inferior direito ou pressione **Ctrl/⌘ + K**.
2. Escreva o pedido. Exemplos:
   - "Quero estudar programação por 3 meses, seg a sex das 19h às 21h. Roadmap: lógica, JavaScript, Node.js, banco de dados"
   - "Adicione o hábito de academia seg, qua e sex às 6h30"
   - "Gastei R$ 45,90 no almoço hoje"
   - "Quanto preciso guardar por mês para juntar R$ 20 mil em 2 anos?"
3. Abaixo da resposta aparece a lista do que foi feito (com ✓ ou ✗). Confira e peça ajustes se precisar.

Pode colar um roteiro inteiro de estudos; o assistente respeita a ordem dos tópicos. Se faltar informação
(dias, horário), ele pergunta antes de criar. **Nova conversa** começa do zero; o ícone de relógio abre as
conversas anteriores.

<!-- anim: orb girando e o painel abrindo; balões de conversa aparecendo -->
<!-- /flag -->

## Ajustes
<!-- anchor: ajustes -->

- **Perfil**: nome e fuso horário.
- **Aparência**: tema **Sistema**, **Claro** ou **Escuro**, e a **paleta** de cores: **Mono** (preto e branco,
  padrão), **Pastel**, **Ocean** ou **Sage**. A paleta muda o acento, o fundo e os cartões do topo do Início; as
  cores de alerta e de cada área (como o laranja do Cofre) continuam as mesmas.
  Em **Menu**, escolha **Lateral** (o dock à esquerda) ou **Superior** (abas no topo) para o computador; no celular a
  barra do rodapé não muda.
- **Conta**: trocar a senha de login e **Sair**. Para trocar, digite a senha atual e a nova (mínimo de 8 caracteres e
  diferente da atual). Os outros aparelhos onde você estava logado são desconectados; este continua. Depois de muitas
  tentativas erradas, a troca e o login ficam bloqueados por alguns minutos.
<!-- flag: assistente_ia -->
- **Assistente de IA**: as IAs conectadas (modelo e chave de cada uma), qual IA responde cada tipo de pedido e a
  criatividade.
<!-- /flag -->
- **Cofre de senhas**: prazo para avisar a troca de senhas. Além do prazo de troca, aqui você vê quantos códigos de
  recuperação restam e pode **gerar novos códigos** (se o Cofre estiver trancado, você destranca primeiro). Na
  **zona de perigo** fica **Apagar Cofre e começar de novo**, que apaga todas as senhas guardadas e não pode ser
  desfeito.

## Perguntas frequentes
<!-- anchor: faq -->

### Esqueci a palavra mestre do Cofre. Como recupero?

Não dá para recuperar a palavra mestre: ela nunca é guardada, nem pelo PlanLifeDRB. Se você só perdeu o celular, use
um código de recuperação na tela do Cofre. Se esqueceu mesmo a palavra mestre, dá para recomeçar: no Cofre trancado
toque em **Esqueci a palavra mestre** (ou **Ajustes → Cofre de senhas → Apagar Cofre e começar de novo**), confirme
com a senha de login e digite **APAGAR COFRE**. Todas as senhas guardadas são apagadas para sempre. Depois, apague a
conta antiga do PlanLifeDRB no app autenticador e configure o Cofre de novo.

### Perdi ou troquei de celular. Como abro o Cofre?

Na tela do Cofre trancado, toque em **Perdi o celular — usar código de recuperação** e use um dos 8 códigos
que você guardou na configuração, junto com a palavra mestre. Cada código funciona uma única vez; quantos
restam aparece em **Ajustes → Cofre de senhas**.

### Usei todos os códigos de recuperação. E agora?

Com o Cofre aberto, vá em **Ajustes → Cofre de senhas → Gerar novos códigos** (ou **Gerar novos** no rodapé do Cofre)
e confirme com a palavra mestre e o código do app. Você recebe 8 códigos novos e os antigos deixam de valer. Se não
tiver mais códigos **e** tiver perdido o celular com o app autenticador, não há como destrancar: a saída é apagar o
Cofre e configurar de novo.

### Por que o Cofre trancou sozinho?

Por segurança, o Cofre tranca quando:

- fica **10 minutos sem uso** (cada ação dentro dele renova o tempo; o contador aparece no topo);
- você **recarrega a página** ou fecha a aba;
- você toca em **Trancar** ou sai da conta;
- há **tentativas erradas demais**: o bloqueio temporário também fecha o Cofre que estiver aberto, em qualquer
  aba ou aparelho.

Basta destrancar de novo com a palavra mestre e o código.

### Apareceu "bloqueado por excesso de tentativas". O que houve?

Depois de **5 tentativas erradas** seguidas (palavra mestre, código ou a senha de login ao apagar o Cofre; vale também
no código da configuração), o Cofre fica bloqueado por **15 minutos**. A mensagem não diz
qual dos dois estava errado, a palavra mestre ou o código. Errar a senha de login ao apagar o Cofre conta também no
limite do login: entrar e trocar a senha de login podem ficar bloqueados pelo mesmo tempo. Se ele estava aberto, fecha na hora; sua conta continua logada. O horário de
liberação aparece na tela. Isso protege suas senhas contra quem tenta adivinhar.

### O código do app autenticador foi recusado, mas eu digitei certo.

Confira se o relógio do celular está no horário automático: os códigos dependem da hora exata. Também não é
possível usar o mesmo código duas vezes; espere o próximo aparecer no app (eles mudam a cada 30 segundos).

<!-- flag: assistente_ia -->
### O assistente de IA vê minhas senhas?

**Não.** O assistente não tem nenhum acesso ao Cofre: ele não consegue ler, criar nem alterar senhas, e o
conteúdo do Cofre nunca é enviado para a IA. Se você pedir, ele recusa.

### Que dados meus o assistente usa?

Para responder, o assistente envia ao provedor que **você** escolheu (Google ou compatível com OpenAI), usando
a **sua** chave: seu nome, a data, a hora e o fuso, as últimas mensagens da conversa e apenas o que
ele precisar consultar para o pedido — agenda, hábitos, resumo das finanças, planos. O Cofre fica de fora. A
sua chave de API fica guardada cifrada e só aparece mascarada.

### O assistente criou algo errado. Como desfaço?

Veja a lista de ações abaixo da resposta e peça a correção na conversa (por exemplo, "apague o evento que você
acabou de criar"), ou altere direto na Rotina, em Hábitos ou em Finanças.

### Por que o assistente diz "Conecte uma IA"?

Ainda não há um provedor configurado. Vá em **Ajustes → Assistente de IA**, cole a chave e toque em **Salvar**.
Use **Testar conexão** para confirmar.

### Qual IA do assistente cria as perguntas do dia de estudo?

A IA de **pedidos complexos** escolhida em Ajustes (o Claude, no padrão) ou a IA fixa, se você fixou uma. Se ela
falhar, o app tenta outra IA conectada e avisa embaixo das perguntas. Sem nenhuma IA conectada, aparece o aviso para
conectar em **Ajustes → Assistente de IA**.
<!-- /flag -->

### Como funciona a meta semanal em porcentagem?

A semana vai de **segunda a domingo**. Para cada hábito, a meta da semana é:

- **Todo dia**: os dias da semana desde que o hábito começou (normalmente 7);
- **Dias da semana**: os dias escolhidos (ex.: seg, qua e sex = 3);
- **Vezes por semana**: o número escolhido (ex.: 3).

A porcentagem é *feitos ÷ meta*, no máximo 100%. Nos hábitos por dias da semana, marcar num dia de folga não
conta para a meta. O anel **Agenda recorrente** conta as ocorrências da semana dos eventos que se repetem e
quantas você concluiu. O anel **Total** junta tudo: (hábitos feitos, limitados à meta de cada um + ocorrências
concluídas) ÷ (soma das metas + total de ocorrências).

### Fiz um hábito ontem e esqueci de marcar. Dá para marcar depois?

Sim, até 7 dias para trás. Na tela de Hábitos, o círculo marca o dia de **hoje**; para outro dia, toque no ícone
de caderno do cartão (**Registrar**) e escolha o dia. Essa marcação conta na sequência e na semana, mas fica sem
horário no mapa de horários.
<!-- flag: assistente_ia -->
Também dá para pedir ao assistente: "marque Academia como feita ontem".
<!-- /flag -->

### Minha sequência zerou. Por quê?

A sequência quebra quando um dia **programado** passa sem marcação. Dias de folga (fora dos dias escolhidos)
não quebram. Hoje, enquanto não termina, também não quebra. Nos hábitos "vezes por semana", a sequência conta
**semanas** em que você bateu a meta, e a semana atual em andamento não quebra.

### O que significam as cores do mapa de calor?

Colorido = feito, em 5 tons: quanto mais forte, mais minutos em relação à sua meta de minutos (abaixo da metade,
abaixo da meta, na meta, uma vez e meia ou mais, com contorno). Sem meta de minutos, todo dia feito tem o mesmo
tom. Cinza = programado e não feito (ou dia de folga); hoje ainda não marcado = em aberto; só o contorno = antes
do início do hábito. Nos hábitos "vezes por semana", dia sem marcação não é falha. Passe o mouse sobre um
quadradinho (ou use as setas do teclado) para ver a data e os detalhes.

<!-- flag: inicio_layout_personalizavel -->
### Arrumei o Início no computador. Vai aparecer igual em outra máquina?

Sim. O arranjo dos cartões (ordem, tamanho e quais ficam visíveis) é salvo na sua **conta**, não no
navegador. Entrando em outro computador ou no celular, o Início aparece do mesmo jeito.
<!-- /flag -->

### E o tema escuro e a paleta, também acompanham a conta?

Não. O tema (Sistema, Claro ou Escuro), a paleta (Mono, Pastel, Ocean ou Sage) e o menu (Lateral ou Superior) ficam
salvos **em cada aparelho**,
para você poder usar escuro no celular e claro no computador, por exemplo.

### Por que um aviso chegou no horário errado?

Confira o **fuso horário** em **Ajustes → Perfil**. É ele que define o que é "hoje" e a hora dos lembretes.

### Não recebi aviso de um compromisso com o PlanLifeDRB fechado.

Os avisos são calculados enquanto o PlanLifeDRB está aberto e aparecem dentro dele. Ainda não há notificação
no celular nem por e-mail.

### Como funciona o prazo de troca de senhas?

Cada senha guardada conta os dias desde a última troca. Passando de **90 dias** (ou do prazo que você definir em
**Ajustes → Cofre de senhas**), ela fica **Vencida**; nas duas semanas antes disso, **Vencendo**. Você recebe um
lembrete semanal e uma faixa no Início.

### Como a reserva de emergência é calculada?

O recomendado é ter **6 meses** dos seus gastos médios, usando a média das saídas dos últimos 3 meses. O valor
guardado vem da sua meta do tipo reserva de emergência ou, se não houver, das contas do tipo reserva.

### O que quer dizer "Atrasada" numa meta financeira?

Que, no ritmo dos seus aportes, você não chega ao valor até o prazo. A meta mostra quanto guardar por mês a
partir de agora para alcançar. "Prazo vencido" significa que a data passou sem atingir o valor.

### Como altero só uma ocorrência de um evento que se repete?

Toque na ocorrência e, em **Aplicar alterações em**, escolha **Só esta**. **Desta em diante** muda a partir daquela
data; **Todas** muda a série inteira.

### Esqueci a senha de login.

A recuperação de senha por e-mail ainda não está disponível pela tela; ela chega com a versão 1.0. Se você está
logado, troque a senha em **Ajustes → Conta**.

### Meus dados ficam visíveis para outras pessoas?

Não. Cada conta só enxerga os próprios dados, e isso é garantido duas vezes: pelo servidor e pelo banco de
dados. As senhas do Cofre ainda ficam cifradas com a sua palavra mestre.

### Onde vejo a versão do sistema?

Na página **Versão**, que mostra o número da versão, o build e as novidades.
