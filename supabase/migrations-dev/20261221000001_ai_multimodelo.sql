-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261221000001_ai_multimodelo.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- Assistente com várias IAs e escolha automática (ADR 0011).
--
-- ai_connections: uma linha por usuário e provedor (gemini, openai, anthropic),
--   com modelo, URL base e chave cifrada pela API (mesma cifra de ai_settings).
--   Só pela API (service role): RLS ligado, REVOKE ALL e nenhuma política.
-- ai_settings.routing: 'auto' (pedido simples → IA de pedidos simples; complexo →
--   IA de pedidos complexos) ou o id de um provedor (usa sempre esse).
-- ai_settings.simple_provider / complex_provider: quem atende cada tipo no 'auto'.
-- ai_messages.provider/model/route_reason: qual IA respondeu e por quê.
-- A conexão que já existia em ai_settings é copiada para ai_connections.
-- =============================================================================

create table planlifedrb_dev.ai_connections (
  user_id     uuid        not null references auth.users (id) on delete cascade,
  provider    text        not null check (provider in ('gemini', 'openai', 'anthropic')),
  model       text        not null check (length(model) between 1 and 100),
  api_key_enc text,
  base_url    text,
  updated_at  timestamptz not null default now(),
  primary key (user_id, provider)
);

alter table planlifedrb_dev.ai_connections enable row level security;
revoke all on planlifedrb_dev.ai_connections from anon, authenticated;
-- sem política: só a service role acessa (a chave é cifrada pelo servidor)

insert into planlifedrb_dev.ai_connections (user_id, provider, model, api_key_enc, base_url, updated_at)
select user_id, provider, model, api_key_enc, base_url, updated_at from planlifedrb_dev.ai_settings
on conflict do nothing;

alter table planlifedrb_dev.ai_settings drop constraint if exists ai_settings_provider_check;
alter table planlifedrb_dev.ai_settings
  add constraint ai_settings_provider_check check (provider in ('gemini', 'openai', 'anthropic')),
  add column routing text not null default 'auto' check (routing in ('auto', 'gemini', 'openai', 'anthropic')),
  add column simple_provider text not null default 'gemini' check (simple_provider in ('gemini', 'openai', 'anthropic')),
  add column complex_provider text not null default 'anthropic' check (complex_provider in ('gemini', 'openai', 'anthropic'));

-- Quem já usava só a OpenAI continua com ela nos dois tipos até conectar outra IA.
update planlifedrb_dev.ai_settings set simple_provider = provider, complex_provider = provider where provider = 'openai';

alter table planlifedrb_dev.ai_messages
  add column provider text,
  add column model text,
  add column route_reason text;

notify pgrst, 'reload schema';
