# Spec de UX/UI — Reset do Cofre e novos códigos de recuperação (PL-028)

- **Autor:** designer-ux-ui · **Data:** 2026-12-01 · **Status:** pronta para implementação
- **Implementa:** dev-senior (`apps/web`) · **Valida:** qa
- **Contrato:** ADR 0006 (`POST /api/vault/reset`, `POST /api/vault/recovery-codes`) · backlog PL-027 / PL-028
- **Base visual:** `apps/web/DESIGN.md` ("The Native Citizen"), `apps/web/PRODUCT.md` (princípio 4: "Security is felt, not fought")
- **Telas afetadas:** Cofre trancado, Cofre aberto, Configuração do Cofre (setup), Ajustes → Cofre de senhas

---

## 1. Objetivo e princípios

Hoje, quem esquece a palavra mestre fica com um Cofre que não abre, e quem gasta os 8 códigos de recuperação não consegue emitir novos. Esta spec define duas saídas:

| Ação | Natureza | Tom visual |
|---|---|---|
| **Apagar Cofre e começar de novo** | Destrutiva, irreversível, rara | Vermelho de perigo (`--danger`), escondida atrás de uma explicação e de duas provas (senha de login + frase digitada) |
| **Gerar novos códigos de recuperação** | Manutenção de segurança, construtiva, com efeito colateral (invalida os antigos) | Ação normal em índigo; aviso em laranja do Cofre (`--warning` = `--c-vault`) |

Princípios aplicados:
1. **O caminho menos destrutivo aparece antes.** A folha de reset lembra que, se o problema for só o celular, existe o código de recuperação.
2. **Fricção proporcional ao dano.** Reset: explicação + senha de login + frase digitada. Novos códigos: palavra mestre + código, e nada além disso.
3. **Nada some sem aviso.** O usuário sempre sabe o que vai ser apagado (com contagem) e, depois, o que aconteceu (aviso in-app `vault_security` + nota na tela de configuração).
4. **Códigos aparecem uma vez.** Ficam só no estado do componente, nunca em cache, storage ou URL.

---

## 2. Onde cada ação mora (arquitetura de informação)

```
Cofre (aba /vault)
├── Trancado ─────────────── [Destrancar]  (primária)
│                             "Perdi o celular — usar código de recuperação"  (plain, dentro do card)
│                             "Esqueci a palavra mestre"  (plain, FORA do card, abaixo)  ──► Folha RESET (origem: esqueci)
├── Aberto ───────────────── Rodapé da lista: "Códigos de recuperação · N de 8"  [Gerar novos]  ──► Folha NOVOS CÓDIGOS
│                             Faixa de aviso quando N ≤ 2 (ver §5.1)
└── Não configurado ──────── Setup (3 passos) — recebe a nota pós-reset (§4.6)

Ajustes (/settings) → card "Cofre de senhas" (só quando configurado)
├── Prazo de troca (já existe)
├── Linha "Códigos de recuperação" · N de 8 disponíveis  [Gerar novos códigos]
│       Cofre aberto  → abre a Folha NOVOS CÓDIGOS ali mesmo
│       Cofre trancado → navega para /vault (destrancar) e, ao destrancar, abre a folha
└── Zona de perigo (hairline acima)  [Apagar Cofre e começar de novo]  ──► Folha RESET (origem: ajustes)
```

**Quanto o destrutivo fica escondido:**
- Na tela trancada o link diz o problema do usuário ("Esqueci a palavra mestre"), não a solução destrutiva. Ele é um link discreto abaixo do card; nunca um botão vermelho na tela principal.
- Em Ajustes, o botão vermelho fica na **zona de perigo** (último bloco do card, separado por hairline, padrão `.danger-zone` já usado em Hábitos), com uma frase que explica a consequência.
- O botão que realmente apaga só existe dentro da folha, e só libera com as duas provas.
- O assistente de IA não tem nenhuma dessas ações (ADR 0006 §3), então a UI não mostra atalho no chat.

---

## 3. Componentes (reaproveitar e o que é novo)

| Componente | Origem | Uso aqui |
|---|---|---|
| `Sheet` | `components/ui.tsx` | As duas folhas. **Precisa de uma prop nova `dismissible?: boolean`** (padrão `true`): com `false`, esconde o X e ignora Esc e clique no scrim. Usada no envio (reset e regeneração) e na exibição dos códigos antes do "Guardei". |
| `OtpInput` | `pages/Vault.tsx` | Código de 6 dígitos na regeneração (mesmo do destrancar, com o shake). Extrair para `components/vault/` se for usado em 2 arquivos. |
| `Check` | `components/ui.tsx` | Caixa "Guardei os códigos em um lugar seguro". |
| `.btn.primary` / `.btn` / `.btn.destructive` / `.btn.plain` / `.btn.tinted` | `app.css` | Conforme cada passo. Nas folhas destes fluxos os botões do rodapé usam `.lg` (44px) para toque. |
| `.field`, `.hint`, `.form-error` | `app.css` | Campos, dicas e erros. |
| `.danger-zone` | `screens.css` | Zona de perigo em Ajustes. |
| `.recovery` | `screens.css` | Grade dos 8 códigos (2 colunas, mono). |
| **`RecoveryCodes` (novo, extraído)** | do passo 3 do `VaultSetup` | Um só componente para o setup e a regeneração (§6). Não duplicar. |
| **`ResetVaultSheet` (novo)** | — | Folha do reset, com prop `origin: 'forgot' \| 'settings'`. |
| **`RegenerateCodesSheet` (novo)** | — | Folha da regeneração, 2 passos. |
| **`.notice` (novo, proposta para o DESIGN.md)** | — | Caixa de aviso dentro de folha/card: 12px de raio, padding 12px 14px, ícone 18px + texto callout, fundo = tom `-ring` a 12% sobre `--surface` (mesma fórmula do `.alert-strip`), ícone e título no tom de texto. Variantes: `.notice.danger` (`--danger`), `.notice.warning` (`--warning`), `.notice.success` (`--success`), `.notice.info` (`--info`). Cumpre a Tinted Wash Rule e a Semantic Layer Rule; o corpo do texto fica em `--label` para contraste. |

