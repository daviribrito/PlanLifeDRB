-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261128000002_planlifedrb_schema.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- PlanLifeDRB: schema dedicado, permissões, perfis e RPC de vínculo
-- Depois de aplicar: Supabase → Project Settings → API → Exposed schemas → adicionar "planlifedrb_dev"
-- =============================================================================

create schema if not exists planlifedrb_dev;

-- Permissões (padrão Supabase). O que protege os dados é o RLS: anon não tem nenhuma
-- política, então não enxerga nem altera nada mesmo com GRANT.
grant usage on schema planlifedrb_dev to anon, authenticated, service_role;
grant all on all tables in schema planlifedrb_dev to anon, authenticated, service_role;
grant all on all routines in schema planlifedrb_dev to anon, authenticated, service_role;
grant all on all sequences in schema planlifedrb_dev to anon, authenticated, service_role;
alter default privileges in schema planlifedrb_dev grant all on tables to anon, authenticated, service_role;
alter default privileges in schema planlifedrb_dev grant all on routines to anon, authenticated, service_role;
alter default privileges in schema planlifedrb_dev grant all on sequences to anon, authenticated, service_role;

-- Registro do sistema no ecossistema (versão vigente dos Termos de Uso) -----------
insert into ecossistema.apps (slug, nome, versao_termos_atual)
values ('planlifedrb_dev', 'PlanLifeDRB', '2026-11-28')
on conflict (slug) do update set nome = excluded.nome, versao_termos_atual = excluded.versao_termos_atual;

-- Utilitário: o JWT atual libera este app? -----------------------------------------
create or replace function planlifedrb_dev.tem_acesso()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' -> 'allowed_apps') ? 'planlifedrb_dev', false)
$$;

-- updated_at automático ----------------------------------------------------------
create or replace function planlifedrb_dev.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- Perfis: dados pessoais, preferências e aceite dos termos (isolados deste app) ----
create table if not exists planlifedrb_dev.perfis (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  nome              text not null check (length(trim(nome)) between 1 and 120),
  termos_aceitos_em timestamptz not null default now(),
  versao_termos     text not null,
  ativo             boolean not null default true,
  fuso_horario      text not null default 'America/Sao_Paulo',
  criado_em         timestamptz default now(),
  atualizado_em     timestamptz not null default now()
);
create trigger perfis_updated_at before update on planlifedrb_dev.perfis
  for each row execute function planlifedrb_dev.set_updated_at();

-- RPC: vincula um usuário já existente no ecossistema a este app ----------------------
-- Retorna {"status": "LINKED" | "ALREADY_ACTIVE"}. Depois de LINKED o front deve chamar
-- supabase.auth.refreshSession() para o JWT trazer "planlifedrb_dev" em allowed_apps.
create or replace function planlifedrb_dev.vincular_usuario_existente(p_nome text, p_versao_termos text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return ecossistema.vincular_app('planlifedrb_dev', p_nome, p_versao_termos);
end;
$$;
revoke all on function planlifedrb_dev.vincular_usuario_existente(text, text) from public, anon;
grant execute on function planlifedrb_dev.vincular_usuario_existente(text, text) to authenticated, service_role;

-- Utilitários internos não precisam ser chamáveis pela API
revoke all on function planlifedrb_dev.set_updated_at() from public, anon, authenticated;
