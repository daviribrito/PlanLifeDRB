-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261128000003_planlifedrb_tabelas.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- PlanLifeDRB: tabelas de negócio (conversão do SQLite de apps/api/src/db/migrations.ts)
-- -----------------------------------------------------------------------------
-- Mudanças em relação ao SQLite:
-- * users/sessions saem: credenciais = auth.users; nome/fuso = planlifedrb_dev.perfis.
-- * Toda tabela tem user_id uuid NOT NULL DEFAULT auth.uid() → auth.users ON DELETE CASCADE,
--   inclusive as tabelas-filhas (checkins, exceções, aportes…), para o RLS ser uniforme.
-- * FKs compostas (pai_id, user_id) → pai(id, user_id): impede apontar para a linha de
--   outro usuário mesmo informando o próprio user_id.
-- * Tipos nativos: uuid, date, time, timestamptz, jsonb, boolean, smallint[], bigint (centavos).
-- =============================================================================

-- Rotina / Agenda -------------------------------------------------------------------
create table planlifedrb_dev.plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null check (length(title) between 1 and 200),
  description text,
  kind        text not null default 'custom',
  start_date  date not null,
  end_date    date not null,
  source      text not null default 'manual' check (source in ('manual', 'ai')),
  meta        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  unique (id, user_id),
  check (end_date >= start_date)
);
create index plans_user_idx on planlifedrb_dev.plans (user_id);

create table planlifedrb_dev.habits (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (length(name) between 1 and 120),
  description    text,
  icon           text,
  color          text,
  category       text,
  template_key   text,
  frequency_type text not null check (frequency_type in ('daily', 'weekdays', 'times_per_week')),
  weekdays       smallint[] check (weekdays <@ array[0,1,2,3,4,5,6]::smallint[]),
  times_per_week smallint check (times_per_week between 1 and 7),
  target_minutes integer check (target_minutes between 1 and 1440),
  reminder_time  time,
  start_date     date not null,
  archived       boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, user_id),
  check (frequency_type <> 'weekdays' or cardinality(weekdays) > 0),
  check (frequency_type <> 'times_per_week' or times_per_week is not null)
);
create index habits_user_idx on planlifedrb_dev.habits (user_id);

create table planlifedrb_dev.habit_checkins (
  habit_id   uuid not null,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date       date not null,
  value      integer check (value between 0 and 1440),
  note       text,
  created_at timestamptz not null default now(),
  primary key (habit_id, date),
  foreign key (habit_id, user_id) references planlifedrb_dev.habits (id, user_id) on delete cascade
);
create index habit_checkins_user_idx on planlifedrb_dev.habit_checkins (user_id, date);

create table planlifedrb_dev.events (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title            text not null check (length(title) between 1 and 200),
  description      text,
  kind             text not null default 'event' check (kind in ('event', 'task', 'study', 'workout', 'habit', 'reminder')),
  category         text,
  color            text,
  date             date not null,
  start_time       time,
  end_time         time,
  recurrence       jsonb,
  important        boolean not null default false,
  reminder_minutes integer check (reminder_minutes between 0 and 10080),
  plan_id          uuid,
  habit_id         uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, user_id),
  check (end_time is null or start_time is not null),
  check (end_time is null or end_time > start_time),
  foreign key (plan_id, user_id) references planlifedrb_dev.plans (id, user_id) on delete cascade,
  foreign key (habit_id, user_id) references planlifedrb_dev.habits (id, user_id) on delete cascade
);
create index events_user_date_idx on planlifedrb_dev.events (user_id, date);
create index events_plan_idx on planlifedrb_dev.events (plan_id);
create index events_habit_idx on planlifedrb_dev.events (habit_id);

create table planlifedrb_dev.event_exceptions (
  event_id uuid not null,
  user_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date     date not null,
  primary key (event_id, date),
  foreign key (event_id, user_id) references planlifedrb_dev.events (id, user_id) on delete cascade
);

create table planlifedrb_dev.event_completions (
  event_id     uuid not null,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date         date not null,
  completed_at timestamptz not null default now(),
  primary key (event_id, date),
  foreign key (event_id, user_id) references planlifedrb_dev.events (id, user_id) on delete cascade
);

-- Finanças ---------------------------------------------------------------------------
create table planlifedrb_dev.accounts (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name                  text not null check (length(name) between 1 and 80),
  type                  text not null check (type in ('checking', 'savings', 'investment', 'reserve', 'cash')),
  initial_balance_cents bigint not null default 0,
  archived              boolean not null default false,
  created_at            timestamptz not null default now(),
  unique (id, user_id)
);

create table planlifedrb_dev.transactions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id   uuid,
  type         text not null check (type in ('income', 'expense')),
  amount_cents bigint not null check (amount_cents > 0),
  category     text not null,
  description  text,
  date         date not null,
  created_at   timestamptz not null default now(),
  -- excluir a conta deixa o lançamento sem conta (só account_id vira NULL; PG15+)
  foreign key (account_id, user_id) references planlifedrb_dev.accounts (id, user_id) on delete set null (account_id)
);
create index transactions_user_date_idx on planlifedrb_dev.transactions (user_id, date);