**Ícones (lucide, tamanhos permitidos):** `TriangleAlert` 18px (perigo/aviso), `KeyRound` 18px (códigos), `Copy` 16px, `Download` 16px, `Check` 16px (copiado/frase confere), `CircleCheck` 18px (sucesso), `LockKeyhole` (Cofre, já é o glifo do módulo). Nenhum `strokeWidth` em JSX.

**Proposta de mudança no DESIGN.md (para o designer registrar quando a implementação entrar):** documentar `.notice` em *Components → Cards / Containers* e a regra "o botão final de uma ação irreversível é `.btn.destructive` e nunca recebe o foco inicial".

---

## 4. Fluxo A — Apagar o Cofre e começar de novo

### 4.1 Pontos de entrada

**Cofre trancado** (`VaultUnlock`): abaixo do card do formulário, centralizado:

> `Esqueci a palavra mestre`

- `.btn.plain.sm` (índigo, é navegação para ajuda, não é destrutivo em si), `min-height: 44px` no celular.
- Sempre visível quando o Cofre está configurado e trancado, inclusive com bloqueio por tentativas (a folha explica o bloqueio, §4.4).

**Ajustes → Cofre de senhas → zona de perigo** (só com `configured: true`, Cofre trancado ou aberto):

> Texto (footnote, `--label-2`): "Apaga todas as senhas guardadas, a palavra mestre e os códigos de recuperação. Não dá para desfazer."
> Botão `.btn.destructive`: `Apagar Cofre e começar de novo`

### 4.2 A folha — layout

Título da folha (`Sheet title`, também o `aria-label` do diálogo):
- origem `forgot`: **"Esqueci a palavra mestre"**
- origem `settings`: **"Apagar o Cofre"**

Corpo, de cima para baixo:

1. **Só na origem `forgot`** — parágrafo body:
   > "Lembrou? Feche e tente de novo. Se o problema é o celular, use **Perdi o celular — usar código de recuperação** na tela anterior."

2. **`.notice.danger`** (ícone `TriangleAlert`), com `id="reset-warning"`:
   > **Não é possível recuperar a palavra mestre.**
   > Você pode apagar o Cofre e configurar de novo — **todas as senhas guardadas serão apagadas para sempre.**

   Linha de contagem logo abaixo, dentro do notice, em tabular:
   - `entryCount > 0`: "Serão apagadas **{n} senha(s) guardada(s)** e os códigos de recuperação." (singular/plural correto: "1 senha guardada" / "12 senhas guardadas")
   - `entryCount === 0`: "O Cofre está vazio: só a configuração e os códigos serão apagados."

3. **"O que acontece depois"** — lista curta (callout, `--label-2`):
   - "O Cofre tranca em todas as abas e aparelhos."
   - "Você configura uma nova palavra mestre e um novo app autenticador."
   - "Sua conta e os outros módulos (rotina, hábitos, finanças) não mudam."

4. **Campo "Senha de login"**
   - `<input type="password" autocomplete="current-password">`, recebe o foco inicial (o `Sheet` já foca o primeiro input).
   - Dica (`.hint`): "A mesma que você usa para entrar no PlanLifeDRB."

5. **Campo "Digite APAGAR COFRE para confirmar"**
   - Rótulo visível com a frase em mono/semibold: `Digite <b class="num">APAGAR COFRE</b> para confirmar`.
   - `<input type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" autocorrect="off">`. Colar é permitido (a frase é contra acidente, não um teste).
   - Comparação **exata** no front: `value === 'APAGAR COFRE'` (sem `trim`, sem mudar caixa — igual ao `z.literal` da API). O valor nunca é transformado.
   - Dica dinâmica (`.hint`, `aria-live="polite"`):
     - vazio: "O botão Apagar Cofre libera quando a frase estiver exata."
     - preenchido e diferente (mostrar só após o primeiro blur ou 1 s sem digitar): "Digite exatamente APAGAR COFRE, em maiúsculas e com um espaço."
     - igual: ícone `Check` 16px em `--success` + "Frase confere."

6. **Erro** (`.form-error`, `role="alert"`) logo acima do rodapé, quando houver (§4.4).

Rodapé (`.sheet-foot`):
- Desktop: alinhado à direita — `[Cancelar]` (`.btn.lg`) `[Apagar Cofre]` (`.btn.destructive.lg`).
- Celular (< 720px): coluna, largura total — `Apagar Cofre` em cima, `Cancelar` embaixo.
- `Apagar Cofre` **nunca** recebe o foco inicial e só fica habilitado com: senha não vazia **e** frase exata **e** sem bloqueio ativo **e** sem envio pendente.

