import { afterEach, describe, expect, it } from 'vitest';
import { totp } from '../src/lib/totp.js';
import type { LoginPasswordVerifier } from '../src/modules/vault/login-password-verifier.js';
import { createTestApp, type TestApp } from './helpers.js';

/** PL-027 / ADR 0006 — reset do Cofre e regeneração dos códigos de recuperação. */

let t: TestApp;
afterEach(async () => t?.close());

const MASTER = 'minha palavra mestre super longa';
const LOGIN = 'senha-forte-123'; // senha de login do helper
const CONFIRM = 'APAGAR COFRE';
const CODE_FORMAT = /^[0-9A-F]{5}(-[0-9A-F]{5}){3}$/;

async function setupVault(token?: string) {
  const setup = await t.req({ method: 'POST', url: '/api/vault/setup', token, payload: { masterPassword: MASTER } });
  expect(setup.statusCode, setup.body).toBe(200);
  const { secret } = setup.json();
  const code = totp(secret, t.clock.now().getTime());
  const confirm = await t.req({ method: 'POST', url: '/api/vault/setup/confirm', token, payload: { masterPassword: MASTER, code } });
  expect(confirm.statusCode, confirm.body).toBe(200);
  const body = confirm.json();
  return { secret: secret as string, vaultToken: body.vaultToken as string, recoveryCodes: body.recoveryCodes as string[], code };
}

const nextCode = (secret: string) => {
  t.clock.advance(30_000);
  return totp(secret, t.clock.now().getTime());
};

const reset = (payload: unknown, token?: string | null) => t.req({ method: 'POST', url: '/api/vault/reset', token, payload: payload as object });
const regen = (vaultToken: string | undefined, payload: unknown) =>
  t.req({ method: 'POST', url: '/api/vault/recovery-codes', headers: vaultToken ? { 'x-vault-token': vaultToken } : {}, payload: payload as object });

const count = (table: string, userId = t.userId) =>
  t.ctx.adb.asService((db) => db.get<{ n: number }>(`SELECT COUNT(*)::int AS n FROM planlifedrb.${table} WHERE user_id = $1`, [userId])).then((r) => r!.n);
const securityNotices = (userId = t.userId) =>
  t.ctx.adb.asService((db) =>
    db.all<{ title: string; body: string; link: string; severity: string; dedupe_key: string }>(
      "SELECT title, body, link, severity, dedupe_key FROM planlifedrb.notifications WHERE user_id = $1 AND type = 'vault_security' ORDER BY created_at",
      [userId],
    ),
  );

async function addEntry(vaultToken: string, title = 'GitHub') {
  const r = await t.req({ method: 'POST', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken }, payload: { title, password: 'abc123XYZ!' } });
  expect(r.statusCode, r.body).toBe(201);
}

async function addExpiryNotice(userId: string, type: 'vault_expired' | 'vault_expiring', key: string) {
  await t.ctx.adb.asService((db) =>
    db.run(
      `INSERT INTO planlifedrb.notifications (id, user_id, type, title, severity, dedupe_key, created_at) VALUES (gen_random_uuid(), $1, $2, 'x', 'critical', $3, $4)`,
      [userId, type, key, t.clock.now().toISOString()],
    ),
  );
}

async function registerOther() {
  return t.createOtherUser({ email: 'outra@example.com', name: 'Outra' });
}

// ======================================================================= reset

