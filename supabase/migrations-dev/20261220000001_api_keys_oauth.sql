-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261220000001_api_keys_oauth.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- Chaves de API e login OAuth do conector MCP (ADR 0010).
--
-- api_keys: chaves pessoais (origem 'manual', geradas em Ajustes) e tokens de
--   acesso emitidos pelo OAuth (origem 'oauth', curtos). Só o SHA-256 da chave
--   é gravado; a chave em texto aparece uma única vez, na criação.
-- oauth_clients: clientes registrados por Dynamic Client Registration (RFC 7591).
-- oauth_codes: códigos de autorização (uso único, 5 minutos, PKCE S256).
-- oauth_refresh_tokens: refresh tokens com rotação a cada uso.
--
-- Todas só pela API (service role): RLS ligado, REVOKE ALL e nenhuma política.
-- O Cofre de Senhas nunca é acessível por chave (a API barra; ver ADR 0010).
-- =============================================================================

create table planlifedrb_dev.api_keys (
  id            uuid        primary key default gen_random_uuid(),
  user_id       uuid        not null references auth.users on delete cascade,
  name          text        not null check (length(name) between 1 and 80),
  prefix        text        not null,
  key_hash      text        not null unique,
  scopes        text[]      not null default array['read']::text[]
                            check (scopes <@ array['read', 'write', 'finance']::text[] and cardinality(scopes) > 0),
  source        text        not null default 'manual' check (source in ('manual', 'oauth')),
  client_id     text,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz,
  last_used_at  timestamptz,
  revoked_at    timestamptz,
  check (source <> 'oauth' or client_id is not null)
);
create index api_keys_user_idx on planlifedrb_dev.api_keys (user_id);

create table planlifedrb_dev.oauth_clients (
  client_id     text        primary key,
  client_name   text        not null check (length(client_name) between 1 and 120),
  redirect_uris text[]      not null check (cardinality(redirect_uris) between 1 and 10),
  created_at    timestamptz not null default now()
);

create table planlifedrb_dev.oauth_codes (
  code_hash      text        primary key,
  client_id      text        not null references planlifedrb_dev.oauth_clients on delete cascade,
  user_id        uuid        not null references auth.users on delete cascade,
  redirect_uri   text        not null,
  code_challenge text        not null,
  scopes         text[]      not null check (scopes <@ array['read', 'write', 'finance']::text[]),
  expires_at     timestamptz not null,
  used_at        timestamptz,
  created_at     timestamptz not null default now()
);
create index oauth_codes_expires_idx on planlifedrb_dev.oauth_codes (expires_at);

create table planlifedrb_dev.oauth_refresh_tokens (
  token_hash  text        primary key,
  client_id   text        not null references planlifedrb_dev.oauth_clients on delete cascade,
  user_id     uuid        not null references auth.users on delete cascade,
  scopes      text[]      not null check (scopes <@ array['read', 'write', 'finance']::text[]),
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index oauth_refresh_tokens_user_client_idx on planlifedrb_dev.oauth_refresh_tokens (user_id, client_id);

alter table planlifedrb_dev.api_keys enable row level security;
alter table planlifedrb_dev.oauth_clients enable row level security;
alter table planlifedrb_dev.oauth_codes enable row level security;
alter table planlifedrb_dev.oauth_refresh_tokens enable row level security;
revoke all on planlifedrb_dev.api_keys from anon, authenticated;
revoke all on planlifedrb_dev.oauth_clients from anon, authenticated;
revoke all on planlifedrb_dev.oauth_codes from anon, authenticated;
revoke all on planlifedrb_dev.oauth_refresh_tokens from anon, authenticated;
-- sem política: só a service role acessa (a API usa asService com user_id explícito)

notify pgrst, 'reload schema';
