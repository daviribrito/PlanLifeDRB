# ADR 0007 — Schema de homologação no mesmo projeto Supabase

- **Data:** 2026-12-09
- **Status:** aceito (decisão do dono em 2026-12-09)
- **Depende de:** ADR 0001 (Supabase + Vercel), migration do ecossistema (um schema por app)

## Contexto

- A branch `dev` gera deploy de preview na Vercel para homologar antes do `main` (produção).
- O dono quer **um único projeto Supabase**. Sem separação, o preview gravaria no banco de produção.
- A primeira ideia foi criar tabelas `_dev` (ex.: `routine_dev`) separadas por RLS. Foi descartada:
  o RLS filtra linhas de uma tabela, não escolhe a tabela. Cada uma das ~160 consultas da API e do front
  precisaria de uma versão `_dev`, e esquecer uma faria o dev gravar na produção.
- O ecossistema já foi desenhado com **um schema por app**, e o slug do app em `ecossistema.apps` é o nome
  do schema (`criar_perfil` e `vincular_app` usam `format('%I.perfis', slug)`).

## Decisão

1. **Homologação usa o schema `planlifedrb_dev`**, registrado como mais um app do ecossistema
   (`ecossistema.apps.slug = 'planlifedrb_dev'`), com as mesmas tabelas, RLS, GRANTs e RPCs de `planlifedrb`.
2. **O código continua escrito com `planlifedrb`.** A troca acontece num ponto só:
   - **API:** `DB_SCHEMA` (padrão `planlifedrb`). `PgDatabase`/`PGliteDatabase` reescrevem `planlifedrb.<objeto>`
     para o schema configurado em toda consulta (`apps/api/src/db/schema.ts`). O hook de auth exige o slug do
     ambiente em `allowed_apps`.
   - **Front:** `VITE_DB_SCHEMA` (padrão `planlifedrb`) define o schema do cliente Supabase e o `APP_SLUG`
     (`origin_app`, `allowed_apps`, RPC `vincular_usuario_existente`).
   - Os dois só aceitam `planlifedrb` ou `planlifedrb_<sufixo>`; a API recusa outro valor no boot e o front
     cai no padrão.
3. **Migrations:** `supabase/migrations-dev/` é gerado por `npm run render:dev -w supabase`, trocando a
   palavra `planlifedrb` por `planlifedrb_dev` em cada migration (a do ecossistema, compartilhada, fica de fora).
   Um teste do `supabase` falha se a pasta estiver desatualizada; o CI roda esse teste.
4. **Contas:** o `auth.users` é único no projeto. A mesma conta entra nos dois ambientes, mas precisa ser
   vinculada ao dev uma vez ("Criar conta / ativar" no preview com a mesma senha), como qualquer app novo do
   ecossistema. Dados, perfil e aceite de termos ficam separados.
5. **Variáveis na Vercel:** Preview recebe `DB_SCHEMA=planlifedrb_dev` e `VITE_DB_SCHEMA=planlifedrb_dev`,
   além de `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` e um `APP_SECRET` próprio. Production não precisa de
   nada novo: sem as variáveis, vale `planlifedrb`.

## Consequências

- Preview e produção compartilham o mesmo Postgres (cota, desempenho, `auth.users`, Storage), mas não os dados
  do app. Uma consulta sem o prefixo `planlifedrb.` não seria reescrita: toda consulta da API já é qualificada,
  e isso precisa continuar assim.
- Toda migration nova exige rodar `render:dev` e aplicar no Supabase os dois arquivos (o original e o de
  `migrations-dev/`).
- O schema `planlifedrb_dev` precisa estar em **Exposed schemas** na API do Supabase para o front funcionar.
- Os crons da Vercel só rodam em produção; o dev não gera notificações agendadas.
- Se um dia a homologação precisar de isolamento total (outro `auth.users`, outra cota), o caminho é um segundo
  projeto Supabase; o `DB_SCHEMA` continua valendo.