describe('POST /vault/reset — validação', () => {
  it.each([
    ['sem confirmação', { loginPassword: LOGIN }],
    ['frase em minúsculas', { loginPassword: LOGIN, confirmation: 'apagar cofre' }],
    ['frase com espaço extra', { loginPassword: LOGIN, confirmation: 'APAGAR COFRE ' }],
    ['frase diferente', { loginPassword: LOGIN, confirmation: 'APAGAR' }],
    ['sem senha', { confirmation: CONFIRM }],
    ['senha vazia', { loginPassword: '', confirmation: CONFIRM }],
    ['senha longa demais', { loginPassword: 'x'.repeat(1025), confirmation: CONFIRM }],
    ['campo extra', { loginPassword: LOGIN, confirmation: CONFIRM, force: true }],
  ])('%s → 400 VALIDATION_ERROR sem apagar nada', async (_name, payload) => {
    t = await createTestApp();
    const { vaultToken } = await setupVault();
    await addEntry(vaultToken);
    const r = await reset(payload);
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('VALIDATION_ERROR');
    expect(await count('vault_entries')).toBe(1);
    expect(await count('vault_config')).toBe(1);
  });

  it('exige login (sem token → 401)', async () => {
    t = await createTestApp();
    expect((await reset({ loginPassword: LOGIN, confirmation: CONFIRM }, null)).statusCode).toBe(401);
  });
});

describe('POST /vault/reset — senha de login e limite de tentativas', () => {
  it('senha errada → 401 INVALID_LOGIN_PASSWORD, nada apagado, tentativa contada', async () => {
    t = await createTestApp();
    const { vaultToken } = await setupVault();
    await addEntry(vaultToken);
    const r = await reset({ loginPassword: 'senha-errada-000', confirmation: CONFIRM });
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toMatchObject({ code: 'INVALID_LOGIN_PASSWORD', details: { attemptsLeft: 4, lockedUntil: null } });
    expect(await Promise.all([count('vault_entries'), count('vault_recovery_codes'), count('vault_config')])).toEqual([1, 8, 1]);
    expect((await t.ctx.adb.asService((db) => db.get<{ failed_attempts: number }>('SELECT failed_attempts FROM planlifedrb.vault_config WHERE user_id = $1', [t.userId])))!.failed_attempts).toBe(1);
    expect(await securityNotices()).toHaveLength(0);
    // a sessão do Cofre continua viva
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } })).statusCode).toBe(200);
  });

  it('limite compartilhado com o unlock: bloqueia (423 mesmo com a senha certa) e libera após VAULT_LOCK_MINUTES', async () => {
    t = await createTestApp();
    const { secret } = await setupVault();
    // 2 erros no unlock + 3 no reset = 5 → bloqueia
    for (let i = 0; i < 2; i++) {
      expect((await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: 'errada errada errada', totpCode: '123456' } })).statusCode).toBe(401);
    }
    for (let i = 0; i < 3; i++) expect((await reset({ loginPassword: 'senha-errada-000', confirmation: CONFIRM })).statusCode).toBe(401);
    const cfg = (await t.ctx.adb.asService((db) => db.get<{ locked_until: string | null }>('SELECT locked_until FROM planlifedrb.vault_config WHERE user_id = $1', [t.userId])))!;
    expect(cfg.locked_until).not.toBeNull();

    const blocked = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect(blocked.statusCode).toBe(423);
    expect(blocked.json().error).toMatchObject({ code: 'VAULT_TEMP_LOCKED', details: { lockedUntil: cfg.locked_until } });
    expect((await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(secret) } })).statusCode).toBe(423);
    expect(await count('vault_config')).toBe(1);

    t.clock.advance(14 * 60_000);
    expect((await reset({ loginPassword: LOGIN, confirmation: CONFIRM })).statusCode).toBe(423);
    t.clock.advance(2 * 60_000); // passou dos 15 min
    expect((await reset({ loginPassword: LOGIN, confirmation: CONFIRM })).statusCode).toBe(200);
    expect(await count('vault_config')).toBe(0);
  });

  it('sem Cofre configurado: vale o limite do login (429 após 5 erros)', async () => {
    t = await createTestApp();
    for (let i = 0; i < 5; i++) {
      const bad = await reset({ loginPassword: 'senha-errada-000', confirmation: CONFIRM });
      expect(bad.statusCode).toBe(401);
      expect(bad.json().error).toMatchObject({ code: 'INVALID_LOGIN_PASSWORD', details: { attemptsLeft: null, lockedUntil: null } });
    }
    const r = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect(r.statusCode).toBe(429);
  });

  it('usa a porta LoginPasswordVerifier (fake injetável) com o e-mail do usuário logado', async () => {
    const calls: { userId: string; email: string }[] = [];
    const fake: LoginPasswordVerifier = {
      verify: async (userId, email, password) => {
        calls.push({ userId, email });
        return password === 'aceita-pelo-fake';
      },
    };
    t = await createTestApp({ loginPasswordVerifier: fake });
    await setupVault();
    calls.length = 0; // descartar chamada do setup (assertNotLoginPassword)
    expect((await reset({ loginPassword: LOGIN, confirmation: CONFIRM })).statusCode).toBe(401); // a real não vale mais
    const ok = await reset({ loginPassword: 'aceita-pelo-fake', confirmation: CONFIRM });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(calls).toEqual([
      { userId: t.userId, email: 'davi@example.com' },
      { userId: t.userId, email: 'davi@example.com' },
    ]);
  });
});

