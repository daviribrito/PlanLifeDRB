import { type ReactElement, type ReactNode, createElement, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecoveryCodes, RecoveryCodesView } from '../components/vault/RecoveryCodes';
import { isLoginSessionError } from './session-error';
import {
  TEXT,
  canSubmitRegen,
  canSubmitReset,
  codesAsText,
  codesFile,
  entryCountText,
  isTempLock,
  isUnconfirmed,
  lockDetails,
  lockTime,
  lockedText,
  regenBody,
  regenErrorText,
  regenLockedText,
  confirmErrorText,
  isSetupChanged,
  resetErrorText,
  setupErrorText,
} from './vault-recovery';

/** PL-028 — regras das telas de reset do Cofre e dos códigos de recuperação (spec §11 P8). */

const CODES = Array.from({ length: 8 }, (_, i) => `AAAA${i}-BBBBB-CCCCC-DDDDD`);
afterEach(() => vi.unstubAllGlobals());

describe('botão "Apagar Cofre"', () => {
  const ready = { password: 'x', phrase: 'APAGAR COFRE', locked: false, busy: false };
  it('libera só com a frase exata e a senha preenchida', () => {
    expect(canSubmitReset(ready)).toBe(true);
    expect(canSubmitReset({ ...ready, password: '' })).toBe(false);
  });
  it.each(['', 'apagar cofre', 'Apagar Cofre', 'APAGAR COFRE ', ' APAGAR COFRE', 'APAGAR  COFRE', 'APAGAR', 'APAGAR COFRE'])('frase %j não libera', (phrase) => {
    expect(canSubmitReset({ ...ready, phrase })).toBe(false);
  });
  it('trava com bloqueio ativo ou envio pendente', () => {
    expect(canSubmitReset({ ...ready, locked: true })).toBe(false);
    expect(canSubmitReset({ ...ready, busy: true })).toBe(false);
  });
});

describe('gerar novos códigos: liberação e corpo', () => {
  it('exige a palavra mestre e um código completo', () => {
    const s = { master: 'm', code: '123456', recovery: false, busy: false };
    expect(canSubmitRegen(s)).toBe(true);
    expect(canSubmitRegen({ ...s, master: '' })).toBe(false);
    expect(canSubmitRegen({ ...s, code: '12345' })).toBe(false);
    expect(canSubmitRegen({ ...s, busy: true })).toBe(false);
    expect(canSubmitRegen({ ...s, recovery: true, code: 'AAAA' })).toBe(false);
    expect(canSubmitRegen({ ...s, recovery: true, code: CODES[0]! })).toBe(true);
  });
  it('envia exatamente um dos dois códigos', () => {
    expect(regenBody({ master: 'm', code: '123456', recovery: false })).toEqual({ masterPassword: 'm', totpCode: '123456' });
    expect(regenBody({ master: 'm', code: ' AAAAA-BBBBB ', recovery: true })).toEqual({ masterPassword: 'm', recoveryCode: 'AAAAA-BBBBB' });
  });
});

describe('401: credencial do Cofre errada não desloga; sessão de login expirada desloga', () => {
  it.each([
    ['/vault/reset', 401, 'INVALID_LOGIN_PASSWORD', false],
    ['/vault/recovery-codes', 401, 'VAULT_INVALID_CREDENTIALS', false],
    ['/vault/unlock', 401, 'VAULT_INVALID_CREDENTIALS', false],
    ['/vault/reset', 401, 'UNAUTHORIZED', true],
    ['/vault/status', 401, 'UNAUTHORIZED', true],
    ['/habits', 401, 'UNAUTHORIZED', true],
    ['/auth/login', 401, 'UNAUTHORIZED', false],
    ['/auth/password', 400, 'BAD_REQUEST', false], // senha atual errada (BUG-QA-H1)
    ['/auth/password', 429, 'TOO_MANY_REQUESTS', false],
    ['/auth/password', 401, 'UNAUTHORIZED', true],
    ['/vault/entries', 423, 'VAULT_LOCKED', false],
  ])('%s %i %s → %s', (path, status, code, expected) => {
    expect(isLoginSessionError(path, status, code)).toBe(expected);
  });

  it('o cliente HTTP aplica a regra', async () => {
    const store = new Map([['plan.token', 'sessao']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    let code = 'INVALID_LOGIN_PASSWORD';
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { code, message: 'x' } }), { status: 401 }));
    vi.resetModules();
    const { api, auth } = await import('../api/client');
    await expect(api('/vault/reset', { body: {} })).rejects.toMatchObject({ code });
    expect(auth.token).toBe('sessao');
    code = 'UNAUTHORIZED';
    await expect(api('/vault/reset', { body: {} })).rejects.toMatchObject({ code });
    expect(auth.token).toBeNull();
    expect(store.has('plan.token')).toBe(false);
  });
});

