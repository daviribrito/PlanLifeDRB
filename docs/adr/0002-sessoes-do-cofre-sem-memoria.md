# ADR 0002 — Sessões do Cofre sem memória (serverless)

- **Data:** 2026-11-30
- **Status:** aceito; implementado em 2026-12-10 (`apps/api/src/modules/vault/vault-session.ts`, INC-10 em `docs/cronologia.md`)
- **Depende de:** ADR 0001

## Contexto

Hoje `VaultSessionStore` guarda a DEK (chave de dados do Cofre) num `Map` em memória, indexado por
`sha256(token)`, com expiração deslizante de `VAULT_SESSION_MINUTES` (10) e uma sessão por usuário.
Na Vercel, requests do mesmo usuário caem em instâncias diferentes e instâncias morrem a qualquer momento:
o Cofre "trancaria" aleatoriamente ou não abriria nunca.

Requisitos que não podem regredir: DEK nunca em texto claro em disco/banco; senha mestre + 2FA para abrir;
"trancar" revoga na hora; expiração deslizante; uma sessão por usuário; nada disso em log.

## Decisão

Nova tabela `planlifedrb.vault_sessions` (migration nova, PL-007):

| coluna | tipo | nota |
|---|---|---|
| `user_id` | uuid PK → `auth.users` | uma sessão por usuário (upsert substitui a anterior) |
| `token_hash` | text | `sha256(token)` |
| `dek_enc` | text | DEK cifrada com AES-256-GCM |
| `expires_at` | timestamptz | deslizante |
| `created_at` | timestamptz | |

- RLS habilitado como em todas as tabelas, e **`revoke all` de `anon` e `authenticated`** (nem leitura): só o
  servidor (`asService`) toca nela.
- No unlock: `token = randomToken(32)` (vai só para o cliente, como hoje, no `X-Vault-Token`);
  `sessionKey = HMAC-SHA256(subKey(APP_SECRET, 'vault-session'), token)`;
  `dek_enc = encryptBuffer(dek, sessionKey, aad = 'vault-session:' + userId)`.
- A cada request do Cofre: busca por `user_id`, compara `token_hash` em tempo constante, checa `expires_at`,
  deriva `sessionKey`, decifra a DEK, atualiza `expires_at = now + TTL`, e **zera o buffer da DEK** ao fim do request.
- Trancar / trocar senha mestre / desativar Cofre / **reset do Cofre (ADR 0006)**: `delete` da linha.
  O reset apaga a sessão na mesma transação que apaga `vault_config`, `vault_entries` e
  `vault_recovery_codes`. Gerar novos códigos de recuperação (ADR 0006 §2) **não** encerra a sessão.
- **Decisão do dono (2026-12-02):** o bloqueio temporário por tentativas erradas também faz `delete` da linha do
  usuário, na mesma transação que grava `locked_until` (ADR 0006 §3). O login não é afetado.
- Limpeza de linhas expiradas: cron diário (ADR 0003) e também oportunisticamente no próprio acesso.

Abrir o Cofre exige **três** coisas ao mesmo tempo: a linha no banco, o `APP_SECRET` do env e o token do
cliente. Vazamento do banco (backup, SQL Editor) não basta; vazamento do env não basta.

## Alternativas consideradas

- **Token stateless (DEK cifrada com APP_SECRET dentro do próprio token, estilo JWE):** sem tabela, mas
  "trancar" não revoga (o token continua válido até expirar), expiração deslizante exige reemitir token a cada
  request, e `APP_SECRET` + token roubado bastam. **Rejeitada.**
- **Exigir senha mestre a cada request / derivar no cliente:** scrypt N=2^15 por request é caro em serverless
  e muda o front e o modelo de ameaça. **Rejeitada** por ora.
- **Redis/KV externo (Upstash):** mais um provedor e mais um segredo, sem ganho de segurança sobre a tabela. **Rejeitada.**

## Consequências

- Uma escrita (`update expires_at`) por request do Cofre — aceitável.
- `VaultSessionStore` vira um serviço assíncrono com a mesma interface lógica (`create`, `touch`, `revoke`,
  `revokeUser`, `isUnlocked`, `expiresAt`); os testes de vault atuais devem passar sem mudar o contrato HTTP.
- Trocar o `APP_SECRET` tranca todos os Cofres (efeito colateral aceitável) e invalida as chaves de IA
  salvas (efeito sério — documentar rotação antes de fazê-la).