### 4.3 Habilitação do botão — acessível

Para leitores de tela encontrarem o botão e entenderem por que ele não age, usar `aria-disabled="true"` (não `disabled`) enquanto as condições não forem cumpridas, com `aria-describedby` apontando para a dica da frase. O `onSubmit` ignora o envio se não estiver liberado. Visual igual ao disabled do DS (45% de opacidade). Enter em qualquer campo só envia se liberado.

### 4.4 Estados

| Estado | Gatilho | O que a UI faz | Texto exato |
|---|---|---|---|
| **Padrão** | folha aberta | Campos vazios, botão `aria-disabled`, foco em "Senha de login". | — |
| **Pronto** | senha + frase exata | Botão habilitado; dica "Frase confere." | — |
| **Enviando** | submit | Botão vira spinner + "Apagando…"; campos `readOnly`; `Sheet dismissible={false}` (sem X, Esc e scrim ignorados); segundo Enter ignorado (trava por `useRef`, não só pelo estado). Sem retry automático. | "Apagando…" |
| **Senha errada** | 401 `INVALID_LOGIN_PASSWORD` | Limpa só a senha (mantém a frase), foco volta para a senha, shake do card desligado aqui (o shake é do OTP). Se `details.attemptsLeft` vier: acrescenta. | "Senha de login incorreta." · com tentativas: "Senha de login incorreta · {n} tentativa(s) restante(s)." |
| **Bloqueio temporário** | 423 `VAULT_TEMP_LOCKED`, ou 401 com `details.lockedUntil`, ou `status.lockedUntil` já preenchido ao abrir a folha | `.notice.warning` no topo do formulário, campos e botão desabilitados. Um timer reabilita sozinho quando o horário passa (refaz `GET /vault/status`). | "Muitas tentativas. Por segurança, o Cofre está bloqueado até **{HH:mm}**. Tente de novo depois desse horário." |
| **Validação** | 400 `VALIDATION_ERROR` (não deve acontecer com o botão travado) | Mensagem e foco no campo da frase. | "Confira a frase: digite exatamente APAGAR COFRE." |
| **Sessão de login expirada** | 401 com código diferente de `INVALID_LOGIN_PASSWORD` (ex.: `UNAUTHORIZED`) | Fecha a folha e faz o logout normal (`auth.set(null)`). Ver pendência P3. | — (tela de login) |
| **Sem resposta** | `ApiError.status === 0` | Mantém a folha; refaz `GET /vault/status`. Se vier `configured: false`, trata como **sucesso** (o reset é idempotente). Se ainda estiver configurado, mostra o erro e deixa tentar de novo manualmente. | "Não conseguimos falar com o servidor e não sabemos se o Cofre foi apagado. Confira sua conexão e tente de novo — repetir é seguro." |
| **Erro genérico** | 5xx | Mantém a folha. | "Não foi possível apagar o Cofre agora. Nada foi alterado. Tente de novo em instantes." |
| **Sucesso** | 200 (corpo = `/vault/status`, `configured: false`) | §4.5. | — |

Horário: `toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })`. Se o bloqueio cair em outro dia (improvável), usar "amanhã às {HH:mm}". **Nunca** exibir a mensagem crua da API do 423 (ela traz o ISO): montar o texto no front a partir de `lockedUntil`.

### 4.5 Sucesso — o que acontece na tela

Em ordem, no mesmo tick:
1. `vault.set(null)` (limpa o token do Cofre em memória).
2. Grava a resposta como o novo `['/vault/status']` no cache e invalida as demais queries (o contador de Avisos passa a mostrar o aviso `vault_security`).
3. Fecha a folha.
4. Se a origem for Ajustes, navega para `/vault`.
5. Marca `justReset = true` no estado da `VaultPage` (em memória; passar por `navigate('/vault', { state: { justReset: true } })` quando vier de Ajustes).
6. Toast: **"Cofre apagado."**
7. A `VaultPage` renderiza o setup (`configured: false`) com a nota pós-reset (§4.6). O foco vai para o `h1` do setup (`tabIndex={-1}`), para o leitor de tela anunciar a nova tela.

### 4.6 Pós-reset — a tela de configuração

O setup é o de sempre (3 passos: Palavra mestre → App autenticador → Códigos de recuperação), com duas diferenças quando `justReset`:

- Subtítulo do hero: **"Cofre apagado. Configure uma nova palavra mestre para voltar a usar."**
- Acima do card do passo 1, um `.notice.warning` (ícone `TriangleAlert`):
  > **Antes de continuar, apague a conta antiga no app autenticador.**
  > Abra o Google Authenticator, Authy ou Microsoft Authenticator e remova a conta **PlanLifeDRB** antiga — os códigos dela não funcionam mais. No passo 2 você cadastra a nova.

  (Isto materializa a frase do PL-028: "Cofre apagado. Remova a conta antiga do PlanLifeDRB no app autenticador antes de configurar de novo.")
- A nota continua visível no passo 2 (é onde ela importa), em versão curta acima do QR: "Use a conta nova. Apague a antiga do app para não confundir os códigos."
- A nota some ao concluir o setup ou ao recarregar a página (a lembrança durável é o aviso em Notificações).

