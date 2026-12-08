# ADR 0006 — Reset do Cofre e regeneração dos códigos de recuperação

- **Data:** 2026-12-01 (revisões do dono em 2026-12-02 e 2026-12-03, §1 e §3)
- **Status:** aceito (decisão do dono em 2026-12-01; desenho do CTO)
- **Depende de:** ADR 0001 (`asService`, Supabase Auth), ADR 0002 (sessões do Cofre), ADR 0004 (idempotência), ADR 0005 (versão/flags)
- **Tarefas:** PL-027 (API), PL-028 (front + spec de design)

## Contexto

- A palavra mestre é a única chave que desembrulha a DEK (`vault_config.wrapped_dek`). Esquecê-la hoje
  deixa o usuário **sem saída**: o Cofre fica configurado, não abre e não há como recomeçar
  (`POST /vault/setup` responde 409 "Cofre já configurado").
- Os 8 códigos de recuperação são gerados só no `confirmSetup`. Quem gasta todos (ou suspeita que vazaram)
  não tem como emitir novos.
- O dono decidiu (2026-12-01): **criar o reset** (apagar tudo e reconfigurar do zero) e **permitir gerar novos
  códigos**. Sugestão dele, adotada com refinamentos: reset exige a senha de login + confirmação digitada;
  regenerar exige o Cofre destrancado e invalida os antigos.
- Restrições que não mudam: segredo do Cofre nunca em log nem na IA; tabelas `vault_*` sem escrita do
  cliente (`revoke insert, update, delete ... from anon, authenticated` na migration 003; só `asService`);
  flag nunca enfraquece segurança (ADR 0005 §5).

## Decisão

### 1. `POST /api/vault/reset` — apagar o Cofre e recomeçar

- **Acesso:** login. **Não** exige o Cofre destrancado (o caso de uso é justamente ter esquecido a palavra mestre).
- **Corpo (Zod, `.strict()`):** `{ loginPassword: string (1..1024), confirmation: 'APAGAR COFRE' }`
  (`z.literal`, comparação exata, sem `trim`/caixa). Frase diferente → 400 `VALIDATION_ERROR`.
- **Prova de posse da conta = senha de login** (não basta o access token: uma aba esquecida aberta não pode
  apagar o Cofre). Verificada por uma porta `LoginPasswordVerifier.verify(userId, email, password)`:
  - **Fase SQLite (hoje):** `verifyPassword(loginPassword, users.password_hash)`.
  - **Fase Supabase (após PL-002):** a API chama o GoTrue (`POST <SUPABASE_URL>/auth/v1/token?grant_type=password`
    com a anon key, que é pública) usando o e-mail do JWT; sucesso só se o `user.id` devolvido for igual ao
    `sub` do token. Em seguida revoga a sessão recém-criada (`POST /auth/v1/logout?scope=local` com o access
    token devolvido). **Nenhuma transação aberta durante essas chamadas** (ADR 0001 §2). Nos testes, verificador fake.
  - Senha errada → 401 `INVALID_LOGIN_PASSWORD`.
- **Limite de tentativas:** se existe `vault_config`, erro de senha de login incrementa o **mesmo** contador
  do unlock (`failed_attempts` / `locked_until`, `VAULT_MAX_ATTEMPTS`/`VAULT_LOCK_MINUTES`). Cofre bloqueado →
  423 `VAULT_TEMP_LOCKED` também no reset (o usuário espera o bloqueio passar).
- **Também o limite do login, sempre (decisão do dono, 2026-12-03 — PL-037):** com ou sem `vault_config`, o reset
  usa o limite do login por e-mail (contador, 5 vagas simultâneas e reavaliação depois da verificação; 429 no
  excesso), além do contador do Cofre quando houver Cofre. Motivo: quem tem só uma sessão roubada podia configurar
  um Cofre próprio e zerar o contador do Cofre com unlock ou novos códigos, ganhando palpites sem fim na senha de
  login. Abrir o Cofre ou gerar novos códigos zera **só** o contador do Cofre, nunca o do login. Fase Supabase: o
  limite do provedor de login cumpre o papel do limite do login.
- **Efeitos — numa única transação, `asService`, todo `delete` com `where user_id = $1`:**
  1. `vault_entries`, `vault_recovery_codes`, `vault_config` do usuário;
  2. `vault_sessions` do usuário (fase Postgres; na fase SQLite, `sessions.revokeUser(userId)` após o commit);
  3. `idempotency_keys` do usuário com `route = 'POST /vault/entries'` (o replay apontaria para entrada apagada);
  4. avisos `vault_expired`/`vault_expiring` do usuário;
  5. **aviso in-app de auditoria** (tipo novo `vault_security`, severidade `warning`, link `/vault`,
     `dedupe_key = 'vault-reset:' + <instante ISO>`): "Seu Cofre foi apagado. Configure uma nova palavra mestre
     para voltar a usar." — é o registro visível de que a ação aconteceu (inclusive se não foi o dono).