describe('POST /vault/reset — efeitos', () => {
  it('apaga só o Cofre do usuário, revoga a sessão, grava aviso e responde o status zerado', async () => {
    t = await createTestApp();
    const mine = await setupVault();
    await addEntry(mine.vaultToken, 'Banco');
    await addEntry(mine.vaultToken, 'Email');
    await addExpiryNotice(t.userId, 'vault_expired', 'a');
    await addExpiryNotice(t.userId, 'vault_expiring', 'b');

    const other = await registerOther();
    const theirs = await setupVault(other.token);
    await t.req({ method: 'POST', url: '/api/vault/entries', token: other.token, headers: { 'x-vault-token': theirs.vaultToken }, payload: { title: 'Dela', password: 'abc123XYZ!' } });
    await addExpiryNotice(other.userId, 'vault_expired', 'c');

    t.clock.advance(1000);
    const r = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect(r.statusCode, r.body).toBe(200);
    const status = (await t.req({ method: 'GET', url: '/api/vault/status' })).json();
    expect(r.json()).toEqual(status);
    expect(r.json()).toMatchObject({
      configured: false,
      pendingConfirmation: false,
      unlocked: false,
      sessionExpiresAt: null,
      lockedUntil: null,
      recoveryCodesLeft: 0,
      entryCount: 0,
    });

    // meus dados sumiram
    expect(await Promise.all([count('vault_entries'), count('vault_recovery_codes'), count('vault_config')])).toEqual([0, 0, 0]);
    expect((await t.ctx.adb.asService((db) => db.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM planlifedrb.notifications WHERE user_id = $1 AND type IN ('vault_expired', 'vault_expiring')", [t.userId])))!.n).toBe(0);

    // aviso de auditoria
    const notices = await securityNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      body: 'Seu Cofre foi apagado. Configure uma nova palavra mestre para voltar a usar.',
      link: '/vault',
      severity: 'warning',
      dedupe_key: `vault-reset:${t.clock.now().toISOString()}`,
    });
    const listed = (await t.req({ method: 'GET', url: '/api/notifications' })).json();
    expect(JSON.stringify(listed)).toContain('vault_security');

    // sessão antiga do Cofre morreu; login segue válido
    const old = await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': mine.vaultToken } });
    expect(old.statusCode).toBe(423);
    expect(old.json().error.code).toBe('VAULT_LOCKED');
    expect((await t.req({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(200);

    // o Cofre da outra pessoa continua intacto e abrindo
    expect(await Promise.all([count('vault_entries', other.userId), count('vault_recovery_codes', other.userId), count('vault_config', other.userId)])).toEqual([1, 8, 1]);
    expect((await t.ctx.adb.asService((db) => db.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM planlifedrb.notifications WHERE user_id = $1 AND type = 'vault_expired'", [other.userId])))!.n).toBe(1);
    expect(await securityNotices(other.userId)).toHaveLength(0);
    const list = await t.req({ method: 'GET', url: '/api/vault/entries', token: other.token, headers: { 'x-vault-token': theirs.vaultToken } });
    expect(list.statusCode).toBe(200);
    expect(list.json()[0].title).toBe('Dela');
    const unlock = await t.req({ method: 'POST', url: '/api/vault/unlock', token: other.token, payload: { masterPassword: MASTER, totpCode: nextCode(theirs.secret) } });
    expect(unlock.statusCode, unlock.body).toBe(200);
  });

  it('é idempotente: segunda chamada → 200 com o mesmo corpo e sem novo aviso', async () => {
    t = await createTestApp();
    await setupVault();
    const first = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    t.clock.advance(5000);
    const second = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first.json());
    expect(await securityNotices()).toHaveLength(1);
  });

  it('sem Cofre nenhum: 200 com status zerado e sem aviso (a senha ainda é verificada)', async () => {
    t = await createTestApp();
    expect((await reset({ loginPassword: 'senha-errada-000', confirmation: CONFIRM })).statusCode).toBe(401);
    const r = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ configured: false, unlocked: false, recoveryCodesLeft: 0 });
    expect(await securityNotices()).toHaveLength(0);
  });

  it('apaga também um setup pendente (palavra mestre definida, 2FA não confirmado)', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: MASTER } });
    const r = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect(r.json()).toMatchObject({ configured: false, pendingConfirmation: false });
    expect(await count('vault_config')).toBe(0);
  });

  it('falha no meio da transação → rollback completo (nada apagado, sessão viva, sem aviso)', async () => {
    t = await createTestApp();
    const { vaultToken } = await setupVault();
    await addEntry(vaultToken);
    const adb = t.ctx.adb;
    const originalRun = adb.run.bind(adb);
    adb.run = async (sql: string, params?: Record<string, unknown> | unknown[]) => {
      if (sql.startsWith('DELETE FROM planlifedrb.vault_recovery_codes')) throw new Error('falha forçada');
      return originalRun(sql, params);
    };
    const r = await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    adb.run = originalRun;
    expect(r.statusCode).toBe(500);
    expect(await Promise.all([count('vault_entries'), count('vault_recovery_codes'), count('vault_config')])).toEqual([1, 8, 1]);
    expect(await securityNotices()).toHaveLength(0);
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } })).statusCode).toBe(200);
  });

  it('depois do reset, setup → confirm → unlock funcionam do zero com segredo TOTP novo', async () => {
    t = await createTestApp();
    const before = await setupVault();
    await addEntry(before.vaultToken);
    await reset({ loginPassword: LOGIN, confirmation: CONFIRM });
    expect((await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(before.secret) } })).statusCode).toBe(400);

    t.clock.advance(30_000);
    const after = await setupVault();
    expect(after.secret).not.toBe(before.secret);
    expect(after.recoveryCodes).toHaveLength(8);
    expect(after.recoveryCodes.some((c) => before.recoveryCodes.includes(c))).toBe(false);
    const entries = await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': after.vaultToken } });
    expect(entries.json()).toEqual([]);
    const unlock = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(after.secret) } });
    expect(unlock.statusCode, unlock.body).toBe(200);
    // código de recuperação do Cofre antigo não vale no novo
    const oldRc = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: before.recoveryCodes[0] } });
    expect(oldRc.statusCode).toBe(401);
  });
});

