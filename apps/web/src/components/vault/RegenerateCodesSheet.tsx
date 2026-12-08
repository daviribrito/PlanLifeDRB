import { KeyRound, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, vault } from '../../api/client';
import { isLoginSessionError } from '../../lib/session-error';
import { useLeaveGuard } from '../../lib/useLeaveGuard';
import { RECOVERY_CODE_COUNT, TEXT, canSubmitRegen, codesLeaveText, isTempLock, isUnconfirmed, lockDetails, regenBody, regenErrorText, regenLockedText } from '../../lib/vault-recovery';
import { toast } from '../Toast';
import { Notice, Sheet } from '../ui';
import { OtpInput } from './OtpInput';
import { RecoveryCodes } from './RecoveryCodes';
import { applyVaultDeleted, refreshVaultStatus } from './vault-state';

/** Por que a folha fechou sem gerar: Cofre bloqueado, sessão do Cofre perdida ou Cofre apagado em outro lugar. */
export type RegenInterruption = 'blocked' | 'session' | 'deleted';

/**
 * Folha "Gerar novos códigos" (ADR 0006 §2): confirmar e, depois, ver os códigos uma vez. Usa `api()` direto,
 * nunca `useMutation`/`useAction`: o cache de mutações guardaria os códigos da resposta.
 */
export function RegenerateCodesSheet({ codesLeft, onClose, onInterrupted }: { codesLeft: number; onClose: () => void; onInterrupted: (why: RegenInterruption) => void }) {
  const qc = useQueryClient();
  const [master, setMaster] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<{ text: string; kind: 'credential' | 'network' | 'other'; totpHint?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [ack, setAck] = useState(false);
  const sending = useRef(false); // trava síncrona: Enter repetido não envia duas vezes
  const masterRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const ready = canSubmitRegen({ master, code, recovery, busy });
  // A resposta troca `busy` por `codes` no mesmo render: não há intervalo sem guarda.
  useLeaveGuard(codesLeaveText({ variant: 'regenerate', sending: busy, shown: !!codes, ack }));

  useEffect(() => {
    if (codes) titleRef.current?.focus(); // anuncia "Seus novos códigos"
  }, [codes]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ recoveryCodes?: string[] }>('/vault/recovery-codes', { body: regenBody({ master, code, recovery }), vault: true });
      if (!Array.isArray(r?.recoveryCodes)) throw new ApiError(0, 'NETWORK', 'Resposta incompleta');
      setMaster('');
      setCode('');
      setCodes(r.recoveryCodes);
      void qc.invalidateQueries();
    } catch (err) {
      const f = err instanceof ApiError ? err : new ApiError(500, 'INTERNAL', '');
      if (isLoginSessionError('/vault/recovery-codes', f.status, f.code)) return; // o cliente já deslogou
      if (isTempLock(f) || f.status === 423) {
        vault.set(null);
        const now = await refreshVaultStatus(qc).catch(() => null);
        if (now && !now.configured) {
          applyVaultDeleted(qc, now);
          toast(TEXT.deletedElsewhere, 'error');
          return onInterrupted('deleted');
        }
        const until = lockDetails(f).lockedUntil ?? now?.lockedUntil ?? null;
        const blocked = isTempLock(f) || until !== null;
        toast(blocked ? regenLockedText(until) : TEXT.regenSession, 'error');
        return onInterrupted(blocked ? 'blocked' : 'session');
      }
      setCode('');
      const credential = f.code === 'VAULT_INVALID_CREDENTIALS';
      setError({ text: regenErrorText(f), kind: credential ? 'credential' : isUnconfirmed(f) ? 'network' : 'other', totpHint: credential && !recovery });
      if (credential) setShake(true);
      (f.status === 400 ? masterRef : codeRef).current?.focus();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const invalid = error?.kind === 'credential';
  return (
    <Sheet
      title={codes ? 'Seus novos códigos' : 'Gerar novos códigos'}
      titleRef={titleRef}
      describedBy={codes ? undefined : 'regen-warning'}
      // Com códigos na tela, só fecha depois de "Guardei".
      dismissible={codes ? ack : !busy}
      onClose={onClose}
      stackedFooter
      footer={
        codes ? undefined : (
          <>
            <button type="button" className="btn lg" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button type="submit" form="regen-codes" className="btn primary lg" aria-disabled={!ready} aria-describedby="regen-warning">
              {busy ? (
                <>
                  <span className="spinner" /> Gerando…
                </>
              ) : (
                'Gerar novos códigos'
              )}
            </button>
          </>
        )
      }
    >
      {codes ? (
        <RecoveryCodes codes={codes} variant="regenerate" doneLabel="Concluir" onDone={onClose} onAckChange={setAck} />
      ) : (
        <form id="regen-codes" className="form" onSubmit={submit}>
          <Notice tone="warning" id="regen-warning" icon={<KeyRound size={18} />} title="Os códigos atuais deixarão de funcionar.">
            <p>Inclusive os que você ainda não usou. Você recebe 8 códigos novos, que aparecem uma única vez.</p>
            <p className="num">
              Hoje você tem <b>{codesLeft}</b> de {RECOVERY_CODE_COUNT} disponíveis.
            </p>
          </Notice>
          <div className="field">
            <label htmlFor="regen-master">Palavra mestre</label>
            <input
              id="regen-master"
              ref={masterRef}
              type="password"
              autoComplete="current-password"
              value={master}
              onChange={(e) => setMaster(e.target.value)}
              readOnly={busy}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? 'regen-error' : undefined}
            />
          </div>
          <div className={`field${shake ? ' shake' : ''}`} onAnimationEnd={() => setShake(false)}>
            {recovery ? <label htmlFor="regen-recovery">Código de recuperação</label> : <span>Código do app autenticador</span>}
            {recovery ? (
              <input
                id="regen-recovery"
                ref={codeRef}
                className="mono"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={64}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                readOnly={busy}
                aria-invalid={invalid || undefined}
                aria-describedby={invalid ? 'regen-error' : undefined}
              />
            ) : (
              <OtpInput value={code} onChange={setCode} inputRef={codeRef} readOnly={busy} invalid={invalid} describedBy={invalid ? 'regen-error' : undefined} />
            )}
            <button type="button" className="btn plain sm touch" disabled={busy} onClick={() => (setRecovery(!recovery), setCode(''), setError(null))}>
              {recovery ? 'Usar o app autenticador' : 'Usar um código de recuperação'}
            </button>
          </div>
          {error?.kind === 'network' && (
            <Notice tone="danger" icon={<TriangleAlert size={18} />} role="alert">
              {error.text}
            </Notice>
          )}
          {error && error.kind !== 'network' && (
            <div className="field" role="alert" id="regen-error">
              <p className="form-error">{error.text}</p>
              {error.totpHint && <span className="hint">Se acabou de usar este código, espere o app mostrar um novo.</span>}
            </div>
          )}
        </form>
      )}
    </Sheet>
  );
}
