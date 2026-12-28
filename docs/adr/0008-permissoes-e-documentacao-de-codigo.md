# ADR 0008 — Permissões por usuário e página de documentação de código

- **Data:** 2026-12-09
- **Status:** aceito (pedido do dono em 2026-12-09)
- **Depende de:** ADR 0001 (Supabase + Vercel), ADR 0007 (schema por ambiente)

## Contexto

- O dono quer uma página `/docfilescode` que mostre, tela por tela e campo por campo, qual arquivo faz cada
  parte (por exemplo: a mensagem do assistente está em `AiAssistant.tsx` e vai para `POST /api/ai/chat`),
  com telas animadas e o código **atual**.
- A página não é para qualquer usuário: só para quem tiver permissão, começando pelo próprio dono.
- Até aqui o app não tinha nenhum conceito de papel ou permissão: todo usuário logado via as mesmas telas.

## Decisão

1. **Tabela `planlifedrb.permissoes (user_id, permissao)`**, com `CHECK` na lista de permissões conhecidas.
   A primeira é `docs_codigo`. RLS ligado; o usuário só **lê** as próprias linhas; não existe política de
   escrita para `authenticated`. Conceder ou revogar é só pelo SQL Editor do Supabase (service role).
   - Descartado: coluna em `perfis`. A política de `UPDATE` de `perfis` deixa o usuário editar a própria linha,
     então ele poderia se dar permissão pelo PostgREST.
   - Descartado: lista de e-mails em variável de ambiente. Exige redeploy para mudar e põe dado pessoal na config.
2. **A API é quem barra.** `/api/devdocs/*` tem um `preHandler` que exige `docs_codigo` (403 `FORBIDDEN`).
   O `/api/auth/me` devolve `permissions`, e o front só usa isso para esconder o link e a rota.
3. **Código atual lido do repositório, não copiado.** O manifesto
   (`apps/api/src/modules/devdocs/manifest.ts`) liga cada campo a trechos de arquivo por **âncora de texto**,
   não por número de linha. A API lê o arquivo na hora e devolve o trecho a partir da âncora, com o número
   real da linha. Na Vercel, `includeFiles` em `vercel.json` empacota `apps/{web,api}/src/**` junto da função.
4. **Só arquivos citados no manifesto podem ser abertos** (`ALLOWED_FILES`), sempre `.ts`/`.tsx` de
   `apps/web/src` ou `apps/api/src`. Nada de `.env`, chaves ou caminho arbitrário; `..` é recusado.
5. **O teste do manifesto falha se uma âncora sumir** (`apps/api/test/devdocs.test.ts`). Mudou uma tela,
   atualize o manifesto no mesmo commit.
6. **Deploy antes da migration não derruba o app:** se a tabela ainda não existe (SQLSTATE `42P01`), ninguém
   tem permissão extra e o resto segue funcionando.
7. **Cada campo diz quais tabelas do banco lê e grava** (`tables` no manifesto, catálogo `TABLES` com o que
   cada tabela guarda), para ajudar no suporte e nos ajustes. É obrigatório em todo campo que chama a API
   (`[]` quando não usa o banco). A página mostra os nomes com o schema do ambiente (`planlifedrb` ou
   `planlifedrb_dev`, ADR 0007) e lembra que toda chamada logada também lê `perfis` e conta em `rate_limits`.
   O teste falha se uma tabela citada não existir nas migrations ou se um campo com API não listar as tabelas.
   O catálogo também traz as colunas de cada tabela (o teste confere com as migrations) e toda tabela do app precisa
   aparecer em algum campo, ou numa lista de exceções com o motivo. `GET /api/devdocs/tables` devolve o índice por
   tabela (a visão **Tabelas do banco** da página).

## Consequências

- Conceder acesso a alguém é uma linha de SQL (ver `supabase/README.md`), sem deploy.
- O repositório é público; a permissão protege a experiência da página e a rota da API, não o sigilo do código.
- Novas permissões: acrescentar no `CHECK` da tabela (migration nova), em `lib/permissions.ts` e no front.
