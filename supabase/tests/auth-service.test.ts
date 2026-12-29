import type { PGlite } from '@electric-sql/pglite';
import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { MESSAGES, createAuthService } from '../../apps/web/src/services/authService.js';
import { nome } from './cases.js';
import { FakeSupabase } from './fakeSupabase.js';
import { asRole, claimsFor, createDb, email, estoqueMeta, insertAuthUser, planlifeMeta } from './helpers.js';

let db: PGlite;
beforeAll(async () => {
  db = await createDb();
  const { registerEstoqueApp } = await import('./helpers.js');
  await registerEstoqueApp(db);
}, 60_000);

function setup(confirmEmail = false) {
  const fake = new FakeSupabase(db, confirmEmail);
  const svc = createAuthService(fake as unknown as SupabaseClient);
  return { fake, svc };
}

const PASS = 'senha-forte-123';
const perfilCount = async (mail: string) =>
  (await db.query<{ c: number }>(`select count(*)::int as c from planlifedrb.perfis p join auth.users u on u.id = p.user_id where u.email = $1`, [mail])).rows[0]!.c;

describe('authService — cadastro', () => {
  it(nome('AUTH-01'), async () => {
    const { fake, svc } = setup();
    const mail = email('novo');
    const r = await svc.cadastrarPlanLife({ nome: 'Davi', email: mail, password: PASS, aceitouTermos: true });
    expect(r).toMatchObject({ ok: true, code: 'SIGNUP_OK', scenario: 'A' });
    expect(fake.session).not.toBeNull();
    expect(await perfilCount(mail)).toBe(1);
    expect(fake.session!.user.app_metadata.allowed_apps).toEqual(['planlifedrb']);
  });

  it(nome('AUTH-02'), async () => {
    const { fake, svc } = setup(true);
    const mail = email('confirma');
    const r = await svc.cadastrarPlanLife({ nome: 'Davi', email: mail, password: PASS, aceitouTermos: true });
    expect(r).toMatchObject({ ok: true, code: 'SIGNUP_PENDING_CONFIRMATION', scenario: 'A' });
    expect(fake.session).toBeNull();
    expect(await perfilCount(mail)).toBe(1);
  });

  it(nome('AUTH-03'), async () => {
    const mail = email('eco');
    await insertAuthUser(db, { email: mail, password: PASS, meta: estoqueMeta() });
    const { fake, svc } = setup();
    const r = await svc.cadastrarPlanLife({ nome: 'Davi', email: mail, password: PASS, aceitouTermos: true });
    expect(r).toMatchObject({ ok: true, code: 'ECOSYSTEM_LINKED', scenario: 'B', showEcosystemBanner: true });
    expect(fake.calls).toEqual(['signUp', 'signInWithPassword', 'rpc:vincular_usuario_existente', 'refreshSession']);
    expect(fake.session!.user.app_metadata.allowed_apps).toEqual(['estoque', 'planlifedrb']);
    // com o JWT renovado, o perfil é legível sob RLS
    const perfil = await fake.schema('planlifedrb').from('perfis').select('nome').eq('user_id', fake.session!.user.id).maybeSingle();
    expect(perfil.data).toEqual({ nome: 'Davi' });
  });

  it(nome('AUTH-04'), async () => {
    const mail = email('eco-confirm');
    await insertAuthUser(db, { email: mail, password: PASS, meta: estoqueMeta() });
    const { svc } = setup(true);
    const r = await svc.cadastrarPlanLife({ nome: 'Davi', email: mail, password: PASS, aceitouTermos: true });
    expect(r).toMatchObject({ ok: true, code: 'ECOSYSTEM_LINKED', scenario: 'B' });
    expect(await perfilCount(mail)).toBe(1);
  });

  it(nome('AUTH-05'), async () => {
    const mail = email('eco-senha');
    await insertAuthUser(db, { email: mail, password: PASS, meta: estoqueMeta() });
    const { fake, svc } = setup();
    const r = await svc.cadastrarPlanLife({ nome: 'Davi', email: mail, password: 'outra-senha-999', aceitouTermos: true });
    expect(r).toMatchObject({ ok: false, code: 'ECOSYSTEM_PASSWORD_MISMATCH', scenario: 'B', showEcosystemBanner: true });
    expect(r.message).toBe(
      'Este e-mail já pertence a uma conta do ecossistema. Para vincular este sistema, utilize a mesma senha já cadastrada nos outros módulos (ou redefina sua senha).',
    );
    expect(fake.session).toBeNull();
    expect(await perfilCount(mail)).toBe(0);
  });

  it(nome('AUTH-06'), async () => {
    const mail = email('ativo');
    await insertAuthUser(db, { email: mail, password: PASS, meta: planlifeMeta() });
    const { fake, svc } = setup();
    const r = await svc.cadastrarPlanLife({ nome: 'Davi', email: mail, password: PASS, aceitouTermos: true });
    expect(r).toMatchObject({ ok: false, code: 'ALREADY_ACTIVE', scenario: 'C' });
    expect(r.message).toBe('Este e-mail já está ativo no PlanLifeDRB. Faça login utilizando sua senha do ecossistema.');
    expect(fake.session).toBeNull();
    expect(fake.calls.at(-1)).toBe('signOut');
    expect(await perfilCount(mail)).toBe(1);
  });

  it(nome('AUTH-07'), async () => {
    const { fake, svc } = setup();
    expect((await svc.cadastrarPlanLife({ nome: 'Davi', email: email(), password: PASS, aceitouTermos: false })).code).toBe('TERMS_NOT_ACCEPTED');
    expect((await svc.cadastrarPlanLife({ nome: 'Davi', email: 'nao-e-email', password: PASS, aceitouTermos: true })).code).toBe('INVALID_INPUT');
    expect((await svc.cadastrarPlanLife({ nome: 'Davi', email: email(), password: '1234567', aceitouTermos: true })).code).toBe('WEAK_PASSWORD');
    expect(fake.calls).toEqual([]);
  });
});

