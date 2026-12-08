import { Check as CheckIcon, CircleCheck, Copy, Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { codesAsText, codesFile } from '../../lib/vault-recovery';
import { toast } from '../Toast';
import { Check, Notice } from '../ui';

type Variant = 'setup' | 'regenerate';

/**
 * Os 8 códigos de recuperação, mostrados UMA vez (setup e regeneração). Eles vivem só nas props/estado de
 * quem chamou: nunca em cache do React Query, storage, URL ou log. A guarda de saída também é de quem chamou
 * (`useLeaveGuard(codesLeaveText(...))`), porque precisa valer desde o envio, antes de esta tela existir.
 */
export function RecoveryCodes({
  codes,
  variant,
  onDone,
  doneLabel,
  onAckChange,
}: {
  codes: string[];
  variant: Variant;
  onDone: () => void;
  doneLabel: string;
  /** Avisa quem chamou quando "Guardei" muda (só depois dá para fechar a folha ou sair sem perguntar). */
  onAckChange: (ack: boolean) => void;
}) {
  const [ack, setAck] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);


  async function copy() {
    try {
      await navigator.clipboard.writeText(codesAsText(codes));
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
      toast('Códigos copiados');
    } catch {
      toast('Não foi possível copiar. Selecione os códigos ou baixe o .txt.', 'error');
    }
  }

  function download() {
    const { name, content } = codesFile(codes);
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <RecoveryCodesView
      codes={codes}
      variant={variant}
      doneLabel={doneLabel}
      ack={ack}
      copied={copied}
      onAck={(v) => {
        setAck(v);
        onAckChange(v);
      }}
      onCopy={copy}
      onDownload={download}
      onDone={onDone}
    />
  );
}

/** Parte visual, sem estado (testável sem navegador). */
export function RecoveryCodesView({
  codes,
  variant,
  doneLabel,
  ack,
  copied,
  onAck,
  onCopy,
  onDownload,
  onDone,
}: {
  codes: string[];
  variant: Variant;
  doneLabel: string;
  ack: boolean;
  copied: boolean;
  onAck: (v: boolean) => void;
  onCopy: () => void;
  onDownload: () => void;
  onDone: () => void;
}) {
  return (
    <div className="form step-in">
      {variant === 'regenerate' && (
        <Notice tone="success" icon={<CircleCheck size={18} />} title="Novos códigos gerados.">
          Os anteriores deixaram de valer.
        </Notice>
      )}
      <p>
        <b>Guarde estes códigos em um lugar seguro.</b> Cada um destranca o Cofre uma única vez se você perder o celular. Eles não serão mostrados de novo.
      </p>
      <ol className="recovery" aria-label={`${codes.length} códigos de recuperação`}>
        {codes.map((c, i) => (
          <li key={c}>
            <span className="n">{i + 1} · </span>
            <span className="code">{c}</span>
          </li>
        ))}
      </ol>
      <div className="codes-actions">
        <button type="button" className="btn" onClick={onCopy}>
          {copied ? <CheckIcon size={16} /> : <Copy size={16} />} {copied ? 'Copiado' : 'Copiar todos'}
        </button>
        <button type="button" className="btn" onClick={onDownload}>
          <Download size={16} /> Baixar .txt
        </button>
      </div>
      <div className="ack-row" onClick={() => onAck(!ack)}>
        <Check on={ack} onChange={onAck} label="Guardei os códigos em um lugar seguro" />
        <span aria-hidden>Guardei os códigos em um lugar seguro</span>
      </div>
      <div className="field">
        <button type="button" className="btn primary lg" aria-disabled={!ack} aria-describedby={ack ? undefined : 'codes-ack-hint'} onClick={() => ack && onDone()}>
          {doneLabel}
        </button>
        {!ack && (
          <span className="hint" id="codes-ack-hint">
            Marque a caixa acima para continuar.
          </span>
        )}
      </div>
    </div>
  );
}