describe('textos dos erros', () => {
  const at = new Date(2026, 11, 2, 14, 32);
  const until = at.toISOString();

  it('horário do bloqueio em HH:mm (ou "amanhã às"), nunca em ISO', () => {
    expect(lockTime(until, new Date(2026, 11, 2, 14, 17))).toBe('14:32');
    expect(lockTime(new Date(2026, 11, 3, 0, 5).toISOString(), new Date(2026, 11, 2, 23, 50))).toBe('amanhã às 00:05');
    for (const t of [lockedText(until), regenLockedText(until)]) {
      expect(t).toContain('14:32');
      expect(t).not.toContain(until);
    }
    expect(regenLockedText(null)).toContain('por alguns minutos');
  });

  it('senha de login errada: com e sem tentativas restantes (sem Cofre vêm nulas)', () => {
    const e = (attemptsLeft: number | null) => ({ status: 401, code: 'INVALID_LOGIN_PASSWORD', details: { attemptsLeft, lockedUntil: null } });
    expect(resetErrorText(e(3))).toBe('Senha de login incorreta · 3 tentativas restantes.');
    expect(resetErrorText(e(1))).toBe('Senha de login incorreta · 1 tentativa restante.');
    expect(resetErrorText(e(null))).toBe('Senha de login incorreta.');
    expect(resetErrorText({ status: 429, code: 'TOO_MANY_REQUESTS' })).toBe(TEXT.tooMany);
  });

  it('configuração: só o 429 tem texto próprio; o resto usa a mensagem da API (PL-036)', () => {
    expect(setupErrorText({ status: 429, code: 'TOO_MANY_REQUESTS' })).toBe(TEXT.setupTooMany);
    expect(setupErrorText({ status: 400, code: 'BAD_REQUEST' })).toBeNull();
  });

  it('confirmação: configuração trocada, bloqueio e credencial errada (sem dizer se foi a palavra ou o código) (PL-038)', () => {
    expect(isSetupChanged({ status: 409, code: 'VAULT_SETUP_CHANGED' })).toBe(true);
    expect(isSetupChanged({ status: 409, code: 'CONFLICT' })).toBe(false);
    expect(confirmErrorText({ status: 409, code: 'VAULT_SETUP_CHANGED' })).toBe(TEXT.setupChanged);
    expect(confirmErrorText({ status: 401, code: 'VAULT_INVALID_CREDENTIALS', details: { attemptsLeft: 2, lockedUntil: null } })).toBe(
      'Palavra mestre ou código inválidos · 2 tentativas restantes.',
    );
    const locked = confirmErrorText({ status: 423, code: 'VAULT_TEMP_LOCKED', details: { lockedUntil: until } })!;
    expect(locked).toContain('bloqueado até');
    expect(locked).not.toContain(until);
    expect(confirmErrorText({ status: 401, code: 'VAULT_INVALID_CREDENTIALS', details: { attemptsLeft: 0, lockedUntil: until } })).toContain('bloqueado até');
    expect(confirmErrorText({ status: 400, code: 'VALIDATION_ERROR' })).toBeNull();
  });

  it('bloqueio: 423 próprio ou 401 que acabou de bloquear; VAULT_LOCKED não é bloqueio', () => {
    expect(isTempLock({ status: 423, code: 'VAULT_TEMP_LOCKED', details: { lockedUntil: until } })).toBe(true);
    expect(isTempLock({ status: 401, code: 'VAULT_INVALID_CREDENTIALS', details: { attemptsLeft: 0, lockedUntil: until } })).toBe(true);
    expect(isTempLock({ status: 401, code: 'INVALID_LOGIN_PASSWORD', details: { attemptsLeft: 2, lockedUntil: null } })).toBe(false);
    expect(isTempLock({ status: 423, code: 'VAULT_LOCKED' })).toBe(false);
    expect(lockDetails({ status: 400, code: 'VALIDATION_ERROR', details: [{ path: 'x' }] })).toEqual({ attemptsLeft: null, lockedUntil: null });
  });

  it('sem resposta (rede ou proxy) não promete que nada mudou; o 5xx da API, sim', () => {
    for (const e of [{ status: 0, code: 'NETWORK' }, { status: 502, code: 'ERROR' }]) {
      expect(isUnconfirmed(e)).toBe(true);
      expect(resetErrorText(e)).toBe(TEXT.resetNetwork);
      expect(regenErrorText(e)).toBe(TEXT.regenNetwork);
    }
    const internal = { status: 500, code: 'INTERNAL' };
    expect(resetErrorText(internal)).toBe(TEXT.resetGeneric);
    expect(regenErrorText(internal)).toBe(TEXT.regenGeneric);
  });

  it('contagem no singular e no plural', () => {
    expect(entryCountText(1)).toBe('1 senha guardada');
    expect(entryCountText(12)).toBe('12 senhas guardadas');
  });
});