- **Idempotente por natureza** (estado final = "Cofre vazio"): se não há Cofre, a senha de login ainda é
  verificada e a resposta é a mesma, **sem** novo aviso. Não usa `Idempotency-Key` (não é criação — ADR 0004 §1)
  e o front não faz retry automático; repetir manualmente é seguro.
- **Resposta 200:** o mesmo corpo de `GET /vault/status` (com `configured: false`, `unlocked: false`).
- **Sessões abertas:** toda sessão do Cofre do usuário morre na hora; qualquer aba com `X-Vault-Token` antigo
  passa a receber 423 `VAULT_LOCKED` e, ao consultar `/vault/status`, vê `configured: false` → tela de configuração.
  A sessão de **login** não é afetada.
- Depois do reset, o fluxo `setup` → `setup/confirm` funciona normalmente (nova DEK, novo segredo TOTP, novos
  8 códigos). O usuário precisa **apagar a conta antiga do PlanLifeDRB no app autenticador** e cadastrar a nova.

### 2. `POST /api/vault/recovery-codes` — gerar novos códigos

- **Acesso:** Cofre (login + `X-Vault-Token` válido) **e** reconfirmação no corpo, como já faz `POST /vault/master`:
  `{ masterPassword: string (1..512), totpCode?: /^\d{6}$/, recoveryCode?: string (8..64) }` com `refine`
  exigindo **exatamente um** entre `totpCode` e `recoveryCode`.
  Motivo da reconfirmação: um token de Cofre roubado de uma aba aberta não pode virar um conjunto novo de
  códigos (que dá acesso duradouro ao 2º fator).
- Validação: palavra mestre desembrulha a DEK; TOTP com `step > last_totp_step` (atualiza `last_totp_step`), ou
  código de recuperação ainda não usado. Erro → 401 e incrementa o contador de tentativas do §1 (bloqueio → 423).
- **Efeitos numa transação `asService`:** apaga **todos** os códigos do usuário (usados e não usados) e insere 8
  novos, com o mesmo formato e o mesmo hash de hoje. A geração é extraída para uma função única
  (`issueRecoveryCodes`) usada também pelo `confirmSetup`. Grava aviso `vault_security`
  ("Novos códigos de recuperação foram gerados; os anteriores deixaram de valer",
  `dedupe_key = 'vault-recovery-regen:' + <instante ISO>`).
- **Resposta 200:** `{ recoveryCodes: string[8], recoveryCodesLeft: 8 }` (com o `Cache-Control: no-store` global).
  A sessão do Cofre continua aberta (é renovada como qualquer request do Cofre).
- **Fora do `idempotent()` de propósito:** guardar a resposta guardaria os códigos em claro (proibido) e
  `storeResponse: false` não consegue reproduzi-los. Um reenvio cego **falha sozinho** (o mesmo código TOTP não é
  aceito duas vezes), então não há geração dupla silenciosa. Se a resposta se perder, o front avisa que os códigos
  anteriores podem ter deixado de valer e pede para gerar de novo com um código novo.

### 3. Regras comuns

- **Log:** corpo das rotas `/vault/*` continua fora do log (ADR 0001 §6); `loginPassword`, `masterPassword`,
  `totpCode`, `recoveryCode` e os códigos gerados entram no `redact`. Só um evento estruturado
  (`vault.reset` / `vault.recovery_codes_regenerated`) com `user_id`, sem corpo.
- **IA:** nenhuma ferramenta nova; o assistente não reseta o Cofre nem gera códigos. Nenhum dado destas rotas vai ao provedor.
- **Supabase/RLS:** **nenhuma migration nova** é necessária. `notifications.type` é texto livre; `vault_*`
  continuam sem escrita para `authenticated` e são tocadas só via `asService` com filtro explícito de `user_id`.
  `vault_sessions` (PL-007) e `idempotency_keys` (PL-016) entram nos efeitos quando existirem.
- **Decisão do dono (2026-12-02) — o bloqueio fecha o Cofre aberto:** quando as tentativas erradas disparam o
  bloqueio temporário, seja a origem unlock, reset ou novos códigos (e, desde 2026-12-03, troca da palavra mestre e
  confirmação da configuração), todas as sessões do Cofre daquele usuário são
  revogadas. O token antigo passa a dar 423 `VAULT_LOCKED` e não volta a valer quando o bloqueio termina; a sessão
  de login continua válida e os Cofres de outros usuários não são afetados. `POST /vault/recovery-codes` verifica
  o bloqueio antes do token e por isso responde 423 `VAULT_TEMP_LOCKED` (com o horário) enquanto ele durar.
- **Contagem sob concorrência (BUG-QA-E1):** o contador é incrementado no SQL, sobre o valor atual da linha, e o
  `WHERE` ignora linhas com bloqueio vigente (nunca regravado nem limpo). O bloqueio é reavaliado depois de toda
  espera de verificação, antes de aceitar a credencial. No porte para Postgres o mesmo `UPDATE ... RETURNING`
  vale; como há várias instâncias, a aceitação também depende do `UPDATE` condicional que zera o contador.
