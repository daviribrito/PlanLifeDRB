-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261229000001_caderno_preto.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- Caderno Preto: caderno pessoal para guardar o que o usuário quer conversar,
-- anotar ou idealizar. Uma linha por página.
--
-- kind: 'conversar' (assunto para levar a alguém), 'anotar' (nota) ou 'ideia'.
-- pinned: fixada no topo da lista. archived: guardada fora da lista principal.
-- Mesmo RLS das outras tabelas do app (dono + allowed_apps); a API acessa pela
-- service role e sempre filtra por user_id.
-- =============================================================================

create table planlifedrb_dev.notebook_notes (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  title      text        not null default '' check (length(title) <= 200),
  body       text        not null default '' check (length(body) <= 100000),
  kind       text        not null default 'anotar' check (kind in ('conversar', 'anotar', 'ideia')),
  pinned     boolean     not null default false,
  archived   boolean     not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notebook_notes_user_idx on planlifedrb_dev.notebook_notes (user_id, archived, pinned desc, updated_at desc);

create trigger notebook_notes_touch_updated_at before update on planlifedrb_dev.notebook_notes
  for each row execute function planlifedrb_dev.touch_updated_at();

alter table planlifedrb_dev.notebook_notes enable row level security;
create policy notebook_notes_owner on planlifedrb_dev.notebook_notes
  for all to authenticated
  using ((select auth.uid()) = user_id
         and ((select auth.jwt()) -> 'app_metadata' -> 'allowed_apps') ? 'planlifedrb_dev')
  with check ((select auth.uid()) = user_id
         and ((select auth.jwt()) -> 'app_metadata' -> 'allowed_apps') ? 'planlifedrb_dev');

notify pgrst, 'reload schema';
