-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261209000002_rate_limits.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- Limite de requisições (ADR 0009). Em serverless cada instância tem memória
-- própria, então o contador fica no Postgres, compartilhado por todas.
-- Uma linha por balde (usuário ou hash do IP), janela fixa de 1 minuto.
-- O IP nunca é gravado em claro: o balde guarda um HMAC dele.
-- Só a API (service role) lê e escreve.
-- =============================================================================

create table planlifedrb_dev.rate_limits (
  bucket       text        primary key,
  window_start timestamptz not null,
  hits         integer     not null default 1
);
create index on planlifedrb_dev.rate_limits (window_start);
alter table planlifedrb_dev.rate_limits enable row level security;
revoke all on planlifedrb_dev.rate_limits from anon, authenticated;
-- sem política: só a service role acessa (a API usa asService para esta tabela)

notify pgrst, 'reload schema';