- **Limite no `POST /vault/setup` (PL-036, 2026-12-03):** a recusa da palavra mestre igual à senha de login responde se um
  palpite é a senha. Por isso a rota usa o limite do login (mesmo contador e mesmas vagas) e passa a poder responder 429.
  Cada palavra nova conta, coincida ou não; nada na rota zera o contador; repetir a palavra da configuração pendente não
  conta. O corpo não muda: pedir a senha de login no setup foi descartado por ora (mais um campo, sem necessidade).
  Custo aceito: 5 palavras diferentes em 15 min bloqueiam também o login.
- **Decisão do dono (2026-12-03) — palavra mestre com limite em todas as rotas (PL-038):** `POST /vault/master` e
  `POST /vault/setup/confirm` contam no contador do Cofre, o mesmo do unlock (inclusive em paralelo), e o bloqueio
  fecha o Cofre aberto como acima. Palavra errada e palavra certa com código errado dão **a mesma resposta**
  (401 `VAULT_INVALID_CREDENTIALS`, mesmo texto, `attemptsLeft`/`lockedUntil`): nenhuma resposta denuncia acerto
  parcial. Em `/master`, o bloqueio é conferido antes do token (423 `VAULT_TEMP_LOCKED`, como em novos códigos), e a
  nova palavra é recusada se for igual à senha de login (400); essa comparação só acontece depois de palavra e
  código atuais aceitos e conta no limite do login. A troca só re-embrulha a chave se ela ainda for a conferida.
- **Decisão do dono (2026-12-03) — `setup/confirm` só confirma o que conferiu:** depois da espera do scrypt, a
  confirmação relê a configuração e grava com `WHERE wrapped_dek = <conferida> AND totp_confirmed = 0`. Se outro setup
  (ou um reset) a trocou, responde 409 `VAULT_SETUP_CHANGED`, sem confirmar, sem sessão e sem códigos; o front volta à
  etapa 1. Antes, a confirmação podia marcar como confirmada uma configuração cuja chave a sessão devolvida não
  abria (perda de acesso aos dados).
- **Códigos de erro 401:** credencial do Cofre errada é `VAULT_INVALID_CREDENTIALS` em todas as rotas do Cofre
  (inclusive `setup/confirm` e `master`) e `INVALID_LOGIN_PASSWORD` no reset. `UNAUTHORIZED` fica só para sessão
  de login ausente ou expirada, e é o que faz o front deslogar.
- **Sem feature flag:** é recurso de segurança/recuperação, entra por deploy (ADR 0005 §5–§6).
- **Versão:** rotas aditivas → **MINOR** (ADR 0005 §1).

## Alternativas consideradas

- **Reset só com o access token (sem senha de login)** — aba esquecida aberta apagaria o Cofre. **Rejeitada.**
- **Reset com palavra mestre + 2FA** — inútil: quem esqueceu a palavra mestre não consegue. **Rejeitada.**
- **Reset por link enviado por e-mail** — depende de SMTP/rotas de e-mail que só chegam na 1.0.0 com o Supabase;
  a senha de login já prova posse da conta. Pode ser somado depois. **Adiada.**
- **Reautenticação por JWT "fresco" (claim `amr` com horário do login por senha ≤ 5 min)** — evita a senha
  passar pela API, mas depende da semântica do `amr` no refresh do Supabase (não confirmada) e exige o front
  refazer o login antes. **Rejeitada por ora**; reavaliar no PL-002 se o GoTrue direto der problema.
- **Recuperar a palavra mestre (escrow da DEK com `APP_SECRET`)** — quebra a promessa "nem o PlanLifeDRB lê seu
  Cofre". **Rejeitada.**
- **Regenerar códigos só com o Cofre destrancado, sem reconfirmar** — token roubado viraria acesso duradouro. **Rejeitada.**
- **Tabela de auditoria própria** — mais schema e RLS para um sistema pessoal; o aviso in-app + o evento no log
  cobrem o caso. **Rejeitada** por ora.
- **Reset "suave" (manter entradas cifradas para recuperar depois)** — sem a palavra mestre a DEK é irrecuperável;
  guardar lixo cifrado não ajuda ninguém. **Rejeitada.**

## Consequências

- O usuário que esquece a palavra mestre tem saída, ao custo explícito de perder as senhas guardadas.
- Na fase Supabase a API passa a fazer **uma** chamada ao GoTrue nesta rota (rara) e precisa da anon key no
  servidor (pública; já existe para o front). A senha de login trafega pela nossa API nesta rota — coberta pelo `redact`.
- Lacuna conhecida: **trocar o app autenticador** (celular perdido sem códigos restantes) continua sem fluxo
  próprio; hoje a saída é o reset. Fica para item futuro (PL-034).
- `docs/produto/guia.md` (FAQ) e `docs/produto/version.md` (rotas e Segurança) mudam na entrega.
