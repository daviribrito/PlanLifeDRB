import { afterEach, describe, expect, it } from 'vitest';
import { totp } from '../src/lib/totp.js';
import { passwordStatus } from '../src/modules/vault/vault.service.js';
import { createTestApp, type TestApp } from './helpers.js';

let t: TestApp;
afterEach(async () => t?.close());

const MASTER = 'minha palavra mestre super longa';

/** Configura e confirma o cofre; devolve segredo TOTP, token do cofre e códigos de recuperação. */
async function setupVault() {
  const setup = await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: MASTER } });
  expect(setup.statusCode, setup.body).toBe(200);
  const { secret, otpauthUri } = setup.json();
  expect(otpauthUri).toMatch(/^otpauth:\/\/totp\/PlanLifeDRB/);
  const code = totp(secret, t.clock.now().getTime());
  const confirm = await t.req({ method: 'POST', url: '/api/vault/setup/confirm', payload: { masterPassword: MASTER, code } });
  expect(confirm.statusCode, confirm.body).toBe(200);
  const body = confirm.json();
  return { secret, vaultToken: body.vaultToken as string, recoveryCodes: body.recoveryCodes as string[] };
}

const nextCode = (secret: string) => {
  t.clock.advance(30_000); // novo passo TOTP (o anterior não pode ser reutilizado)
  return totp(secret, t.clock.now().getTime());
};

async function unlock(secret: string) {
  const r = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(secret) } });
  expect(r.statusCode, r.body).toBe(200);
  return { 'x-vault-token': r.json().vaultToken as string };
}

describe('cofre: status de expiração (puro)', () => {
  it('classifica idade da senha', () => {
    expect(passwordStatus(10, 90)).toBe('ok');
    expect(passwordStatus(80, 90)).toBe('expiring');
    expect(passwordStatus(90, 90)).toBe('expiring');
    expect(passwordStatus(91, 90)).toBe('expired');
  });
});

describe('cofre: configuração e acesso', () => {
  it('fluxo completo: setup → confirmação 2FA → status', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'GET', url: '/api/vault/status' })).json()).toMatchObject({ configured: false });
    const { vaultToken, recoveryCodes } = await setupVault();
    expect(recoveryCodes).toHaveLength(8);
    const st = (await t.req({ method: 'GET', url: '/api/vault/status', headers: { 'x-vault-token': vaultToken } })).json();
    expect(st).toMatchObject({ configured: true, unlocked: true, recoveryCodesLeft: 8, rotationDays: 90 });
  });

  it('exige palavra mestre forte e diferente da senha de login', async () => {
    t = await createTestApp();
    expect((await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: 'curta' } })).statusCode).toBe(400);
    const same = await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: 'senha-forte-123' } });
    expect(same.statusCode).toBe(400); // 15 chars = senha de login do helper
  });

  it('confirmação rejeita código errado; não permite reconfigurar', async () => {
    t = await createTestApp();
    await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: MASTER } });
    const bad = await t.req({ method: 'POST', url: '/api/vault/setup/confirm', payload: { masterPassword: MASTER, code: '000000' } });
    expect(bad.statusCode).toBe(401);
    await t.close();

    t = await createTestApp();
    await setupVault();
    expect((await t.req({ method: 'POST', url: '/api/vault/setup', payload: { masterPassword: MASTER } })).statusCode).toBe(409);
  });

  it('destranca com mestre + TOTP, impede replay do código e tranca', async () => {
    t = await createTestApp();
    const { secret } = await setupVault();
    await t.req({ method: 'POST', url: '/api/vault/lock' });

    const code = nextCode(secret);
    const ok = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: code } });
    expect(ok.statusCode, ok.body).toBe(200);
    const token = ok.json().vaultToken;
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': token } })).statusCode).toBe(200);

    const replay = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: code } });
    expect(replay.statusCode).toBe(401);

    await t.req({ method: 'POST', url: '/api/vault/lock' });
    const after = await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': token } });
    expect(after.statusCode).toBe(423);
  });

  it('bloqueia após 5 tentativas erradas', async () => {
    t = await createTestApp();
    const { secret } = await setupVault();
    for (let i = 0; i < 5; i++) {
      const r = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: 'errada errada errada', totpCode: '123456' } });
      expect(r.statusCode).toBe(401);
    }
    const blocked = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(secret) } });
    expect(blocked.statusCode).toBe(423);
    t.clock.advance(16 * 60_000);
    const ok = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, totpCode: nextCode(secret) } });
    expect(ok.statusCode).toBe(200);
  });

  it('código de recuperação funciona uma única vez', async () => {
    t = await createTestApp();
    const { recoveryCodes } = await setupVault();
    const rc = recoveryCodes[0]!.toLowerCase(); // aceita minúsculas
    const ok = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: rc } });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().recoveryCodesLeft).toBe(7);
    const again = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: MASTER, recoveryCode: rc } });
    expect(again.statusCode).toBe(401);
  });

  it('sessão do cofre expira por inatividade (10 min)', async () => {
    t = await createTestApp();
    const { vaultToken } = await setupVault();
    t.clock.advance(9 * 60_000);
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } })).statusCode).toBe(200);
    t.clock.advance(9 * 60_000); // renovou no acesso anterior
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } })).statusCode).toBe(200);
    t.clock.advance(11 * 60_000);
    expect((await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken } })).statusCode).toBe(423);
  });

  it('troca a palavra mestre mantendo as entradas', async () => {
    t = await createTestApp();
    const { secret, vaultToken } = await setupVault();
    const h = { 'x-vault-token': vaultToken };
    await t.req({ method: 'POST', url: '/api/vault/entries', headers: h, payload: { title: 'GitHub', password: 'abc123XYZ!' } });
    const change = await t.req({
      method: 'POST',
      url: '/api/vault/master',
      headers: h,
      payload: { currentMasterPassword: MASTER, newMasterPassword: 'nova palavra mestre longa', totpCode: nextCode(secret) },
    });
    expect(change.statusCode, change.body).toBe(200);
    const unlock = await t.req({ method: 'POST', url: '/api/vault/unlock', payload: { masterPassword: 'nova palavra mestre longa', totpCode: nextCode(secret) } });
    expect(unlock.statusCode).toBe(200);
    const list = (await t.req({ method: 'GET', url: '/api/vault/entries', headers: { 'x-vault-token': unlock.json().vaultToken } })).json();
    expect(list[0].title).toBe('GitHub');
  });
});