### 4.7 Outra aba ou aparelho com o Cofre aberto

Quando uma requisição do Cofre receber 423 `VAULT_LOCKED`:
1. Refazer `GET /vault/status` **antes** de mostrar qualquer toast.
2. `configured: false` → ir para o setup com `justReset = true` e o toast **"Este Cofre foi apagado em outra aba ou aparelho."** (sem o "trancado por inatividade").
3. `configured: true` → comportamento atual (tela trancada). Trocar o toast atual para **"Cofre trancado. Destranque para continuar."** — "por inatividade" fica só quando quem trancou foi o contador local do front.
4. Folhas abertas (ex.: edição de entrada) fecham sem erro genérico.

---

## 5. Fluxo B — Gerar novos códigos de recuperação

### 5.1 Pontos de entrada

**Cofre aberto** (`VaultOpen`), rodapé discreto abaixo da lista de senhas, uma linha `spread`:
> `KeyRound` "Códigos de recuperação" · "**{n}** de 8 disponíveis" ··· `[Gerar novos]` (`.btn.tinted.sm`)

Faixa de aviso no topo da página (abaixo do cabeçalho, `.notice.warning`) **só quando `recoveryCodesLeft ≤ 2`**:
- `n` = 1 ou 2: "Restam **{n}** código(s) de recuperação. Gere novos antes que acabem." + link `Gerar novos`
- `n` = 0: "Você não tem mais códigos de recuperação. Se perder o celular, a única saída será apagar o Cofre." + link `Gerar novos`

**Ajustes → Cofre de senhas**, linha nova logo abaixo do prazo de troca (substitui a frase solta atual "{n} código(s) de recuperação disponível(is)…"):
> "Códigos de recuperação" · "{n} de 8 disponíveis" (+ `.pill` âmbar "Acabando" se `n ≤ 2`, `.pill.red` "Nenhum" se `n = 0`) ··· `[Gerar novos códigos]` (`.btn.tinted.sm`)

- Cofre **aberto** (há `vault.token` e o status, buscado com `{ vault: true }`, diz `unlocked`): abre a folha ali mesmo.
- Cofre **trancado**: dica abaixo do botão — "Você vai destrancar o Cofre primeiro." — e o clique faz `navigate('/vault', { state: { next: 'recovery-codes' } })`. Ao destrancar, o `VaultOpen` abre a folha automaticamente e limpa o `state` (sem query string).
- A frase "O cofre tranca sozinho após 10 minutos sem uso." continua como footnote do card.

### 5.2 A folha — passo 1 "Confirmar"

Título: **"Gerar novos códigos"**

1. `.notice.warning` (ícone `KeyRound`), `id="regen-warning"`:
   > **Os códigos atuais deixarão de funcionar.**
   > Inclusive os que você ainda não usou. Você recebe 8 códigos novos, que aparecem uma única vez.
   > Linha tabular: "Hoje você tem **{n}** de 8 disponíveis."
2. Campo **"Palavra mestre"** — `type="password" autocomplete="current-password"`, foco inicial.
3. Campo **"Código do app autenticador"** — `OtpInput` (6 dígitos, tabular).
   Alternativa (`.btn.plain.sm` abaixo do campo): "Usar um código de recuperação" ↔ "Usar o app autenticador". No modo recuperação o campo vira texto mono com placeholder `XXXXX-XXXXX-XXXXX-XXXXX` e rótulo "Código de recuperação". Trocar de modo limpa o código.
4. Erro (`.form-error`, `role="alert"`).

Rodapé: `[Cancelar]` (`.btn.lg`) `[Gerar novos códigos]` (`.btn.primary.lg`, índigo — a ação é construtiva; o risco está dito no aviso). Habilita com palavra mestre não vazia **e** (6 dígitos **ou** código de recuperação com ≥ 8 caracteres) **e** sem envio pendente. Mesma regra de `aria-disabled` do §4.3.

Corpo enviado: `{ masterPassword, totpCode }` **ou** `{ masterPassword, recoveryCode }`, nunca os dois. Chamar `api()` direto no handler (não `useAction`/`useMutation`: o cache de mutações guardaria os códigos da resposta).

### 5.3 Estados do passo 1

