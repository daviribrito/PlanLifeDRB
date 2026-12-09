-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261201000003_idempotency_keys.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- PL-016: idempotency_keys — idempotência de rotas de criação
--         Evita duplicatas em retries serverless. A API usa service_role (asService)
--         para ler e escrever esta tabela.
-- =============================================================================

create table planlifedrb_dev.idempotency_keys (
  user_id         uuid     not null references auth.users on delete cascade,
  key             uuid     not null,
  route           text     not null,
  request_hash    text     not null,
  status          text     not null check (status in ('in_progress', 'completed')),
  status_code     smallint,
  response        jsonb,
  resource_id     uuid,
  partial_actions jsonb,
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),
  primary key (user_id, key)
);
create index on planlifedrb_dev.idempotency_keys (created_at);
alter table planlifedrb_dev.idempotency_keys enable row level security;
revoke all on planlifedrb_dev.idempotency_keys from anon, authenticated;
-- sem política: só a service role acessa (a API usa asService para esta tabela)

notify pgrst, 'reload schema';
