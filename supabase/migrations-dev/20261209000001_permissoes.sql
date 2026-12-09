-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261209000001_permissoes.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- Permissões por usuário (ADR 0008). Primeira: `docs_codigo`, que libera a página
-- /docfilescode (telas, campos e o código atual de cada arquivo).
-- Ninguém se concede permissão pelo app: não há política de escrita. Conceder e
-- revogar é só pelo SQL Editor do Supabase (service role).
-- =============================================================================

create table planlifedrb_dev.permissoes (
  user_id      uuid        not null references auth.users on delete cascade,
  permissao    text        not null check (permissao in ('docs_codigo')),
  concedida_em timestamptz not null default now(),
  primary key (user_id, permissao)
);
alter table planlifedrb_dev.permissoes enable row level security;
revoke all on planlifedrb_dev.permissoes from anon, authenticated;
grant select on planlifedrb_dev.permissoes to authenticated;

-- cada usuário só enxerga as próprias permissões (mesma checagem das outras tabelas);
-- sem política de insert/update/delete: authenticated não grava aqui
create policy permissoes_select_own on planlifedrb_dev.permissoes
  for select to authenticated
  using ((select auth.uid()) = user_id
         and ((select auth.jwt()) -> 'app_metadata' -> 'allowed_apps') ? 'planlifedrb_dev');

notify pgrst, 'reload schema';