| Estado | Gatilho | O que a UI faz | Texto exato |
|---|---|---|---|
| **Enviando** | submit | Spinner + "Gerando…"; campos `readOnly`; `dismissible={false}`; trava contra Enter repetido; sem retry automático. | "Gerando…" |
| **Credencial inválida** | 401 `VAULT_INVALID_CREDENTIALS` | Limpa o código (mantém a palavra mestre), shake no OTP (respeita reduced-motion), foco no código. | "Palavra mestre ou código inválidos." · com tentativas: "Palavra mestre ou código inválidos · {n} tentativa(s) restante(s)." · se o modo for app: acrescentar, em `.hint`, "Se acabou de usar este código, espere o app mostrar um novo." |
| **Bloqueou agora** | 401 com `attemptsLeft: 0` / `lockedUntil`, ou 423 `VAULT_TEMP_LOCKED` | O cliente já zera o token do Cofre no 423. Fecha a folha, vai para a tela trancada (que mostra o bloqueio). Toast de erro. | "Muitas tentativas. O Cofre ficou bloqueado até {HH:mm}. Seus códigos atuais continuam valendo." |
| **Sessão do Cofre expirou** | 423 `VAULT_LOCKED` | Fecha a folha, fluxo `onLocked` (tela trancada), guarda `next: 'recovery-codes'` para reabrir a folha depois de destrancar. | Toast: "Sua sessão do Cofre expirou. Destranque e gere os códigos de novo. Nada foi alterado." |
| **Validação** | 400 `VALIDATION_ERROR` | Foco no primeiro campo inválido. | "Preencha a palavra mestre e um código (do app ou de recuperação)." |
| **Sem resposta** | `status === 0` | Mantém a folha no passo 1, limpa o código, mostra `.notice.danger` no lugar do erro simples. | "Não confirmamos a geração. Os códigos anteriores podem ter deixado de valer — gere de novo com um código novo do app." |
| **Erro genérico** | 5xx | Mantém a folha. | "Não foi possível gerar os códigos agora. Seus códigos atuais continuam valendo. Tente de novo em instantes." |
| **Sucesso** | 200 `{ recoveryCodes, recoveryCodesLeft: 8 }` | Passa ao passo 2 (§6). Invalida `/vault/status` (contador vai a 8) e a contagem de Avisos. | — |

### 5.4 Passo 2 — os códigos novos

Título muda para **"Seus novos códigos"**. Conteúdo = componente `RecoveryCodes` (§6) com `variant="regenerate"`.

---

## 6. Componente `RecoveryCodes` (setup e regeneração)

Extraído do passo 3 do `VaultSetup`; o setup passa a usá-lo também (ganha a caixa "Guardei", o que deixa os dois fluxos iguais).

**Props:** `codes: string[]`, `variant: 'setup' | 'regenerate'`, `onDone: () => void`, `doneLabel: string` ("Abrir o Cofre" no setup, "Concluir" na regeneração).

**Layout:**
1. Só em `regenerate` — `.notice.success` (ícone `CircleCheck`):
   > **Novos códigos gerados.** Os anteriores deixaram de valer.
2. Parágrafo:
   > **Guarde estes códigos em um lugar seguro.** Cada um destranca o Cofre uma única vez se você perder o celular. Eles não serão mostrados de novo.
3. Lista `<ol class="recovery" aria-label="8 códigos de recuperação">`, 2 colunas (1 coluna abaixo de 360px), mono, tabular, `user-select: all` por item. Cada item com o número de ordem em `--label-3` (caption) antes do código: "1 · XXXXX-XXXXX-…".
4. Ações (`.hstack`, quebram em coluna no celular):
   - `[Copiar todos]` (`.btn`, ícone `Copy`): copia os 8 separados por quebra de linha. Durante 2 s o rótulo vira "Copiado" com ícone `Check`; toast "Códigos copiados". Se a Clipboard API falhar: toast de erro "Não foi possível copiar. Selecione os códigos ou baixe o .txt."
   - `[Baixar .txt]` (`.btn`, ícone `Download`): arquivo `planlifedrb-codigos-recuperacao-AAAA-MM-DD.txt`. Conteúdo:
     ```
     PlanLifeDRB — códigos de recuperação do Cofre
     Gerados em DD/MM/AAAA às HH:mm
     Cada código destranca o Cofre uma única vez.
     Códigos gerados antes desta data não valem mais.

     1. XXXXX-...
     ...
     8. XXXXX-...
     ```
     (a linha "Códigos gerados antes desta data não valem mais." aparece nos dois variantes). Fazer `URL.revokeObjectURL` logo após o clique.
5. `Check` com rótulo **"Guardei os códigos em um lugar seguro"**.
6. Botão `[{doneLabel}]` (`.btn.primary.lg`), habilitado só com a caixa marcada (`aria-disabled` + `aria-describedby` → "Marque a caixa acima para continuar.").

**Regras de "uma vez só":**
- Antes de marcar "Guardei": a folha é `dismissible={false}` (sem X, sem Esc, sem scrim) e um `beforeunload` pede confirmação ao sair/recarregar; Voltar/Avançar e links internos também pedem (BUG-QA-F1, `lib/leave-guard.ts`). Depois de marcar, X/Esc/scrim voltam a fechar e equivalem a "Concluir".
- Ao concluir/fechar: zera o estado `codes` e desmonta. Não há botão "mostrar de novo" em lugar nenhum; voltar à folha recomeça do passo 1.
- Os códigos nunca vão para `localStorage`, `sessionStorage`, cache do React Query, URL, `console` ou analytics.
- **Auto-trancamento:** o contador local de 10 min do `VaultOpen` não pode desmontar a folha com códigos não confirmados. Renderizar a folha num nível que não desmonta quando o Cofre tranca (ex.: estado na `VaultPage`) — mostrar os códigos não depende do servidor. Se o Cofre trancar enquanto a folha está aberta, ao concluir o usuário cai na tela trancada.

---

## 7. Acessibilidade

