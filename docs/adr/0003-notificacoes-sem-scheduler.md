# ADR 0003 — Notificações sem scheduler contínuo

- **Data:** 2026-11-30
- **Status:** proposto (conferir limites atuais do Vercel Cron no plano Hobby antes de aceitar)
- **Depende de:** ADR 0001

## Contexto

`NotificationsService.startScheduler()` roda `generateForAll()` + `prune()` a cada
`NOTIFICATION_INTERVAL_SECONDS` (60 s) com `setInterval`. Não existe processo contínuo na Vercel.

Fatos relevantes:
- As notificações são **só in-app** (tabela `notifications`, sem push nem e-mail).
- O front já faz polling: `Dock.tsx` consulta `/notifications/count` a cada 30 s, `Notifications.tsx` a lista a
  cada 30 s, `Home.tsx` o dashboard a cada 60 s.
- `generate(userId)` é idempotente (`dedupe_key` único por usuário).
- Vercel Cron no Hobby (**pelo que sei, não verificado agora**): só execução diária, com horário impreciso
  dentro da hora. Um cron por minuto não é viável lá.

## Decisão

1. **Geração sob demanda:** `GET /notifications/count`, `GET /notifications` e `GET /dashboard` chamam
   `generate(userId)` antes de responder, **com throttle** de `NOTIFICATION_INTERVAL_SECONDS` por usuário.
   O instante da última geração fica no banco (nova coluna `planlifedrb.perfis.notificacoes_geradas_em`,
   escrita só pelo servidor), porque memória não sobrevive entre instâncias.
   A atualização do throttle usa `update ... where notificacoes_geradas_em is null or < now() - intervalo returning`
   para que dois requests simultâneos não gerem em dobro (e o `dedupe_key` garante de qualquer forma).
2. **Vercel Cron diário** em `/api/cron/daily`, protegido por `Authorization: Bearer ${CRON_SECRET}`
   (comparação em tempo constante; 401 sem o header): `prune()` de notificações lidas há 30+ dias e remoção de
   `vault_sessions` expiradas. Usa `asService`.
3. `startScheduler`/`stopScheduler`/`generateForAll` saem do caminho de produção (podem ficar para testes/dev).

Efeito para o usuário: com o app aberto, nada muda (polling de 30 s ≥ granularidade atual de 60 s).
Com o app fechado, nada é gerado — e nada era visto mesmo, porque não há push.

## Alternativas consideradas

- **Vercel Cron por minuto:** não disponível no Hobby (incerto; conferir). Exigiria plano Pro. **Rejeitada.**
- **`pg_cron` + `pg_net` no Supabase chamando a API a cada minuto:** funciona no Free, mas gera tráfego
  contínuo de função para todos os usuários mesmo com o app fechado, e espalha lógica entre banco e API.
  **Reservada** para quando existir push/e-mail (exigirá ADR próprio).
- **Reescrever a geração em SQL (`pg_cron` puro):** duplicaria regra de negócio (recorrência, hábitos, metas). **Rejeitada.**

## Consequências

- Requests de leitura de notificações ficam um pouco mais pesados uma vez por minuto por usuário.
- Se um dia houver Web Push, este ADR é substituído.
- Precisa de `CRON_SECRET` na Vercel e da coluna nova em `perfis` (migration PL-007).
