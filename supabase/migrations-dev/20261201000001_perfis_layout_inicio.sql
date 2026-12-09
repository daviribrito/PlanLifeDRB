-- GERADO por supabase/scripts/render-dev.ts a partir de migrations/20261201000001_perfis_layout_inicio.sql — NÃO EDITE.
-- Schema de homologação planlifedrb_dev (ADR 0007). Aplique no Supabase depois da migration original.

-- =============================================================================
-- PlanLifeDRB: layout da tela de Início salvo no perfil (PL-023)
--
-- Formato (fonte da verdade: apps/api/src/lib/home-layout.ts — mudou lá, mude aqui):
--   '<versão>:<pares>', ex.: '1:A0B5C1D4'
--   par = letra A–Z (widget) + 1 dígito hex minúsculo (tamanho em 4 bits:
--         bits 0–1 = colunas extras, bits 2–3 = linhas extras)
--   ordem dos pares = ordem na tela; widget ausente = oculto; sem letras repetidas.
--   NULL = layout padrão. '1:' = todos os widgets ocultos.
-- =============================================================================

alter table planlifedrb_dev.perfis
  add column if not exists layout_inicio text;

alter table planlifedrb_dev.perfis
  drop constraint if exists perfis_layout_inicio_formato;

-- 1ª regex: estrutura da versão 1 (no máximo 26 pares → 54 caracteres).
-- 2ª regex: letra repetida. Como o tamanho é hex MINÚSCULO, uma maiúscula que se repete em
-- qualquer posição só pode ser o mesmo código de widget duas vezes.
alter table planlifedrb_dev.perfis
  add constraint perfis_layout_inicio_formato check (
    layout_inicio is null
    or (layout_inicio ~ '^1:([A-Z][0-9a-f]){0,26}$' and layout_inicio !~ '([A-Z]).*\1')
  );

-- O usuário edita o próprio layout direto pelo PostgREST (RLS de perfis já restringe à própria
-- linha). GRANT de coluna é aditivo: continua valendo o update (nome, fuso_horario) da migração 003.
grant update (layout_inicio) on planlifedrb_dev.perfis to authenticated;

notify pgrst, 'reload schema';
