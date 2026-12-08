import { expect, it } from 'vitest';
import { entryScreen } from './login-entry';

/** BUG-QA-H3 — "Primeiro acesso" só quando não há nenhum usuário. */

const FIRST = 'Primeiro acesso: crie sua conta pessoal.';

it('sem usuários e com cadastro aberto: abre em criar conta, com o texto de primeiro acesso', () => {
  const s = { registrationOpen: true, hasUsers: false };
  expect(entryScreen(s, 'register')).toEqual({ start: 'register', canSwitch: false, text: FIRST });
});

it('com usuários e cadastro aberto: abre em entrar, oferece criar conta e nunca fala em primeiro acesso', () => {
  const s = { registrationOpen: true, hasUsers: true };
  expect(entryScreen(s, 'login')).toMatchObject({ start: 'login', canSwitch: true });
  expect(entryScreen(s, 'register')).toMatchObject({ canSwitch: true, text: 'Crie sua conta para começar a usar.' });
});

it.each([
  ['cadastro fechado com usuários', { registrationOpen: false, hasUsers: true }],
  ['cadastro fechado sem usuários', { registrationOpen: false, hasUsers: false }],
  ['status indisponível', null],
])('%s: só entrar', (_name, s) => {
  const e = entryScreen(s, 'login');
  expect(e).toMatchObject({ start: 'login', canSwitch: false });
  expect(e.text).not.toBe(FIRST);
});

it('API antiga, sem `hasUsers`: não supõe primeiro acesso', () => {
  expect(entryScreen({ registrationOpen: true } as never)).toMatchObject({ start: 'login', canSwitch: true });
});