create table planlifedrb_dev.goals (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (length(name) between 1 and 120),
  kind         text not null default 'other' check (kind in ('emergency_reserve', 'purchase', 'investment', 'travel', 'debt', 'education', 'other')),
  target_cents bigint not null check (target_cents > 0),
  deadline     date,
  description  text,
  archived     boolean not null default false,
  created_at   timestamptz not null default now(),
  unique (id, user_id)
);

create table planlifedrb_dev.goal_contributions (
  id           uuid primary key default gen_random_uuid(),
  goal_id      uuid not null,
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount_cents bigint not null check (amount_cents <> 0),
  date         date not null,
  note         text,
  created_at   timestamptz not null default now(),
  foreign key (goal_id, user_id) references planlifedrb_dev.goals (id, user_id) on delete cascade
);
create index goal_contributions_goal_idx on planlifedrb_dev.goal_contributions (goal_id);

create table planlifedrb_dev.budgets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month       text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  category    text not null,
  limit_cents bigint not null check (limit_cents > 0),
  unique (user_id, month, category)
);

-- Cofre de senhas (cifrado no servidor; o banco só guarda blobs AES-GCM) ---------------
create table planlifedrb_dev.vault_config (
  user_id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  salt            text not null,
  kdf             jsonb not null,
  wrapped_dek     text not null,
  totp_secret_enc text not null,
  totp_confirmed  boolean not null default false,
  last_totp_step  bigint not null default 0,
  failed_attempts integer not null default 0,
  locked_until    timestamptz,
  rotation_days   integer not null default 90 check (rotation_days between 7 and 730),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table planlifedrb_dev.vault_entries (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data_enc            text not null,
  created_at          timestamptz not null default now(),
  password_changed_at timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index vault_entries_user_idx on planlifedrb_dev.vault_entries (user_id);

create table planlifedrb_dev.vault_recovery_codes (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code_hash text not null,
  used_at   timestamptz
);
create index vault_recovery_user_idx on planlifedrb_dev.vault_recovery_codes (user_id);

-- Notificações ---------------------------------------------------------------------------
create table planlifedrb_dev.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  severity   text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  dedupe_key text not null,
  due_at     timestamptz,
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on planlifedrb_dev.notifications (user_id, read_at);

-- IA ---------------------------------------------------------------------------------------
create table planlifedrb_dev.ai_settings (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  provider    text not null check (provider in ('gemini', 'openai')),
  model       text not null,
  api_key_enc text,
  base_url    text,
  temperature numeric(3, 2) not null default 0.4 check (temperature between 0 and 2),
  updated_at  timestamptz not null default now()
);

create table planlifedrb_dev.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table planlifedrb_dev.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null,
  actions         jsonb,
  created_at      timestamptz not null default now(),
  foreign key (conversation_id, user_id) references planlifedrb_dev.ai_conversations (id, user_id) on delete cascade
);
create index ai_messages_conv_idx on planlifedrb_dev.ai_messages (conversation_id, created_at);

-- updated_at automático nas tabelas que têm a coluna ------------------------------------
create or replace function planlifedrb_dev.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function planlifedrb_dev.touch_updated_at() from public, anon, authenticated;

do $$
declare t text;
begin
  for t in
    select c.table_name from information_schema.columns c
    where c.table_schema = 'planlifedrb_dev' and c.column_name = 'updated_at'
  loop
    execute format('create trigger %I before update on planlifedrb_dev.%I for each row execute function planlifedrb_dev.touch_updated_at()',
                   t || '_touch_updated_at', t);
  end loop;
end $$;

-- =============================================================================
-- RLS obrigatório em TODAS as tabelas do schema (perfis incluída):
--   auth.uid() = user_id  E  allowed_apps do JWT contém 'planlifedrb_dev'
-- (select auth.uid()) em subconsulta = avaliado uma vez por query (recomendação Supabase)
-- =============================================================================
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'planlifedrb_dev'
  loop
    execute format('alter table planlifedrb_dev.%I enable row level security', t);
    execute format('drop policy if exists %I on planlifedrb_dev.%I', t || '_owner', t);
    execute format($p$
      create policy %I on planlifedrb_dev.%I
        for all to authenticated
        using ((select auth.uid()) = user_id
               and ((select auth.jwt()) -> 'app_metadata' -> 'allowed_apps') ? 'planlifedrb_dev')
        with check ((select auth.uid()) = user_id
               and ((select auth.jwt()) -> 'app_metadata' -> 'allowed_apps') ? 'planlifedrb_dev')
    $p$, t || '_owner', t);
  end loop;
end $$;

-- Endurecimento: dados que só o servidor (service_role) pode escrever ----------------------
-- O cofre tem contador de tentativas, bloqueio e anti-replay do 2FA; se o cliente pudesse
-- escrever direto, burlaria essas proteções. A chave da IA é cifrada pelo servidor.
revoke insert, update, delete on planlifedrb_dev.vault_config, planlifedrb_dev.vault_entries,
  planlifedrb_dev.vault_recovery_codes, planlifedrb_dev.ai_settings from anon, authenticated;
-- Perfis: criados só por trigger/RPC; o usuário pode ler e editar nome/fuso, não apagar.
revoke insert, delete on planlifedrb_dev.perfis from anon, authenticated;
revoke update on planlifedrb_dev.perfis from anon, authenticated;
grant update (nome, fuso_horario) on planlifedrb_dev.perfis to authenticated;

notify pgrst, 'reload schema';