describe('RecoveryCodes', () => {
  /** Procura o botão pelo texto na árvore de elementos (sem DOM). */
  function findButton(node: ReactNode, label: string): ReactElement<{ onClick: () => void; children: ReactNode; 'aria-disabled'?: boolean }> | null {
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = findButton(n as ReactNode, label);
        if (hit) return hit;
      }
      return null;
    }
    if (!isValidElement<{ onClick: () => void; children: ReactNode }>(node)) return null;
    if (node.type === 'button' && [node.props.children].flat().some((c) => c === label)) return node;
    return findButton(node.props.children, label);
  }
  const view = (ack: boolean, onDone: () => void) =>
    RecoveryCodesView({ codes: CODES, variant: 'regenerate', doneLabel: 'Concluir', ack, copied: false, onAck: () => {}, onCopy: () => {}, onDownload: () => {}, onDone });

  it('"Concluir" não faz nada até marcar "Guardei"', () => {
    const onDone = vi.fn();
    const blocked = findButton(view(false, onDone), 'Concluir')!;
    expect(blocked.props['aria-disabled']).toBe(true);
    blocked.props.onClick();
    expect(onDone).not.toHaveBeenCalled();
    const free = findButton(view(true, onDone), 'Concluir')!;
    expect(free.props['aria-disabled']).toBe(false);
    free.props.onClick();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('começa travado e mostra os 8 códigos; aviso de "anteriores" só na regeneração', () => {
    const html = (variant: 'setup' | 'regenerate') => renderToStaticMarkup(createElement(RecoveryCodes, { codes: CODES, variant, doneLabel: 'Concluir', onDone: () => {}, onAckChange: () => {} }));
    const regen = html('regenerate');
    for (const c of CODES) expect(regen).toContain(c);
    expect(regen).toContain('aria-label="8 códigos de recuperação"');
    expect(regen).toContain('aria-disabled="true"');
    expect(regen).toContain('Os anteriores deixaram de valer.');
    expect(html('setup')).not.toContain('Os anteriores deixaram de valer.');
  });

  it('copiar junta com quebra de linha; o .txt tem data no nome e cabeçalho', () => {
    expect(codesAsText(CODES).split('\n')).toEqual(CODES);
    const f = codesFile(CODES, new Date(2026, 11, 2, 9, 5));
    expect(f.name).toBe('planlifedrb-codigos-recuperacao-2026-12-02.txt');
    expect(f.content).toContain('Gerados em 02/12/2026 às 09:05\n');
    expect(f.content).toContain('Códigos gerados antes desta data não valem mais.\n');
    expect(f.content).toContain(`1. ${CODES[0]}\n`);
    expect(f.content).toContain(`8. ${CODES[7]}\n`);
  });

  it('nada vai para storage nem console', () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem });
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem });
    const log = vi.spyOn(console, 'log');
    renderToStaticMarkup(createElement(RecoveryCodes, { codes: CODES, variant: 'setup', doneLabel: 'Abrir o Cofre', onDone: () => {}, onAckChange: () => {} }));
    codesFile(CODES);
    codesAsText(CODES);
    expect(setItem).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
