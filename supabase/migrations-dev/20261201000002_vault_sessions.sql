-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261201000002_vault_sessions.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- PL-007: vault_sessions (sessão do cofre sem memória entre requests serverless)
--         + throttle de notificações (perfis.notificacoes_geradas_em)
-- =============================================================================

create table planlifedrb_dev.vault_sessions (
  user_id    uuid primary key references auth.users on delete cascade,
  token_hash text not null,
  dek_enc    bytea not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table planlifedrb_dev.vault_sessions enable row level security;
revoke all on planlifedrb_dev.vault_sessions from anon, authenticated;
-- sem política: nem anon nem authenticated lê/escreve; só a service role acessa

alter table planlifedrb_dev.perfis
  add column notificacoes_geradas_em timestamptz;
-- authenticated continua com update apenas em (nome, fuso_horario, layout_inicio); esta coluna não é adicionada

notify pgrst, 'reload schema';
