# Briefing de design — PlanLifeDRB

Resultado da entrevista de 2026-11-28. Entrada para a construção do front-end com `/impeccable` + `/frontend-design`.

## Direção
- **Personalidade:** calmo e focado — muito respiro, poucas cores, tipografia limpa.
- **Referência:** Apple (Calendário, Saúde) — limpo, arredondado, sensação nativa.
- **Movimento:** expressivo — animações marcantes ao concluir tarefas, fechar hábitos e bater metas (o resto da navegação continua suave). Respeitar `prefers-reduced-motion`.
- **Tema:** escuro + claro com botão de alternância; primeira visita segue o sistema.
- **Cor de destaque:** azul-índigo suave, usado com parcimônia (ação primária, progresso, item ativo do dock). Cor semântica só para alertas (vencido, estourado, atrasado).

## Estrutura
- **Dispositivo:** desktop-first (funciona no celular).
- **Navegação:** dock inferior em **todas** as larguras: Início · Rotina · Hábitos · Finanças · Cofre · Notificações (com badge de não lidas) · Configurações.
- **IA:** botão flutuante com ícone de IA no canto inferior direito → abre o painel de conversa (mostra as ações executadas e o que mudou na agenda). Atalho de teclado como extra.
- **Notificações:** aba própria no dock, com badge; polling em `GET /api/notifications/count`.

## Telas
- **Início** (tudo em destaque, nesta ordem de leitura):
  1. Agenda de hoje + próximo compromisso
  2. **Meta da semana em %** — hábitos e tarefas recorrentes (ex.: Academia 2/5 = 40%) + total geral (`GET /api/dashboard/week-progress`, também em `dashboard.weekProgress`)
  3. Hábitos do dia (check rápido + sequência)
  4. Resumo financeiro (saldo, mês, reserva, metas)
  5. Planos de estudo ativos com progresso
- **Rotina:** semana em colunas (seg→dom, grade de horários, estilo Google/Apple Calendar), alterna para dia e mês; editar ocorrência "só esta / desta em diante / todas".
- **Hábitos:** mapa de calor estilo GitHub (`GET /api/habits/:id/history`), catálogo de modelos para adicionar com um clique.
- **Finanças:** reserva de emergência (meses de cobertura), metas com aporte necessário, orçamento por categoria, fluxo de caixa, simulador.
- **Cofre:** destrancar com palavra mestre + 2FA; setup com QR code; selos de status (ok / vencendo / vencida 90+ dias); gerador de senha; trancamento automático após 10 min.
- **Configurações:** perfil/fuso, IA (provedor, modelo, chave, testar conexão), cofre (prazo de rotação, trocar palavra mestre).

## Decisões visuais aprovadas pelo dono
- **2026-12-01 — Cofre em laranja queimado:** a cor do módulo Cofre (`vault`/`vault-solid`, anel `vault-ring`) definida em
  `apps/web/DESIGN.md` está aprovada. Ações destrutivas do Cofre (ex.: reset, PL-028) usam `--danger`, não a cor do módulo.
- **2026-12-01 — Plano de estudos com `CalendarRange`:** o ícone do plano de estudos está aprovado e passa a ser o glifo
  único desse conceito em todas as telas (regra "um conceito, um glifo" do `DESIGN.md`).

## Stack prevista
React + Vite + TypeScript em `apps/web`, consumindo a API em `apps/api` (CORS já liberado para `http://localhost:5173`).
