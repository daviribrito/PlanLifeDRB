-- =============================================================================
-- Ecossistema: conta única (auth.users) + isolamento por sistema (um schema por app)
-- -----------------------------------------------------------------------------
-- * auth.users é só o provedor de credenciais.
-- * Permissão de acesso a um app = raw_app_meta_data.allowed_apps (nunca user_metadata).
-- * Cada app tem seu schema com uma tabela <app>.perfis (contrato abaixo).
-- * O schema "ecossistema" NÃO é exposto na API: só funções internas e o registro de apps.
--
-- Contrato de <app>.perfis (todo novo sistema deve seguir):
--   user_id uuid PK → auth.users(id) ON DELETE CASCADE, nome text, versao_termos text,
--   termos_aceitos_em timestamptz default now(), ativo boolean default true
-- =============================================================================

create schema if not exists ecossistema;
revoke all on schema ecossistema from public, anon, authenticated;

-- Registro de sistemas do ecossistema --------------------------------------------
create table if not exists ecossistema.apps (
  slug                text primary key check (slug ~ '^[a-z][a-z0-9_]{1,40}$'),
  nome                text not null,
  versao_termos_atual text not null,
  ativo               boolean not null default true,
  criado_em           timestamptz not null default now()
);
revoke all on ecossistema.apps from public, anon, authenticated;

-- Lê o array allowed_apps de um jsonb de app_metadata (sempre devolve array) ------
create or replace function ecossistema.allowed_apps(meta jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(meta -> 'allowed_apps') = 'array' then meta -> 'allowed_apps'
    else '[]'::jsonb
  end
$$;

-- Valida app + versão dos termos e cria o perfil no schema do app ----------------
create or replace function ecossistema.criar_perfil(p_app text, p_user_id uuid, p_nome text, p_versao_termos text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app ecossistema.apps%rowtype;
begin
  select * into v_app from ecossistema.apps where slug = p_app and ativo;
  if not found then
    raise exception 'APP_DESCONHECIDO: %', p_app using errcode = 'P0001';
  end if;
  if coalesce(trim(p_nome), '') = '' then
    raise exception 'NOME_OBRIGATORIO' using errcode = 'P0001';
  end if;
  if p_versao_termos is distinct from v_app.versao_termos_atual then
    raise exception 'TERMOS_VERSAO_INVALIDA: esperado %, recebido %', v_app.versao_termos_atual, p_versao_termos
      using errcode = 'P0001';
  end if;
  -- slug validado pelo registro + %I: sem risco de injeção no nome do schema
  execute format(
    'insert into %I.perfis (user_id, nome, versao_termos, termos_aceitos_em) values ($1, $2, $3, now())',
    v_app.slug
  ) using p_user_id, trim(p_nome), p_versao_termos;
end;
$$;
revoke all on function ecossistema.criar_perfil(text, uuid, text, text) from public, anon, authenticated;

-- Trigger 1 (BEFORE INSERT): grava allowed_apps a partir do origin_app do signUp ---
-- Obs.: o perfil NÃO pode ser criado aqui — a linha de auth.users ainda não existe e a
-- FK de <app>.perfis falharia. Por isso o perfil é criado no AFTER INSERT (trigger 2).
create or replace function ecossistema.on_auth_user_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_origin text := nullif(new.raw_user_meta_data ->> 'origin_app', '');
  v_apps   jsonb;
begin
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  v_apps := ecossistema.allowed_apps(new.raw_app_meta_data);

  if v_origin is not null then
    if not exists (select 1 from ecossistema.apps where slug = v_origin and ativo) then
      raise exception 'APP_DESCONHECIDO: %', v_origin using errcode = 'P0001';
    end if;
    if not v_apps ? v_origin then
      v_apps := v_apps || to_jsonb(v_origin);
    end if;
  end if;

  new.raw_app_meta_data := jsonb_set(new.raw_app_meta_data, '{allowed_apps}', v_apps, true);
  return new;
end;
$$;

-- Trigger 2 (AFTER INSERT): cria <origin_app>.perfis com o aceite dos termos ------
create or replace function ecossistema.on_auth_user_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_origin text := nullif(new.raw_user_meta_data ->> 'origin_app', '');
begin
  if v_origin is null then
    return new; -- usuário criado sem app de origem (ex.: painel/admin): sem acesso a nada
  end if;
  if coalesce((new.raw_user_meta_data ->> 'termos_aceitos')::boolean, false) is not true then
    raise exception 'TERMOS_NAO_ACEITOS' using errcode = 'P0001';
  end if;
  perform ecossistema.criar_perfil(
    v_origin,
    new.id,
    new.raw_user_meta_data ->> 'nome',
    new.raw_user_meta_data ->> 'versao_termos'
  );
  return new;
end;
$$;

drop trigger if exists ecossistema_before_insert on auth.users;
create trigger ecossistema_before_insert
  before insert on auth.users
  for each row execute function ecossistema.on_auth_user_before_insert();

drop trigger if exists ecossistema_after_insert on auth.users;
create trigger ecossistema_after_insert
  after insert on auth.users
  for each row execute function ecossistema.on_auth_user_after_insert();

-- Vínculo de um usuário já existente a um app (usado pelas RPCs de cada schema) ----
create or replace function ecossistema.vincular_app(p_app text, p_nome text, p_versao_termos text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tem_perfil boolean;
begin
  if v_uid is null then
    raise exception 'NAO_AUTENTICADO' using errcode = '42501';
  end if;

  execute format('select exists (select 1 from %I.perfis where user_id = $1)', p_app)
    into v_tem_perfil using v_uid;
  if v_tem_perfil then
    return jsonb_build_object('status', 'ALREADY_ACTIVE', 'app', p_app);
  end if;

  begin
    perform ecossistema.criar_perfil(p_app, v_uid, p_nome, p_versao_termos);
  exception when unique_violation then
    -- duas ativações simultâneas: a segunda só confirma que já está ativo
    return jsonb_build_object('status', 'ALREADY_ACTIVE', 'app', p_app);
  end;

  update auth.users
     set raw_app_meta_data = jsonb_set(
           coalesce(raw_app_meta_data, '{}'::jsonb),
           '{allowed_apps}',
           case
             when ecossistema.allowed_apps(raw_app_meta_data) ? p_app then ecossistema.allowed_apps(raw_app_meta_data)
             else ecossistema.allowed_apps(raw_app_meta_data) || to_jsonb(p_app)
           end,
           true)
   where id = v_uid;

  return jsonb_build_object('status', 'LINKED', 'app', p_app);
end;
$$;
revoke all on function ecossistema.vincular_app(text, text, text) from public, anon, authenticated;