// ======================================================================= novos códigos

describe('POST /vault/recovery-codes — acesso e validação', () => {
  it('sem X-Vault-Token (ou com token inválido) → 423 VAULT_LOCKED', async () => {
    t = await createTestApp();
    const { secret } = await setupVault();
    const none = await regen(undefined, { masterPassword: MASTER, totpCode: nextCode(secret) });
    expect(none.statusCode).toBe(423);
    expect(none.json().error.code).toBe('VAULT_LOCKED');
    expect((await regen('token-inventado', { masterPassword: MASTER, totpCode: nextCode(secret) })).statusCode).toBe(423);
  });

  it.each([
    ['nenhum código', { masterPassword: MASTER }],
    ['os dois códigos', { masterPassword: MASTER, totpCode: '123456', recoveryCode: 'AAAAA-BBBBB-CCCCC-DDDDD' }],
    ['TOTP mal formado', { masterPassword: MASTER, totpCode: '12345' }],
    ['código de recuperação curto', { masterPassword: MASTER, recoveryCode: 'abc' }],
    ['sem palavra mestre', { totpCode: '123456' }],
    ['campo extra', { masterPassword: MASTER, totpCode: '123456', extra: 1 }],
  ])('%s → 400', async (_name, payload) => {
    t = await createTestApp();
    const { vaultToken } = await setupVault();
    const r = await regen(vaultToken, payload);
    expect(r.statusCode).toBe(400);
    expect(await count('vault_recovery_codes')).toBe(8);
  });
});