describe('authService — login', () => {
  it(nome('AUTH-08'), async () => {
    const mail = email('login');
    await insertAuthUser(db, { email: mail, password: PASS, meta: planlifeMeta() });
    const { fake, svc } = setup();
    const r = await svc.loginPlanLife(mail, PASS);
    expect(r).toMatchObject({ ok: true, code: 'LOGIN_OK' });
    expect(fake.session).not.toBeNull();
  });

  it(nome('AUTH-09'), async () => {
    const mail = email('so-estoque');
    await insertAuthUser(db, { email: mail, password: PASS, meta: estoqueMeta() });
    const { fake, svc } = setup();
    const r = await svc.loginPlanLife(mail, PASS);
    expect(r).toMatchObject({ ok: false, code: 'MODULE_NOT_ACTIVATED', showEcosystemBanner: true, message: MESSAGES.MODULE_NOT_ACTIVATED });
    expect(fake.session).toBeNull();
    expect(fake.calls).toEqual(['signInWithPassword', 'signOut']);
  });

  it(nome('AUTH-10'), async () => {
    const mail = email('inativo');
    const u = await insertAuthUser(db, { email: mail, password: PASS, meta: planlifeMeta() });
    await db.query('update planlifedrb.perfis set ativo = false where user_id = $1', [u.id]);
    const { fake, svc } = setup();
    const r = await svc.loginPlanLife(mail, PASS);
    expect(r.code).toBe('MODULE_NOT_ACTIVATED');
    expect(fake.session).toBeNull();
    // sanidade: com JWT válido o RLS ainda deixa ler o perfil (o bloqueio é pela flag ativo)
    const seen = await asRole(db, await claimsFor(db, u.id), (tx) => tx.query('select ativo from planlifedrb.perfis'));
    expect(seen.rows).toEqual([{ ativo: false }]);
  });

  it(nome('AUTH-11'), async () => {
    const mail = email('erro');
    await insertAuthUser(db, { email: mail, password: PASS, meta: planlifeMeta() });
    const { fake, svc } = setup();
    expect((await svc.loginPlanLife(mail, 'errada-123')).code).toBe('INVALID_CREDENTIALS');
    const pend = email('pendente');
    await insertAuthUser(db, { email: pend, password: PASS, meta: planlifeMeta(), confirmed: false });
    expect((await svc.loginPlanLife(pend, PASS)).code).toBe('EMAIL_NOT_CONFIRMED');
    expect(fake.session).toBeNull();
  });
});