describe('cofre: entradas', () => {
  it('CRUD com senha nunca exposta em listagens; reveal separado; dados cifrados no banco', async () => {
    t = await createTestApp();
    const { vaultToken } = await setupVault();
    const h = { 'x-vault-token': vaultToken };

    const created = await t.req({
      method: 'POST',
      url: '/api/vault/entries',
      headers: h,
      payload: { title: 'Banco', username: 'davi', password: 'Segredo#2026!', url: 'https://banco.example', category: 'Finanças' },
    });
    expect(created.statusCode, created.body).toBe(201);
    const entry = created.json();
    expect(entry).not.toHaveProperty('password');
    expect(entry).toMatchObject({ title: 'Banco', status: 'ok', ageDays: 0, daysUntilExpiry: 90 });

    const list = (await t.req({ method: 'GET', url: '/api/vault/entries?q=banco', headers: h })).json();
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('Segredo#2026!');

    const reveal = (await t.req({ method: 'POST', url: `/api/vault/entries/${entry.id}/reveal`, headers: h })).json();
    expect(reveal.password).toBe('Segredo#2026!');

    const raw = t.ctx.db.get<{ data_enc: string }>('SELECT data_enc FROM vault_entries WHERE id = ?', [entry.id])!;
    expect(raw.data_enc).not.toContain('Banco');
    expect(raw.data_enc).not.toContain('Segredo');

    expect((await t.req({ method: 'DELETE', url: `/api/vault/entries/${entry.id}`, headers: h })).statusCode).toBe(204);
  });

  it('gera senha automática opcional ao criar/atualizar e guarda histórico', async () => {
    t = await createTestApp();
    const { vaultToken, secret } = await setupVault();
    let h = { 'x-vault-token': vaultToken };
    const created = (
      await t.req({ method: 'POST', url: '/api/vault/entries', headers: h, payload: { title: 'Email', generate: { length: 32, symbols: false } } })
    ).json();
    expect(created.generatedPassword).toHaveLength(32);
    expect(created.strength.score).toBe(4);

    t.clock.advance(5 * 86_400_000);
    h = await unlock(secret); // a sessão de 10 min expirou
    const upd = (await t.req({ method: 'PATCH', url: `/api/vault/entries/${created.id}`, headers: h, payload: { generate: true } })).json();
    expect(upd.generatedPassword).toHaveLength(20);
    expect(upd.ageDays).toBe(0);
    const history = (await t.req({ method: 'GET', url: `/api/vault/entries/${created.id}/history`, headers: h })).json();
    expect(history[0].password).toBe(created.generatedPassword);
  });

  it('alerta senhas com mais de 90 dias (status e contagem com cofre trancado)', async () => {
    t = await createTestApp({ config: { sessionTtlDays: 365 } });
    const { vaultToken, secret } = await setupVault();
    await t.req({ method: 'POST', url: '/api/vault/entries', headers: { 'x-vault-token': vaultToken }, payload: { title: 'Antiga', password: 'x1!Abcdefgh' } });
    t.clock.advance(80 * 86_400_000);
    await t.req({ method: 'POST', url: '/api/vault/entries', headers: await unlock(secret), payload: { title: 'Nova', password: 'y2@Abcdefgh' } });
    t.clock.advance(11 * 86_400_000); // Antiga: 91 dias / Nova: 11 dias

    const st = (await t.req({ method: 'GET', url: '/api/vault/status' })).json();
    expect(st).toMatchObject({ unlocked: false, entryCount: 2, expiredCount: 1, expiringCount: 0 });

    const expired = (await t.req({ method: 'GET', url: '/api/vault/entries?status=expired', headers: await unlock(secret) })).json();
    expect(expired.map((e: { title: string }) => e.title)).toEqual(['Antiga']);
    expect(expired[0].daysUntilExpiry).toBe(-1);
  });

  it('gerador e medidor de força funcionam sem destrancar', async () => {
    t = await createTestApp();
    const g = (await t.req({ method: 'POST', url: '/api/vault/generate', payload: { length: 16, symbols: false } })).json();
    expect(g.password).toHaveLength(16);
    const s = (await t.req({ method: 'POST', url: '/api/vault/strength', payload: { password: '123456' } })).json();
    expect(s.score).toBe(0);
    expect((await t.req({ method: 'POST', url: '/api/vault/generate', payload: { length: 4 } })).statusCode).toBe(400);
  });

  it('token do cofre de um usuário não abre o cofre de outro', async () => {
    t = await createTestApp({ config: { registration: 'open' } });
    const { vaultToken } = await setupVault();
    const other = await t.req({
      method: 'POST',
      url: '/api/auth/register',
      token: null,
      payload: { email: 'b@example.com', name: 'B', password: 'senha-forte-123' },
    });
    const res = await t.req({ method: 'GET', url: '/api/vault/entries', token: other.json().token, headers: { 'x-vault-token': vaultToken } });
    expect(res.statusCode).toBe(423);
  });
});