describe('POST /vault/recovery-codes — regeneração', () => {
  it('com TOTP: troca os 8 códigos, antigos param de valer, novo destranca (restam 7), sessão segue aberta', async () => {
    t = await createTestApp();
    const { secret, vaultToken, recoveryCodes: old } = await setupVault();
    // gasta um código antigo para garantir que os usados também somem
    const used = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: old[0] } });
    const token = used.json().vaultToken as string;

    t.clock.advance(1000);
    const code = nextCode(secret);
    const r = await regen(token, { masterPassword: MASTER, totpCode: code });
    expect(r.statusCode, r.body).toBe(200);
    const body = r.json();
    expect(Object.keys(body).sort()).toEqual(['recoveryCodes', 'recoveryCodesLeft']);
    expect(body.recoveryCodesLeft).toBe(8);
    expect(body.recoveryCodes).toHaveLength(8);
    for (const c of body.recoveryCodes) expect(c).toMatch(CODE_FORMAT);
    expect(new Set(body.recoveryCodes).size).toBe(8);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(await count('vault_recovery_codes')).toBe(8); // usados e não usados foram apagados

    // TOTP aceito atualiza last_totp_step
    const step = Math.floor(t.clock.now().getTime() / 30_000);
    expect((await t.ctx.adb.asService((db) => db.get<{ last_totp_step: number }>('SELECT last_totp_step FROM planlifedrb.vault_config WHERE user_id = $1', [t.userId])))!.last_totp_step).toBe(step);

    // sessão do Cofre continua aberta com o mesmo token
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': token } })).statusCode).toBe(200);
    expect((await t.req({ method: 'GET', url: '/api/vault/status', headers: { 'x-vault-token': token } })).json()).toMatchObject({ unlocked: true, recoveryCodesLeft: 8 });

    // aviso de auditoria
    const notices = await securityNotices();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      body: 'Novos códigos de recuperação foram gerados; os anteriores deixaram de valer.',
      link: '/vault',
      severity: 'warning',
      dedupe_key: `vault-recovery-regen:${t.clock.now().toISOString()}`,
    });

    // código antigo (não usado) não destranca; novo destranca e restam 7
    const oldTry = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: old[1] } });
    expect(oldTry.statusCode).toBe(401);
    const newTry = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: body.recoveryCodes[0] } });
    expect(newTry.statusCode, newTry.body).toBe(200);
    expect(newTry.json().recoveryCodesLeft).toBe(7);
  });

  it('com código de recuperação: aceita um código válido e substitui todos', async () => {
    t = await createTestApp();
    const { vaultToken, recoveryCodes: old } = await setupVault();
    const r = await regen(vaultToken, { masterPassword: MASTER, recoveryCode: old[3]!.toLowerCase() });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().recoveryCodes.some((c: string) => old.includes(c))).toBe(false);
    expect((await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: old[4] } })).statusCode).toBe(401);
  });

  it('reenvio com o mesmo corpo (mesmo TOTP) → 401, sem gerar outro conjunto', async () => {
    t = await createTestApp();
    const { secret, vaultToken } = await setupVault();
    const payload = { masterPassword: MASTER, totpCode: nextCode(secret) };
    const first = await regen(vaultToken, payload);
    expect(first.statusCode).toBe(200);
    const again = await regen(vaultToken, payload);
    expect(again.statusCode).toBe(401);
    expect(await securityNotices()).toHaveLength(1);
    const codes = first.json().recoveryCodes as string[];
    const unlock = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: codes[7] } });
    expect(unlock.statusCode, unlock.body).toBe(200);
    expect(unlock.json().recoveryCodesLeft).toBe(7);
  });

  it.each([
    ['palavra mestre errada', 'master'],
    ['TOTP inválido', 'totp-bad'],
    ['TOTP já usado (step <= last_totp_step)', 'totp-reused'],
    ['código de recuperação já usado', 'rc-used'],
    ['código de recuperação inexistente', 'rc-unknown'],
  ])('%s → 401, conta tentativa e não troca os códigos', async (_name, kind) => {
    t = await createTestApp();
    const s = await setupVault();
    let token = s.vaultToken;
    let payload: Record<string, string>;
    if (kind === 'master') payload = { masterPassword: 'errada errada errada', totpCode: nextCode(s.secret) };
    else if (kind === 'totp-bad') payload = { masterPassword: MASTER, totpCode: totp(s.secret, t.clock.now().getTime() + 10 * 60_000) };
    else if (kind === 'totp-reused') payload = { masterPassword: MASTER, totpCode: s.code };
    else if (kind === 'rc-used') {
      const u = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: s.recoveryCodes[0] } });
      token = u.json().vaultToken;
      payload = { masterPassword: MASTER, recoveryCode: s.recoveryCodes[0]! };
    } else payload = { masterPassword: MASTER, recoveryCode: 'AAAAA-BBBBB-CCCCC-DDDDD' };

    const hashesBefore = await t.ctx.adb.asService((db) => db.all<{ code_hash: string }>('SELECT code_hash FROM planlifedrb.vault_recovery_codes WHERE user_id = $1 ORDER BY code_hash', [t.userId]));
    const r = await regen(token, payload);
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('VAULT_INVALID_CREDENTIALS');
    expect((await t.ctx.adb.asService((db) => db.get<{ failed_attempts: number }>('SELECT failed_attempts FROM planlifedrb.vault_config WHERE user_id = $1', [t.userId])))!.failed_attempts).toBe(1);
    expect(await t.ctx.adb.asService((db) => db.all('SELECT code_hash FROM planlifedrb.vault_recovery_codes WHERE user_id = $1 ORDER BY code_hash', [t.userId]))).toEqual(hashesBefore);
    expect(await securityNotices()).toHaveLength(0);
  });

  it('erros bloqueiam como o unlock (423 VAULT_TEMP_LOCKED) e liberam depois', async () => {
    t = await createTestApp();
    const { secret, vaultToken } = await setupVault();
    for (let i = 0; i < 5; i++) {
      expect((await regen(vaultToken, { masterPassword: 'errada errada errada', totpCode: '123456' })).statusCode).toBe(401);
    }
    const blocked = await regen(vaultToken, { masterPassword: MASTER, totpCode: nextCode(secret) });
    expect(blocked.statusCode).toBe(423);
    expect(blocked.json().error.code).toBe('VAULT_TEMP_LOCKED');
    expect((await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(secret) } })).statusCode).toBe(423);

    t.clock.advance(16 * 60_000);
    const h = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(secret) } });
    expect(h.statusCode).toBe(200);
    const ok = await regen(h.json().vaultToken, { masterPassword: MASTER, totpCode: nextCode(secret) });
    expect(ok.statusCode, ok.body).toBe(200);
    expect((await t.ctx.adb.asService((db) => db.get<{ failed_attempts: number }>('SELECT failed_attempts FROM planlifedrb.vault_config WHERE user_id = $1', [t.userId])))!.failed_attempts).toBe(0);
  });

  it('nenhum código em claro é persistido (vault_recovery_codes nem notifications)', async () => {
    t = await createTestApp();
    const { secret, vaultToken } = await setupVault();
    const r = await regen(vaultToken, { masterPassword: MASTER, totpCode: nextCode(secret) });
    const codes = r.json().recoveryCodes as string[];
    const [rcRows, notifRows] = await Promise.all([
      t.ctx.adb.asService((db) => db.all('SELECT * FROM planlifedrb.vault_recovery_codes')),
      t.ctx.adb.asService((db) => db.all('SELECT * FROM planlifedrb.notifications')),
    ]);
    const dump = JSON.stringify([rcRows, notifRows]);
    for (const c of codes) {
      expect(dump).not.toContain(c);
      expect(dump).not.toContain(c.replace(/-/g, ''));
    }
  });
});