describe('authService — robustez', () => {
  it(nome('AUTH-12'), async () => {
    const { fake, svc } = setup();
    fake.failNetwork = true;
    const a = await svc.loginPlanLife(email(), PASS);
    const b = await svc.cadastrarPlanLife({ nome: 'Davi', email: email(), password: PASS, aceitouTermos: true });
    expect(a).toMatchObject({ ok: false, code: 'ERROR' });
    expect(b).toMatchObject({ ok: false, code: 'ERROR' });
    expect(fake.session).toBeNull();
  });
});

describe('authService — troca de senha', () => {
  const NOVA = 'nova-senha-456';

  async function logado(prefixo: string) {
    const mail = email(prefixo);
    await insertAuthUser(db, { email: mail, password: PASS, meta: planlifeMeta() });
    const { fake, svc } = setup();
    expect((await svc.loginPlanLife(mail, PASS)).code).toBe('LOGIN_OK');
    fake.calls = [];
    return { fake, svc, mail };
  }

  it(nome('AUTH-13'), async () => {
    const { fake, svc, mail } = await logado('troca');
    const r = await svc.trocarSenhaPlanLife(PASS, NOVA);
    expect(r).toMatchObject({ ok: true, code: 'PASSWORD_CHANGED', message: MESSAGES.PASSWORD_CHANGED });
    expect(fake.calls).toEqual(['signInWithPassword', 'updateUser', 'signOut:others']);
    expect(fake.session).not.toBeNull(); // este aparelho continua logado
    expect((await svc.loginPlanLife(mail, PASS)).code).toBe('INVALID_CREDENTIALS');
    expect((await svc.loginPlanLife(mail, NOVA)).code).toBe('LOGIN_OK');
  });

  it(nome('AUTH-14'), async () => {
    const { fake, svc, mail } = await logado('troca-erro');
    expect(await svc.trocarSenhaPlanLife('errada-123', NOVA)).toMatchObject({ ok: false, code: 'WRONG_CURRENT_PASSWORD' });
    expect(await svc.trocarSenhaPlanLife(PASS, PASS)).toMatchObject({ ok: false, code: 'SAME_PASSWORD' });
    expect(await svc.trocarSenhaPlanLife(PASS, 'curta1')).toMatchObject({ ok: false, code: 'WEAK_PASSWORD' });
    expect(await svc.trocarSenhaPlanLife('', NOVA)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(fake.calls).not.toContain('updateUser');
    await svc.logoutPlanLife();
    expect(await svc.trocarSenhaPlanLife(PASS, NOVA)).toMatchObject({ ok: false, code: 'SESSION_MISSING' });
    // nada mudou: a senha antiga continua valendo
    expect((await svc.loginPlanLife(mail, PASS)).code).toBe('LOGIN_OK');
  });

  it(nome('AUTH-15'), async () => {
    const a = await logado('troca-reauth');
    a.fake.requireReauth = true;
    expect(await a.svc.trocarSenhaPlanLife(PASS, NOVA)).toMatchObject({ ok: false, code: 'ERROR' });
    expect((await a.svc.loginPlanLife(a.mail, PASS)).code).toBe('LOGIN_OK');

    const b = await logado('troca-outros');
    b.fake.failSignOutOthers = true;
    const r = await b.svc.trocarSenhaPlanLife(PASS, NOVA);
    expect(r).toMatchObject({ ok: true, code: 'PASSWORD_CHANGED', message: 'Senha alterada.' });

    const c = await logado('troca-rede');
    c.fake.failNetwork = true;
    expect(await c.svc.trocarSenhaPlanLife(PASS, NOVA)).toMatchObject({ ok: false, code: 'ERROR' });
  });
});