- **Diálogo:** `role="dialog" aria-modal="true"`, `aria-label` = título; acrescentar `aria-describedby` para o notice principal (`reset-warning` / `regen-warning`). Foco preso na folha; ao fechar, volta para o elemento que abriu (o `Sheet` já faz).
- **Foco inicial:** primeiro campo (senha de login / palavra mestre). Na troca para o passo 2, foco no título da folha (`h2 tabIndex={-1}`) para anunciar "Seus novos códigos". No pós-reset, foco no `h1` do setup.
- **Erros:** `.form-error` com `role="alert"`; o campo com erro recebe `aria-invalid="true"` e `aria-describedby` para a mensagem.
- **Botões condicionados:** `aria-disabled` em vez de `disabled` (§4.3), para continuarem descobríveis por Tab e leitor de tela.
- **Teclado:** Tab percorre na ordem visual; Enter envia só quando liberado; Esc fecha só quando `dismissible`; nenhuma ação depende de hover. O `Check` responde a Espaço.
- **Live regions:** dica da frase com `aria-live="polite"`; toasts já são `role="status" aria-live="polite"`.
- **Movimento:** shake do OTP, entrada da folha e troca de passo colapsam para 1 ms com `prefers-reduced-motion` (regra global já existente). A troca passo 1 → 2 é um crossfade de 200 ms com ease-out exponencial; sem spring (não é feedback direto).
- **Alvos de toque:** botões dos rodapés em `.lg` (44px); os links `.btn.plain.sm` destes fluxos ("Esqueci a palavra mestre", alternância de código, "Gerar novos") ganham `min-height: 44px` abaixo de 720px.
- **Contraste:** `--danger` sobre o wash de perigo 5.14:1 (claro); `--c-vault` sobre wash âmbar 4.84:1; corpo do notice em `--label`. No escuro os tons já convergem para os vivos (`--c-vault` #ff9f0a, `--c-red` #ff6961) sobre `--surface` graphite — validar no QA com a ferramenta de contraste.
- **Gerenciadores de senha:** `autocomplete="current-password"` na senha de login permite o preenchimento do login salvo; na palavra mestre também (`current-password`), já usado no destrancar.

---

## 8. Responsivo e temas

- **Celular (< 720px):** a folha segue o comportamento atual do `.sheet` no celular (largura total com 8px de inset, corpo rolável, cabeçalho fixo translúcido). Rodapé em coluna, ação principal em cima. A grade de códigos mantém 2 colunas até 360px, depois 1. Ações Copiar/Baixar ficam lado a lado com 50% cada.
- **Desktop:** folha de 560px (não `wide`). Em Ajustes, a linha de códigos e a zona de perigo seguem a grade atual do card.
- **Claro/escuro:** só tokens. Glifo/tile do Cofre com `tile(var(--c-vault-ring))` (já usado em Ajustes); perigo com `--danger` / `--danger-ring`; aviso com `--warning` / `--warning-ring`; sucesso com `--success`. Nenhum hex novo. Cards sem sombra no escuro (Flat-In-The-Dark).
- **Cor do Cofre vs. perigo:** laranja queimado identifica o Cofre e os avisos de manutenção (regeneração, códigos acabando). Vermelho aparece **só** no reset (notice + botão destrutivo + zona de perigo). Nunca laranja em botão (One Tint Rule) e nunca vermelho decorativo (Red Means Now).

---

## 9. Textos — tabela consolidada (pt-BR)

| Chave | Texto |
|---|---|
| link.forgot | Esqueci a palavra mestre |
| reset.title.forgot | Esqueci a palavra mestre |
| reset.title.settings | Apagar o Cofre |
| reset.alt | Lembrou? Feche e tente de novo. Se o problema é o celular, use **Perdi o celular — usar código de recuperação** na tela anterior. |
| reset.warning | **Não é possível recuperar a palavra mestre.** Você pode apagar o Cofre e configurar de novo — **todas as senhas guardadas serão apagadas para sempre.** |
| reset.count | Serão apagadas **{n} senha(s) guardada(s)** e os códigos de recuperação. |
| reset.count.zero | O Cofre está vazio: só a configuração e os códigos serão apagados. |
| reset.after.1..3 | O Cofre tranca em todas as abas e aparelhos. / Você configura uma nova palavra mestre e um novo app autenticador. / Sua conta e os outros módulos (rotina, hábitos, finanças) não mudam. |
| reset.field.password | Senha de login |
| reset.field.password.hint | A mesma que você usa para entrar no PlanLifeDRB. |
| reset.field.phrase | Digite **APAGAR COFRE** para confirmar |
| reset.phrase.hint.empty | O botão Apagar Cofre libera quando a frase estiver exata. |
| reset.phrase.hint.wrong | Digite exatamente APAGAR COFRE, em maiúsculas e com um espaço. |
| reset.phrase.hint.ok | Frase confere. |
| reset.submit / pending | Apagar Cofre / Apagando… |
| reset.err.401 | Senha de login incorreta. (+ " · {n} tentativa(s) restante(s).") |
| reset.err.423 | Muitas tentativas. Por segurança, o Cofre está bloqueado até **{HH:mm}**. Tente de novo depois desse horário. |
| reset.err.400 | Confira a frase: digite exatamente APAGAR COFRE. |
| reset.err.network | Não conseguimos falar com o servidor e não sabemos se o Cofre foi apagado. Confira sua conexão e tente de novo — repetir é seguro. |
| reset.err.generic | Não foi possível apagar o Cofre agora. Nada foi alterado. Tente de novo em instantes. |
| reset.toast | Cofre apagado. |
| setup.sub.afterReset | Cofre apagado. Configure uma nova palavra mestre para voltar a usar. |
| setup.notice.afterReset | **Antes de continuar, apague a conta antiga no app autenticador.** Abra o Google Authenticator, Authy ou Microsoft Authenticator e remova a conta **PlanLifeDRB** antiga — os códigos dela não funcionam mais. No passo 2 você cadastra a nova. |
| setup.step2.afterReset | Use a conta nova. Apague a antiga do app para não confundir os códigos. |
| locked.otherTab | Este Cofre foi apagado em outra aba ou aparelho. |
| locked.generic | Cofre trancado. Destranque para continuar. |
| settings.danger.text | Apaga todas as senhas guardadas, a palavra mestre e os códigos de recuperação. Não dá para desfazer. |
| settings.danger.button | Apagar Cofre e começar de novo |
| settings.codes.label | Códigos de recuperação |
| settings.codes.count | {n} de 8 disponíveis |
| settings.codes.pill.low / zero | Acabando / Nenhum |
| settings.codes.button | Gerar novos códigos |
| settings.codes.lockedHint | Você vai destrancar o Cofre primeiro. |
| open.codes.row | Códigos de recuperação · **{n}** de 8 disponíveis · Gerar novos |
| open.codes.low | Restam **{n}** código(s) de recuperação. Gere novos antes que acabem. |
| open.codes.zero | Você não tem mais códigos de recuperação. Se perder o celular, a única saída será apagar o Cofre. |
| regen.title / title.done | Gerar novos códigos / Seus novos códigos |
| regen.warning | **Os códigos atuais deixarão de funcionar.** Inclusive os que você ainda não usou. Você recebe 8 códigos novos, que aparecem uma única vez. |
| regen.count | Hoje você tem **{n}** de 8 disponíveis. |
| regen.field.master / totp / recovery | Palavra mestre / Código do app autenticador / Código de recuperação |
| regen.toggle | Usar um código de recuperação / Usar o app autenticador |
| regen.submit / pending | Gerar novos códigos / Gerando… |
| regen.err.401 | Palavra mestre ou código inválidos. (+ " · {n} tentativa(s) restante(s).") |
| regen.err.401.totpHint | Se acabou de usar este código, espere o app mostrar um novo. |
| regen.err.locked | Muitas tentativas. O Cofre ficou bloqueado até {HH:mm}. Seus códigos atuais continuam valendo. |
| regen.err.session | Sua sessão do Cofre expirou. Destranque e gere os códigos de novo. Nada foi alterado. |
| regen.err.400 | Preencha a palavra mestre e um código (do app ou de recuperação). |
| regen.err.network | Não confirmamos a geração. Os códigos anteriores podem ter deixado de valer — gere de novo com um código novo do app. |
| regen.err.generic | Não foi possível gerar os códigos agora. Seus códigos atuais continuam valendo. Tente de novo em instantes. |
| codes.success | **Novos códigos gerados.** Os anteriores deixaram de valer. |
| codes.intro | **Guarde estes códigos em um lugar seguro.** Cada um destranca o Cofre uma única vez se você perder o celular. Eles não serão mostrados de novo. |
| codes.copy / copied / copyFail | Copiar todos / Copiado / Não foi possível copiar. Selecione os códigos ou baixe o .txt. |
| codes.toast.copied | Códigos copiados |
| codes.download | Baixar .txt |
| codes.ack | Guardei os códigos em um lugar seguro |
| codes.ack.hint | Marque a caixa acima para continuar. |
| codes.done.setup / regenerate | Abrir o Cofre / Concluir |

Os avisos in-app (`vault_security`) vêm prontos da API (ADR 0006); a UI só os lista em Notificações com o ícone `ShieldCheck` e severidade `warning`.

---

## 10. Textos para `docs/produto/guia.md` (entram com a implementação)

Revisão das propostas do PL-028: mantidas na essência; ajustei para (a) oferecer primeiro o código de recuperação quando o problema é o celular, (b) avisar do app autenticador depois do reset, (c) cobrir o caso "Cofre trancado" na regeneração e o caso "sem códigos e sem celular".

**Seção Cofre de Senhas — passos novos (acrescentar ao fim da seção):**

> **Gerar novos códigos de recuperação.** Com o Cofre aberto, toque em **Gerar novos** no rodapé da lista (ou em **Ajustes → Cofre de senhas → Gerar novos códigos**). Confirme com a palavra mestre e o código do app. Os 8 códigos novos aparecem uma única vez: copie ou baixe o .txt, marque **Guardei os códigos** e conclua. Os códigos anteriores, usados ou não, deixam de valer.
>
> **Apagar o Cofre e começar de novo.** Na tela do Cofre trancado, toque em **Esqueci a palavra mestre** (ou use **Ajustes → Cofre de senhas → Apagar Cofre e começar de novo**). Informe a senha de login e digite **APAGAR COFRE**. Todas as senhas guardadas são apagadas para sempre; depois, remova a conta antiga do PlanLifeDRB no app autenticador e configure o Cofre de novo.

**Seção Ajustes — Cofre de senhas (acrescentar):**

> Além do prazo de troca, aqui você vê quantos códigos de recuperação restam e pode **gerar novos códigos** (se o Cofre estiver trancado, você destranca primeiro). Na **zona de perigo** fica **Apagar Cofre e começar de novo**, que apaga todas as senhas guardadas e não pode ser desfeito.

**FAQ — "Esqueci a palavra mestre do Cofre. Como recupero?"**

> Não dá para recuperar a palavra mestre: ela nunca é guardada, nem pelo PlanLifeDRB. Se você só perdeu o celular, use um código de recuperação na tela do Cofre. Se esqueceu mesmo a palavra mestre, dá para recomeçar: no Cofre trancado toque em **Esqueci a palavra mestre** (ou **Ajustes → Cofre de senhas → Apagar Cofre e começar de novo**), confirme com a senha de login e digite **APAGAR COFRE**. Todas as senhas guardadas são apagadas para sempre. Depois, apague a conta antiga do PlanLifeDRB no app autenticador e configure o Cofre de novo.

**FAQ — "Usei todos os códigos de recuperação. E agora?"**

> Com o Cofre aberto, vá em **Ajustes → Cofre de senhas → Gerar novos códigos** (ou **Gerar novos** no rodapé do Cofre) e confirme com a palavra mestre e o código do app. Você recebe 8 códigos novos e os antigos deixam de valer. Se não tiver mais códigos **e** tiver perdido o celular com o app autenticador, não há como destrancar: a saída é apagar o Cofre e configurar de novo.

---

## 11. Pendências para o dev-senior

- **P1 (API, pedir no PL-027):** incluir `details: { lockedUntil }` no 423 `VAULT_TEMP_LOCKED` (hoje o horário só vem na mensagem, em ISO). O front não deve exibir a mensagem crua. Fallback: refazer `GET /vault/status` e ler `lockedUntil`.
- **P2 (API):** no 401 `INVALID_LOGIN_PASSWORD` do reset, devolver `details: { attemptsLeft, lockedUntil }` como o unlock faz (o contador é o mesmo).
- **P3 (cliente):** `api/client.ts` não faz logout em 401 de rotas `/vault*` (correto para o reset). Garantir que um 401 de **sessão de login** (código ≠ `INVALID_LOGIN_PASSWORD`/`VAULT_INVALID_CREDENTIALS`) nessas rotas ainda faça `auth.set(null)`.
- **P4 (cliente):** o cliente zera o token do Cofre em qualquer 423 com `vault: true`; na regeneração isso já leva à tela trancada no bloqueio (desejado). Confirmar com o ADR se o bloqueio também revoga a sessão no servidor; a UI assume que sim.
- **P5:** `Sheet` com prop `dismissible`; `.notice` em CSS (tokens apenas); extrair `RecoveryCodes`, `OtpInput`.
- **P6:** chamada da regeneração via `api()` direto (sem `useMutation`), estado local zerado ao concluir, `beforeunload` só enquanto os códigos não confirmados estão na tela.
- **P7:** status em Ajustes buscado com `{ vault: true }` para saber se o Cofre está aberto; navegação Ajustes → Cofre com `state: { next: 'recovery-codes' }` (nada na URL).
- **P8:** testes vitest: habilitação do botão só com `=== 'APAGAR COFRE'` (casos: minúsculas, espaço extra no fim, duplo espaço, vazio); `RecoveryCodes` (Concluir travado até marcar, copiar junta com `\n`, nada em storage).

## 12. Roteiro para o QA (navegador, claro e escuro, 375px e desktop)

1. Cofre trancado → "Esqueci a palavra mestre": folha abre com foco na senha; botão não age com frase em minúsculas, com espaço extra ou com senha vazia; Tab chega no botão e o leitor lê a dica.
2. Senha errada → mensagem + tentativas; repetir até bloquear → aviso com horário em HH:mm, campos travados, reabilita sozinho após o horário.
3. Reset certo → toast "Cofre apagado.", setup com a nota do app autenticador, foco no título; aviso novo em Notificações; recarregar remove a nota mas o aviso fica.
4. Reset a partir de Ajustes (Cofre aberto) → cai em `/vault` no setup; outra aba com o Cofre aberto mostra "Este Cofre foi apagado em outra aba ou aparelho." na próxima ação, sem erro genérico.
5. Enter repetido / duplo clique no envio → uma requisição só (aba Network).
6. Cofre aberto → "Gerar novos": aviso laranja; código errado → shake + mensagem; mesmo TOTP reenviado → 401 com a dica do código novo.
7. Sucesso → 8 códigos, Copiar (conteúdo com quebras de linha), Baixar .txt (nome com data, texto do cabeçalho), Esc/X/scrim não fecham até marcar "Guardei"; recarregar pede confirmação; depois de concluir, nada mostra os códigos de novo; storage do navegador e cache não têm os códigos.
8. Código antigo não destranca mais; um novo destranca e o contador vai a 7.
9. Ajustes com Cofre trancado → "Gerar novos códigos" leva a destrancar e abre a folha ao destrancar.
10. Sem rede (DevTools offline) no envio da regeneração → mensagem "Não confirmamos a geração…"; no reset → mensagem de conexão e, ao voltar a rede e o Cofre já estiver apagado, trata como sucesso.
11. Contraste dos notices e do botão destrutivo nos dois temas; `prefers-reduced-motion` sem shake; alvos ≥ 44px no celular.