// ======================================================================= log

describe('cofre: nenhum segredo no log (reset e novos códigos)', () => {
  it('captura o logger e não encontra senha de login, palavra mestre, TOTP, código de recuperação nem códigos gerados', async () => {
    const lines: string[] = [];
    t = await createTestApp({ logStream: { write: (msg: string) => void lines.push(msg) } });
    const { secret, vaultToken, recoveryCodes } = await setupVault();

    const totpCode = nextCode(secret);
    const r1 = await regen(vaultToken, { masterPassword: MASTER, totpCode });
    expect(r1.statusCode).toBe(200);
    const r2 = await regen(vaultToken, { masterPassword: MASTER, recoveryCode: recoveryCodes[2] }); // antigo → 401
    expect(r2.statusCode).toBe(401);
    expect((await reset({ loginPassword: 'senha-errada-000', confirmation: CONFIRM })).statusCode).toBe(401);
    expect((await reset({ loginPassword: LOGIN, confirmation: CONFIRM })).statusCode).toBe(200);

    const out = lines.join('\n');
    expect(out.length).toBeGreaterThan(0);
    for (const secretValue of [LOGIN, 'senha-errada-000', MASTER, recoveryCodes[2]!, ...r1.json().recoveryCodes]) {
      expect(out).not.toContain(secretValue);
    }
    expect(out).not.toContain(`"${totpCode}"`);
    expect(out).not.toContain(vaultToken);

    const events = lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => typeof l.event === 'string');
    expect(events.map((e) => e.event)).toEqual(['vault.recovery_codes_regenerated', 'vault.reset']);
    for (const e of events) expect(e.user_id).toBe(t.userId);
  });

  it('redact censura os campos sensíveis se algum objeto com eles for logado', async () => {
    const lines: string[] = [];
    t = await createTestApp({ logStream: { write: (msg: string) => void lines.push(msg) } });
    t.app.log.info(
      {
        loginPassword: 'S1-login',
        masterPassword: 'S2-mestre',
        totpCode: 'S3-totp',
        recoveryCode: 'S4-rc',
        recoveryCodes: ['S5-gerado'],
        body: { loginPassword: 'S6', masterPassword: 'S7', code: 'S8', recoveryCodes: ['S9'] },
        req: { body: { totpCode: 'S10', recoveryCode: 'S11' }, headers: { authorization: 'Bearer S12', 'x-vault-token': 'S13' } },
      },
      'teste de redact',
    );
    const out = lines.join('\n');
    expect(out).toContain('teste de redact');
    expect(out).toContain('[REDACTED]');
    for (let i = 1; i <= 13; i++) expect(out).not.toMatch(new RegExp(`S${i}\\b`));
  });
});
