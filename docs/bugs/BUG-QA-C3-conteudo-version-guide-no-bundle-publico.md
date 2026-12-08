# BUG — Conteúdo das páginas /version e /guide fica no bundle JS público (acessível sem login)

- **Severidade:** média (decisão do dono/CTO: aceitar ou carregar sob demanda)
- **Área:** web
- **Tarefa relacionada:** PL-025 (ADR 0005 §7: "só logado")
- **Status:** VERIFICADO — verificado pelo QA em 2026-12-01: "Onde mexer"/"Rotas da API" só em Version-*.js, "Esqueci a palavra mestre" só em Guide-*.js, nenhum no index-*.js; login não baixa os chunks; após login baixa sob demanda; falha de chunk mostra aviso + Recarregar e recupera. (histórico: corrigido pelo dev-senior, aguardando QA (dev-senior, 2026-12-01: rotas /version e /guide com `React.lazy`; conteúdo só nos chunks `Version-*.js`/`Guide-*.js`; guarda no `vite.config.ts` falha o build se `docs/produto/*.md` entrar no bundle inicial))

## Passos para reproduzir
1. Sem login, abrir /version: a tela de entrada aparece (ok).
2. Baixar o JS publicado (`/assets/index-*.js`, também no `dist/`) e procurar por "Onde mexer" ou "Rotas da API".

## Esperado
O que é "atrás do login" não é entregue a visitantes anônimos.

## Obtido
`version.md` e `guia.md` são importados com `?raw` e entram no bundle principal: o mapa de rotas da API, a arquitetura de produção e o mapa de arquivos ("Onde mexer") ficam legíveis por qualquer pessoa que baixe o JS. Não há segredo nem caminho de máquina, mas o `/api/version` foi protegido por login justamente para não expor informação (ADR 0005), e a página inteira vai pública.
Sugestão: `import()` dinâmico das páginas (chunk só pedido após login; a Vercel ainda serviria o arquivo a quem souber a URL, então o ganho é de obscuridade) ou aceitar e registrar no ADR. Efeito colateral bom: bundle menor (hoje 549 kB, aviso do Vite).

## Ambiente
Build de produção (`npm run build:web`), 0.1.1.
