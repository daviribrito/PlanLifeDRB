import { Check as CheckIcon, Clock, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, vault } from '../../api/client';
import type { VaultStatus } from '../../api/types';
import { isLoginSessionError } from '../../lib/session-error';
import { RESET_PHRASE, canSubmitReset, entryCountText, isTempLock, isUnconfirmed, lockDetails, lockedText, phraseMatches, resetErrorText } from '../../lib/vault-recovery';
import { toast } from '../Toast';
import { Notice, Sheet } from '../ui';
import { applyVaultDeleted, refreshVaultStatus, useVaultLock } from './vault-state';

/** Folha "Esqueci a palavra mestre" / "Apagar o Cofre" (ADR 0006 §1). Sem retry automático. */
export function ResetVaultSheet({ origin, status, onClose, onReset }: { origin: 'forgot' | 'settings'; status: VaultStatus; onClose: () => void; onReset: () => void }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [showWrong, setShowWrong] = useState(false);
  const [error, setError] = useState<{ text: string; field?: 'password' | 'phrase' } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false); // trava síncrona: Enter repetido não envia duas vezes
  const passwordRef = useRef<HTMLInputElement>(null);
  const phraseRef = useRef<HTMLInputElement>(null);
  const [lockedUntil, setLockedUntil] = useVaultLock(status.lockedUntil);

  const locked = !!lockedUntil;
  const ready = canSubmitReset({ password, phrase, locked, busy });
  const matches = phraseMatches(phrase);

  // "Frase errada" só depois do primeiro blur ou de 1 s sem digitar.
  useEffect(() => {
    if (!phrase || matches) return;
    const t = setTimeout(() => setShowWrong(true), 1000);
    return () => clearTimeout(t);
  }, [phrase, matches]);

  const finish = (next: VaultStatus) => {
    applyVaultDeleted(qc, next);
    toast('Cofre apagado.');
    onReset();
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const next = await api<VaultStatus>('/vault/reset', { body: { loginPassword: password, confirmation: phrase } });
      if (next?.configured !== false) throw new ApiError(0, 'NETWORK', 'Resposta incompleta');
      finish(next);
    } catch (err) {
      const f = err instanceof ApiError ? err : new ApiError(500, 'INTERNAL', '');
      if (isLoginSessionError('/vault/reset', f.status, f.code)) return; // o cliente já deslogou
      if (isUnconfirmed(f)) {
        // O reset é idempotente: se o Cofre já não existe, deu certo.
        const now = await refreshVaultStatus(qc).catch(() => null);
        if (now && !now.configured) return finish(now);
        setError({ text: resetErrorText(f) });
      } else if (isTempLock(f)) {
        vault.set(null); // o servidor também fechou o Cofre que estivesse aberto
        setPassword('');
        const now = await refreshVaultStatus(qc).catch(() => null);
        setLockedUntil(lockDetails(f).lockedUntil ?? now?.lockedUntil ?? null);
      } else {
        const field = f.code === 'INVALID_LOGIN_PASSWORD' ? 'password' : f.status === 400 ? 'phrase' : undefined;
        if (field === 'password') setPassword('');
        setError({ text: resetErrorText(f), field });
        if (field) (field === 'phrase' ? phraseRef : passwordRef).current?.focus();
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={origin === 'forgot' ? 'Esqueci a palavra mestre' : 'Apagar o Cofre'}
      describedBy="reset-warning"
      dismissible={!busy}
      onClose={onClose}
      stackedFooter
      footer={
        <>
          <button type="button" className="btn lg" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" form="reset-vault" className="btn destructive lg" aria-disabled={!ready} aria-describedby="reset-phrase-hint">
            {busy ? (
              <>
                <span className="spinner" /> Apagando…
              </>
            ) : (
              'Apagar Cofre'
            )}
          </button>
        </>
      }
    >
      <form id="reset-vault" className="form" onSubmit={submit}>
        {origin === 'forgot' && (
          <p>
            Lembrou? Feche e tente de novo. Se o problema é o celular, use <b>Perdi o celular — usar código de recuperação</b> na tela anterior.
          </p>
        )}
        <Notice tone="danger" id="reset-warning" icon={<TriangleAlert size={18} />} title="Não é possível recuperar a palavra mestre.">
          <p>
            Você pode apagar o Cofre e configurar de novo — <b>todas as senhas guardadas serão apagadas para sempre.</b>
          </p>
          <p className="num">
            {status.entryCount > 0 ? (
              <>
                {status.entryCount === 1 ? 'Será apagada' : 'Serão apagadas'} <b>{entryCountText(status.entryCount)}</b> e os códigos de recuperação.
              </>
            ) : (
              'O Cofre está vazio: só a configuração e os códigos serão apagados.'
            )}
          </p>
        </Notice>
        <div className="after-reset">
          <b>O que acontece depois</b>
          <ul>
            <li>O Cofre tranca em todas as abas e aparelhos.</li>
            <li>Você configura uma nova palavra mestre e um novo app autenticador.</li>
            <li>Sua conta e os outros módulos (rotina, hábitos, finanças) não mudam.</li>
          </ul>
        </div>
        {lockedUntil && (
          <Notice tone="warning" icon={<Clock size={18} />} role="alert">
            {lockedText(lockedUntil)}
          </Notice>
        )}
        <div className="field">
          <label htmlFor="reset-password">Senha de login</label>
          <input
            id="reset-password"
            ref={passwordRef}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            readOnly={busy}
            disabled={locked}
            aria-invalid={error?.field === 'password' || undefined}
            aria-describedby={error?.field === 'password' ? 'reset-error' : 'reset-password-hint'}
          />
          <span className="hint" id="reset-password-hint">
            A mesma que você usa para entrar no PlanLifeDRB.
          </span>
        </div>
        <div className="field">
          <label htmlFor="reset-phrase">
            Digite <b className="phrase">{RESET_PHRASE}</b> para confirmar
          </label>
          <input
            id="reset-phrase"
            ref={phraseRef}
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
            onBlur={() => phrase && setShowWrong(true)}
            readOnly={busy}
            disabled={locked}
            aria-invalid={error?.field === 'phrase' || undefined}
            aria-describedby={error?.field === 'phrase' ? 'reset-error' : 'reset-phrase-hint'}
          />
          <span className="hint" id="reset-phrase-hint" aria-live="polite">
            {matches ? (
              <span className="phrase-ok">
                <CheckIcon size={16} /> Frase confere.
              </span>
            ) : phrase && showWrong ? (
              'Digite exatamente APAGAR COFRE, em maiúsculas e com um espaço.'
            ) : (
              'O botão Apagar Cofre libera quando a frase estiver exata.'
            )}
          </span>
        </div>
        {error && (
          <p className="form-error" role="alert" id="reset-error">
            {error.text}
          </p>
        )}
      </form>
    </Sheet>
  );
}
