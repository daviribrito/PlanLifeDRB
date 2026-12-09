# ADR 0009 — Limite de requisições na API (proteção de custo)

- **Data:** 2026-12-09
- **Status:** aceito (pedido do dono em 2026-12-09)
- **Depende de:** ADR 0001 (Supabase + Vercel)

## Contexto

- A API roda como função serverless na Vercel: cada requisição acorda uma função e costuma consultar o
  Supabase. Num ataque ou abuso, o custo cresce com o número de chamadas (e, num plano pago, vira fatura).
- A Vercel já filtra DDoS de rede e de volume na borda (tráfego bloqueado não é cobrado), mas não limita um
  cliente que faz centenas de chamadas válidas por minuto, nem um usuário logado que dispara o chat da IA em loop.
- Em serverless cada instância tem memória própria e vida curta: um contador em memória
  (como `@fastify/rate-limit` no modo padrão) seria zerado e dividido entre instâncias.

## Decisão

1. **Contador no Postgres**, tabela `planlifedrb.rate_limits (bucket, window_start, hits)`: uma linha por balde,
   janela fixa de 1 minuto, atualizada por um único `INSERT … ON CONFLICT DO UPDATE` (atômico entre instâncias).
   RLS ligado e `REVOKE ALL` de `anon`/`authenticated`: só a API (service role) mexe.
2. **Três baldes** (`apps/api/src/lib/rate-limit.ts`), com limites por minuto configuráveis por ambiente:
   - por **usuário** em toda rota logada (padrão 300/min), depois da validação do token;
   - por usuário nas rotas que chamam o **provedor de IA** — chat e teste de conexão (padrão 10/min);
   - por **IP** nas rotas públicas (`/api/health`, `/api/auth/status`; padrão 120/min).
     O IP vem de `x-real-ip`/`x-forwarded-for`, que a Vercel preenche na borda, e é gravado só como HMAC com o
     segredo do app, nunca em claro.
3. **Resposta 429** `TOO_MANY_REQUESTS` com `Retry-After` e mensagem em português ("Aguarde N s"). O front não
   repete chamadas com 429 e mostra a mensagem.
4. **Falha aberta:** erro no banco ou tabela ainda não criada (deploy antes da migration) deixa a requisição
   passar. O limite protege custo; o controle de acesso continua no token e no RLS.
5. **Limpeza sem cron:** ~1% das chamadas apaga baldes parados há mais de 10 minutos.
6. Requisições sem token válido param no `401` antes de chegar ao banco e não contam no balde de ninguém.

## Consequências

- Cada requisição logada faz um upsert a mais (milissegundos, no mesmo pool). Aceito pelo ganho de proteção.
- Não substitui o firewall da borda: uma inundação grande ainda acorda funções até o 429. Recomendado também
  ativar uma regra de rate limit no Firewall da Vercel em `/api/*` e, num plano pago, o teto de gastos com pausa.
- Novas rotas caras (ex.: outra integração paga) devem entrar em `AI_ROUTES` ou ganhar balde próprio.
