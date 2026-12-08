import QRCode from 'qrcode';
import { Check, Copy, Dices, Eye, EyeOff, History, KeyRound, Lock, LockKeyhole, Plus, RefreshCw, Search, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { ApiError, api, errorMessage, vault } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { Strength, VaultEntry, VaultStatus } from '../api/types';
import { PageHeader } from '../components/PageHeader';
import { toast } from '../components/Toast';
import { Empty, Notice, Segmented, Sheet, Skeleton, Switch } from '../components/ui';
import { OtpInput } from '../components/vault/OtpInput';
import { RecoveryCodes } from '../components/vault/RecoveryCodes';
import { RegenerateCodesSheet } from '../components/vault/RegenerateCodesSheet';
import { ResetVaultSheet } from '../components/vault/ResetVaultSheet';
import { type VaultNavState, applyVaultDeleted, forgetVaultQueries, refreshVaultStatus, useVaultLock } from '../components/vault/vault-state';
import { brDate } from '../lib/format';
import { useLeaveGuard } from '../lib/useLeaveGuard';
import { daysUntilExpiry, expiresAtFromDays, expiryAriaLabel, expiryLabel, expiryStatus, localToday, SOON_WINDOW_DAYS } from '../lib/vault-calc';
import { RECOVERY_CODE_COUNT, TEXT, codesLeaveText, isTempLock, confirmErrorText, isSetupChanged, lockDetails, lockTime, setupErrorText } from '../lib/vault-recovery';

/** Sessão do cofre: 10 min sem uso (espelha o servidor). */
const SESSION_MS = 10 * 60_000;
/** Janela de "vence em breve" na lista: a mesma da API (EXPIRING_WINDOW_DAYS), para a pílula concordar com o filtro "Vencendo". */
const SOON_DAYS = SOON_WINDOW_DAYS;
const SETUP_STEPS = ['Palavra mestre', 'App autenticador', 'Códigos de recuperação'];

export function VaultPage() {
  const [token, setToken] = useState(vault.token);
  const [expiresAt, setExpiresAt] = useState<number>(Date.now() + SESSION_MS);
  const status = useApi<VaultStatus>('/vault/status', { vault: true });
  const qc = useQueryClient();
  const nav = useNavigate();
  const { state: navState, pathname } = useLocation();
  const [arrived] = useState<VaultNavState>(() => (navState as VaultNavState | null) ?? {});
  const [justReset, setJustReset] = useState(!!arrived.justReset);
  const [codesNext, setCodesNext] = useState(arrived.next === 'recovery-codes'); // abrir a folha ao destrancar
  // Do envio da confirmação até "Abrir o Cofre": um status relido no meio (já configurado) não troca a tela.
  const [finishingSetup, setFinishingSetup] = useState(false);
  // Fica na página (não no Cofre aberto) para não sumir com os códigos na tela se o Cofre trancar.
  const [sheet, setSheet] = useState<'reset' | 'codes' | null>(null);
  const wasOpen = useRef(false);
  const handlingLock = useRef(false);

  // O estado da navegação vale uma vez: recarregar a página não repete a nota nem reabre a folha.
  useEffect(() => {
    if (navState) nav(pathname, { replace: true, state: null });
  }, [navState, nav, pathname]);

  const open = (t: string) => {
    vault.set(t);
    // Um 423 da sessão anterior guardado no cache trancaria o Cofre de novo assim que ele abrisse.
    forgetVaultQueries(qc);
    setToken(t);
    setExpiresAt(Date.now() + SESSION_MS);
    setJustReset(false);
    setFinishingSetup(false);
    qc.invalidateQueries();
  };
  // O Cofre já existe: quem sair sem "Abrir o Cofre" e voltar deve ver a tela trancada, não a configuração.
  const setupConfirmed = () => void qc.invalidateQueries();
  const lock = async () => {
    wasOpen.current = false;
    await api('/vault/lock', { method: 'POST' }).catch(() => undefined);
    vault.set(null);
    setToken(null);
    qc.invalidateQueries();
  };
  const touch = () => setExpiresAt(Date.now() + SESSION_MS);
  const onLocked = async (why: 'idle' | 'server') => {
    if (handlingLock.current) return;
    handlingLock.current = true;
    vault.set(null);
    // Trancado pelo servidor: pergunta o motivo antes de avisar (pode ter sido apagado em outra aba).
    const now = why === 'server' ? await refreshVaultStatus(qc).catch(() => null) : null;
    if (now && !now.configured) {
      applyVaultDeleted(qc, now);
      setJustReset(true);
      toast(TEXT.deletedElsewhere, 'error');
    } else {
      toast(why === 'idle' ? TEXT.idle : TEXT.locked, 'error');
      qc.invalidateQueries();
    }
    wasOpen.current = false;
    setToken(null);
    handlingLock.current = false;
  };

  const unlocked = !!token && !!status.data?.unlocked;
  // O status pode revelar que o Cofre fechou antes de qualquer 423 (ex.: ao voltar para esta aba).
  useEffect(() => {
    if (unlocked) wasOpen.current = true;
    else if (wasOpen.current && token) void onLocked('server');
    if (unlocked && codesNext) {
      setCodesNext(false);
      setSheet('codes');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, token, codesNext]);

  if (status.isLoading || !status.data) {
    return (
      <main className="page vault">
        <Skeleton h={400} r={16} />
      </main>
    );
  }
  const s = status.data;

  return (
    <main className="page vault">
      {!s.configured || finishingSetup ? (
        <VaultSetup onDone={open} onFinishing={setFinishingSetup} onConfirmed={setupConfirmed} pending={s.pendingConfirmation} justReset={justReset} />
      ) : !unlocked ? (
        <VaultUnlock status={s} onUnlock={open} onForgot={() => setSheet('reset')} />
      ) : (
        <VaultOpen status={s} expiresAt={expiresAt} onLock={lock} onTouch={touch} onLocked={onLocked} onNewCodes={() => setSheet('codes')} />
      )}
      {sheet === 'reset' && (
        <ResetVaultSheet
          origin="forgot"
          status={s}
          onClose={() => setSheet(null)}
          onReset={() => {
            setSheet(null);
            setCodesNext(false);
            setJustReset(true);
          }}
        />
      )}
      {sheet === 'codes' && (
        <RegenerateCodesSheet
          codesLeft={s.recoveryCodesLeft}
          onClose={() => setSheet(null)}
          onInterrupted={(why) => {
            setSheet(null);
            setToken(null);
            if (why === 'session') setCodesNext(true);
            if (why === 'deleted') setJustReset(true);
          }}
        />
      )}
    </main>
  );
}

// --------------------------------------------------------------------- setup

function VaultSetup({
  onDone,
  onFinishing,
  onConfirmed,
  pending,
  justReset,
}: {
  onDone: (token: string) => void;
  /** `true` ao enviar a confirmação (a página não pode trocar de tela até `onDone`); `false` se o envio falhar. */
  onFinishing: (on: boolean) => void;
  /** O Cofre foi ativado e os códigos vão aparecer. */
  onConfirmed: () => void;
  pending: boolean;
  /** O Cofre acabou de ser apagado: lembra de remover a conta antiga do app autenticador. */
  justReset: boolean;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (justReset) titleRef.current?.focus(); // o leitor de tela anuncia a nova tela
  }, [justReset]);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [master, setMaster] = useState('');
  const [confirm, setConfirm] = useState('');
  const [secret, setSecret] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  const strength = useStrength(master);
  useLeaveGuard(codesLeaveText({ variant: 'setup', sending: step === 2 && busy, shown: step === 3, ack }));

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (master.length < 12) return setError('Use ao menos 12 caracteres. Uma frase longa é mais forte e fácil de lembrar.');
    if (master !== confirm) return setError('As duas palavras mestre não conferem.');
    setBusy(true);
    try {
      const r = await api<{ secret: string; otpauthUri: string }>('/vault/setup', { body: { masterPassword: master } });
      setSecret(r);
      setQr(await QRCode.toDataURL(r.otpauthUri, { margin: 1, width: 220, color: { dark: '#000000', light: '#ffffff' } }));
      setStep(2);
    } catch (err) {
      setError((err instanceof ApiError && setupErrorText(err)) || errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    onFinishing(true);
    try {
      const r = await api<{ recoveryCodes: string[]; vaultToken: string }>('/vault/setup/confirm', { body: { masterPassword: master, code } });
      setCodes(r.recoveryCodes);
      setToken(r.vaultToken);
      setStep(3);
      onConfirmed();
    } catch (err) {
      onFinishing(false);
      if (err instanceof ApiError && isSetupChanged(err)) {
        // O QR na tela é de uma configuração que já não existe: volta à etapa 1 (a palavra digitada continua nos campos).
        setSecret(null);
        setQr('');
        setCode('');
        setStep(1);
      }
      setError((err instanceof ApiError && confirmErrorText(err)) || errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vault-center">
      <div className="vault-hero">
        <span className="vault-glyph">
          <LockKeyhole size={32} />
        </span>
        <h1 className="large-title" ref={titleRef} tabIndex={-1}>
          Cofre de senhas
        </h1>
        <p className="secondary">
          {justReset
            ? 'Cofre apagado. Configure uma nova palavra mestre para voltar a usar.'
            : pending && step === 1
              ? 'A configuração anterior não foi concluída. Recomece abaixo.'
              : 'Protegido por uma palavra mestre e verificação em duas etapas.'}
        </p>
      </div>

      {justReset && step === 1 && (
        <Notice tone="warning" icon={<TriangleAlert size={18} />} title="Antes de continuar, apague a conta antiga no app autenticador.">
          <p>
            Abra o Google Authenticator, Authy ou Microsoft Authenticator e remova a conta <b>PlanLifeDRB</b> antiga — os códigos dela não funcionam mais. No passo 2 você cadastra a nova.
          </p>
        </Notice>
      )}

      <div className="card vault-setup-card">
        <SetupSteps step={step} />
        {step === 1 && (
          <form className="form" onSubmit={start}>
            <label className="field">
              <span>Palavra mestre</span>
              <input type="password" value={master} onChange={(e) => setMaster(e.target.value)} autoComplete="new-password" autoFocus={!justReset} />
              <StrengthMeter strength={strength} />
            </label>
            <label className="field">
              <span>Repita a palavra mestre</span>
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
            </label>
            <p className="footnote secondary">
              Ela nunca é guardada: se você esquecer, as senhas não podem ser recuperadas. Use algo diferente da senha de login.
            </p>
            {error && <p className="form-error">{error}</p>}
            <button className="btn ink lg vault-ink" disabled={busy}>
              {busy ? <span className="spinner" /> : 'Continuar'}
            </button>
          </form>
        )}

        {step === 2 && secret && (
          <form className="form" onSubmit={confirmCode}>
            {justReset && (
              <Notice tone="warning" icon={<TriangleAlert size={18} />}>
                Use a conta nova. Apague a antiga do app para não confundir os códigos.
              </Notice>
            )}
            <div className="qr-row">
              <img src={qr} alt="QR code para o app autenticador" width={180} height={180} className="qr" />
              <div className="stack">
                <p>
                  Escaneie com o <b>Google Authenticator</b>, <b>Authy</b> ou <b>Microsoft Authenticator</b>.
                </p>
                <span className="footnote secondary">Ou digite a chave manualmente:</span>
                <code className="secret num">{secret.secret.match(/.{1,4}/g)?.join(' ')}</code>
              </div>
            </div>
            <label className="field">
              <span>Código de 6 dígitos do app</span>
              <OtpInput value={code} onChange={setCode} />
            </label>
            {error && <p className="form-error">{error}</p>}
            <button className="btn ink lg vault-ink" disabled={busy || code.length !== 6}>
              {busy ? <span className="spinner" /> : 'Verificar'}
            </button>
          </form>
        )}

        {step === 3 && <RecoveryCodes codes={codes} variant="setup" doneLabel="Abrir o Cofre" onAckChange={setAck} onDone={() => onDone(token)} />}
      </div>
    </div>
  );
}

/** Indicador de etapas: círculos ligados por linha (atual preenchido, anterior com ✓, futuro cinza). */
function SetupSteps({ step }: { step: 1 | 2 | 3 }) {
  return (
    <ol className="vault-steps" aria-label="Etapas da configuração">
      {SETUP_STEPS.map((t, i) => {
        const n = i + 1;
        const state = n === step ? 'on' : n < step ? 'done' : 'todo';
        return (
          <li
            key={t}
            className={`vault-step-item ${state}`}
            aria-label={`Passo ${n} de 3: ${t}${state === 'done' ? ', concluído' : ''}`}
            aria-current={state === 'on' ? 'step' : undefined}
          >
            <span className="vault-step-dot num" aria-hidden>
              {state === 'done' ? <Check size={14} strokeWidth={3} /> : n}
            </span>
            <span className="vault-step-label" aria-hidden>
              {t}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// --------------------------------------------------------------------- destrancar

function VaultUnlock({ status, onUnlock, onForgot }: { status: VaultStatus; onUnlock: (t: string) => void; onForgot: () => void }) {
  const qc = useQueryClient();
  const [lockedUntil, setLockedUntil] = useVaultLock(status.lockedUntil);
  const [master, setMaster] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const r = await api<{ vaultToken: string; recoveryCodesLeft: number }>('/vault/unlock', {
        body: useRecovery ? { masterPassword: master, recoveryCode: code } : { masterPassword: master, totpCode: code },
      });
      if (useRecovery) toast(`Restam ${r.recoveryCodesLeft} códigos de recuperação`);
      onUnlock(r.vaultToken);
    } catch (err) {
      setCode('');
      if (err instanceof ApiError && isTempLock(err)) {
        // O texto do bloqueio sai de `lockedUntil`: a mensagem da API traz o horário em ISO.
        setLockedUntil(lockDetails(err).lockedUntil);
        void qc.invalidateQueries();
        return;
      }
      // Configuração mudou em outra aba (ex.: Cofre apagado): relê o status para ir à tela certa.
      if (err instanceof ApiError && (err.status === 400 || err.status === 423)) void qc.invalidateQueries();
      const left = err instanceof ApiError ? lockDetails(err).attemptsLeft : null;
      setError(errorMessage(err) + (left ? ` · ${left} tentativa(s) restante(s)` : ''));
      setShake(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="vault-center">
      <div className={`card vault-lock-card${shake ? ' shake' : ''}`} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(false)}>
        <div className="vault-hero">
          <span className="vault-lock-ic" aria-hidden>
            <LockKeyhole size={30} />
          </span>
          <h1 className="large-title">Cofre trancado</h1>
          <p className="secondary">
            {status.entryCount} senha{status.entryCount === 1 ? '' : 's'} guardada{status.entryCount === 1 ? '' : 's'}
            {status.expiredCount > 0 && <span className="danger-text"> · {status.expiredCount} vencida(s)</span>}
          </p>
        </div>
        <form className="form" onSubmit={submit}>
          {lockedUntil && (
            <p className="form-error" role="alert">
              Bloqueado por excesso de tentativas até {lockTime(lockedUntil)}.
            </p>
          )}
          <label className="field">
            <span>Palavra mestre</span>
            <input type="password" value={master} onChange={(e) => setMaster(e.target.value)} autoComplete="current-password" autoFocus />
          </label>
          <label className="field">
            <span>{useRecovery ? 'Código de recuperação' : 'Código do app autenticador'}</span>
            {useRecovery ? <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" className="num" /> : <OtpInput value={code} onChange={setCode} />}
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn ink lg vault-ink" disabled={busy || !!lockedUntil || !master || (!useRecovery && code.length !== 6)}>
            {busy ? <span className="spinner" /> : 'Destrancar'}
          </button>
          <button type="button" className="btn plain sm touch" onClick={() => (setUseRecovery(!useRecovery), setCode(''))}>
            {useRecovery ? 'Usar o app autenticador' : 'Perdi o celular — usar código de recuperação'}
          </button>
        </form>
      </div>
      <button type="button" className="btn plain sm touch vault-forgot" onClick={onForgot}>
        Esqueci a palavra mestre
      </button>
    </div>
  );
}

// --------------------------------------------------------------------- aberto

function VaultOpen({
  status,
  expiresAt,
  onLock,
  onTouch,
  onLocked,
  onNewCodes,
}: {
  status: VaultStatus;
  expiresAt: number;
  onLock: () => void;
  onTouch: () => void;
  onLocked: (why: 'idle' | 'server') => void;
  onNewCodes: () => void;
}) {
  const codesLeft = status.recoveryCodesLeft;
  const [filter, setFilter] = useState<'all' | 'expired' | 'expiring'>(status.expiredCount ? 'all' : 'all');
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<VaultEntry | 'new' | null>(null);
  const entries = useApi<VaultEntry[]>(`/vault/entries${filter !== 'all' ? `?status=${filter}` : ''}`, { vault: true });
  const remaining = useCountdown(expiresAt);

  useEffect(() => {
    if (entries.error instanceof ApiError && entries.error.status === 423) onLocked('server');
    else if (entries.data) onTouch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries.data, entries.error]);
  useEffect(() => {
    if (remaining <= 0) onLocked('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining <= 0]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (entries.data ?? []).filter((e) => !t || [e.title, e.username, e.url, e.category].some((v) => v?.toLowerCase().includes(t)));
  }, [entries.data, q]);

  const mm = Math.floor(remaining / 60_000);
  const ss = Math.floor((remaining % 60_000) / 1000);
  const today = localToday();

  /** Copia sem mostrar: busca a senha no servidor só para a área de transferência. */
  async function copy(e: VaultEntry) {
    try {
      const r = await api<{ password: string }>(`/vault/entries/${e.id}/reveal`, { method: 'POST', vault: true });
      await navigator.clipboard.writeText(r.password);
      onTouch();
      toast('Senha copiada');
    } catch (err) {
      if (err instanceof ApiError && err.status === 423) onLocked('server');
      else toast(errorMessage(err), 'error');
    }
  }

  return (
    <>
      <PageHeader
        title="Cofre"
        sub={
          <span className="vault-session">
            <ShieldCheck size={14} aria-hidden /> Destrancado · tranca sozinho em{' '}
            <span className="pill num vault-timer" aria-label={`${mm} min ${ss} s`}>
              {mm}:{String(ss).padStart(2, '0')}
            </span>
          </span>
        }
        actions={
          <>
            <button className="btn glass" onClick={onLock}>
              <Lock size={16} /> Trancar
            </button>
            <button className="btn ink vault-ink" onClick={() => setEditing('new')}>
              <Plus size={16} /> Nova senha
            </button>
          </>
        }
      />

      {codesLeft <= 2 && (
        <Notice
          tone="warning"
          icon={<TriangleAlert size={18} />}
          action={
            <button className="btn plain sm touch" onClick={onNewCodes}>
              Gerar novos
            </button>
          }
        >
          {codesLeft === 0
            ? 'Você não tem mais códigos de recuperação. Se perder o celular, a única saída será apagar o Cofre.'
            : codesLeft === 1
              ? 'Resta 1 código de recuperação. Gere novos antes que acabem.'
              : `Restam ${codesLeft} códigos de recuperação. Gere novos antes que acabem.`}
        </Notice>
      )}

      <section className="vault-layout">
        <div>
          <div className="vault-tools">
            <label className="vault-search">
              <Search size={16} aria-hidden />
              <input type="search" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por site, usuário ou categoria" aria-label="Buscar senhas" />
            </label>
            <Segmented
              label="Filtrar"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `Todas` },
                { value: 'expired', label: `Vencidas${status.expiredCount ? ` (${status.expiredCount})` : ''}` },
                { value: 'expiring', label: `Vencendo${status.expiringCount ? ` (${status.expiringCount})` : ''}` },
              ]}
            />
          </div>
          {entries.isLoading ? (
            <Skeleton h={300} r={16} />
          ) : list.length === 0 ? (
            <div className="card">
              <Empty icon={<KeyRound size={24} />} title={filter === 'all' && !q ? 'Cofre vazio' : 'Nada encontrado'}>
                {filter === 'all' && !q ? 'Adicione sua primeira senha. Você pode gerar uma senha forte automaticamente.' : 'Nenhuma senha corresponde ao filtro.'}
              </Empty>
            </div>
          ) : (
            <div className="list vault-list">
              {list.map((e) => (
                <div key={e.id} className="row vault-row">
                  <button type="button" className="vault-row-main" onClick={() => setEditing(e)}>
                    <span className="vault-row-ic" aria-hidden>
                      <KeyRound size={16} />
                    </span>
                    <span className="grow">
                      <span className="title" style={{ display: 'block' }}>
                        {e.title}
                      </span>
                      <span className="meta">{[siteOf(e.url), e.username, e.category].filter(Boolean).join(' · ') || '—'}</span>
                    </span>
                    <StrengthDots score={e.strength.score} />
                    <ExpiryPill entry={e} today={today} />
                  </button>
                  <button type="button" className="icon-btn ghost vault-copy" onClick={() => copy(e)} aria-label={`Copiar senha de ${e.title}`} title="Copiar senha">
                    <Copy size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="spread codes-row">
            <span>
              <KeyRound size={18} />
              <span>
                Códigos de recuperação · <b className="num">{codesLeft}</b> de {RECOVERY_CODE_COUNT} disponíveis
              </span>
            </span>
            <button className="btn glass sm touch" onClick={onNewCodes}>
              Gerar novos
            </button>
          </div>
        </div>
        <Generator />
      </section>

      {editing && <EntrySheet entry={editing === 'new' ? null : editing} rotation={status.rotationDays} onClose={() => setEditing(null)} onLocked={() => onLocked('server')} />}
    </>
  );
}

/** Selo de vencimento: vermelho "Vencida", âmbar "Vence em N dias" (janela da API); senha em dia não ganha selo. */
function ExpiryPill({ entry: e, today }: { entry: VaultEntry; today: string }) {
  const at = expiresAtFromDays(e.daysUntilExpiry, today);
  const s = expiryStatus(at, today, SOON_DAYS);
  if (s !== 'expired' && s !== 'soon') return null;
  const late = -daysUntilExpiry(at, today);
  return (
    <span
      className={`vault-expiry-pill ${s === 'expired' ? 'expired' : 'soon'}`}
      aria-label={expiryAriaLabel(at, today, SOON_DAYS)}
      title={s === 'expired' ? `Venceu há ${late} dia${late === 1 ? '' : 's'}` : undefined}
    >
      {expiryLabel(at, today, SOON_DAYS)}
    </span>
  );
}

/** "https://www.github.com/login" → "github.com". Texto livre fica como veio. */
function siteOf(url: string | null) {
  if (!url) return '';
  try {
    return new URL(url.includes('://') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function StrengthDots({ score }: { score: number }) {
  const colors = ['var(--c-red-ring)', 'var(--c-red-ring)', 'var(--c-vault-ring)', 'var(--c-habits-ring)', 'var(--c-habits-ring)'];
  return (
    <span className="strength-dots" aria-label={`Força ${score + 1} de 5`}>
      {[0, 1, 2, 3].map((i) => (
        <i key={i} style={{ background: i < Math.max(1, score) ? colors[score] : undefined }} />
      ))}
    </span>
  );
}

// --------------------------------------------------------------------- entrada

/** Exportada só para o teste. */
export function EntrySheet({ entry, rotation, onClose, onLocked }: { entry: VaultEntry | null; rotation: number; onClose: () => void; onLocked: () => void }) {
  const detail = useApi<VaultEntry>(entry ? `/vault/entries/${entry.id}` : null, { vault: true });
  const [f, setF] = useState({ title: entry?.title ?? '', username: entry?.username ?? '', url: entry?.url ?? '', category: entry?.category ?? '', notes: '', password: '' });
  const [revealed, setRevealed] = useState<string | null>(null);
  const [show, setShow] = useState(!entry);
  const [history, setHistory] = useState<{ password: string; changedAt: string }[] | null>(null);
  const [error, setError] = useState('');
  const strength = useStrength(f.password);

  useEffect(() => {
    if (detail.data) setF((x) => ({ ...x, notes: detail.data!.notes ?? '' }));
  }, [detail.data]);

  const handle = (e: unknown) => {
    if (e instanceof ApiError && e.status === 423) {
      onClose();
      onLocked();
      return true;
    }
    return false;
  };
  // Aba desatualizada (Cofre apagado ou trancado em outro lugar): o detalhe responde 423 ao abrir (BUG-QA-F2).
  useEffect(() => {
    handle(detail.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.error]);

  async function reveal() {
    if (!entry) return;
    try {
      const r = await api<{ password: string }>(`/vault/entries/${entry.id}/reveal`, { method: 'POST', vault: true });
      setRevealed(r.password);
      setShow(true);
    } catch (e) {
      if (!handle(e)) toast(errorMessage(e), 'error');
    }
  }
  async function copyPassword() {
    try {
      const pw = revealed ?? (await api<{ password: string }>(`/vault/entries/${entry!.id}/reveal`, { method: 'POST', vault: true })).password;
      await navigator.clipboard.writeText(pw);
      toast('Senha copiada');
    } catch (e) {
      if (!handle(e)) toast(errorMessage(e), 'error');
    }
  }
  async function generate() {
    const r = await api<{ password: string }>('/vault/generate', { body: { length: 20 } });
    setF((x) => ({ ...x, password: r.password }));
    setShow(true);
  }

  const save = useAction(
    () => {
      const body = {
        title: f.title.trim(),
        username: f.username || null,
        url: f.url || null,
        category: f.category || null,
        notes: f.notes || null,
        ...(f.password ? { password: f.password } : {}),
      };
      return entry
        ? api<VaultEntry>(`/vault/entries/${entry.id}`, { method: 'PATCH', body, vault: true })
        : api<VaultEntry>('/vault/entries', { body: f.password ? body : { ...body, generate: true }, vault: true });
    },
    {
      success: (r) => ((r as VaultEntry).generatedPassword ? 'Senha forte gerada e salva' : 'Senha salva'),
      onSuccess: onClose,
      silentError: true,
    },
  );
  const del = useAction(() => api(`/vault/entries/${entry!.id}`, { method: 'DELETE', vault: true }), { success: 'Senha excluída', onSuccess: onClose, silentError: true });

  return (
    <Sheet
      title={entry ? entry.title : 'Nova senha'}
      className="vault-sheet"
      initialFocus="#vault-entry-title"
      onClose={onClose}
      footer={
        <>
          {entry && (
            <button className="btn ghost vault-delete left" onClick={() => confirm(`Excluir "${entry.title}"? Não há como desfazer.`) && del.mutate(undefined, { onError: (e) => !handle(e) && setError(errorMessage(e)) })}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          <button className="btn glass" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn ink vault-ink"
            disabled={save.isPending}
            onClick={() => {
              setError('');
              if (!f.title.trim()) return setError('Dê um nome (ex.: o site ou serviço).');
              save.mutate(undefined, { onError: (e) => !handle(e) && setError(errorMessage(e)) });
            }}
          >
            Salvar
          </button>
        </>
      }
    >
      <div className="form">
        {entry && (
          <div className={`entry-status ${entry.status}`}>
            <span>
              Senha criada/alterada em <b className="num">{brDate(entry.passwordChangedAt.slice(0, 10))}</b> ({entry.ageDays} dias)
            </span>
            <span>
              {entry.status === 'expired'
                ? `Venceu: passou do prazo de ${rotation} dias. Gere uma nova abaixo.`
                : entry.status === 'expiring'
                  ? `Vence em ${entry.daysUntilExpiry} dias.`
                  : `Próxima troca em ${entry.daysUntilExpiry} dias.`}
            </span>
          </div>
        )}
        <label className="field">
          <span>Nome</span>
          <input id="vault-entry-title" className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ex.: GitHub, Banco, E-mail" />
        </label>
        <div className="form-row">
          <label className="field">
            <span>Usuário / e-mail</span>
            <input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} autoComplete="off" />
          </label>
          <label className="field">
            <span>Categoria</span>
            <input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Ex.: Trabalho" />
          </label>
        </div>
        <label className="field">
          <span>Site</span>
          <input className="input" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" />
        </label>

        {entry && (
          <div className="field">
            <span>Senha atual</span>
            <div className="pw-row">
              <code className="pw num">{revealed && show ? revealed : '••••••••••••••'}</code>
              <button type="button" className="icon-btn sm" onClick={() => (revealed ? setShow(!show) : reveal())} aria-label={show && revealed ? 'Ocultar senha' : 'Mostrar senha'}>
                {show && revealed ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
              <button type="button" className="icon-btn sm" onClick={copyPassword} aria-label="Copiar senha">
                <Copy size={16} />
              </button>
              {(detail.data?.notes !== undefined || true) && (
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Senhas anteriores"
                  onClick={async () => {
                    try {
                      setHistory(await api(`/vault/entries/${entry.id}/history`, { vault: true }));
                    } catch (e) {
                      handle(e);
                    }
                  }}
                >
                  <History size={16} />
                </button>
              )}
            </div>
            {history && (
              <ul className="pw-history">
                {history.length === 0 ? <li className="secondary">Sem senhas anteriores.</li> : history.map((h, i) => <li key={i} className="num">{brDate(h.changedAt.slice(0, 10))} · {'•'.repeat(8)}{h.password.slice(-2)}</li>)}
              </ul>
            )}
          </div>
        )}

        <label className="field">
          <span>{entry ? 'Nova senha (deixe vazio para manter)' : 'Senha (vazio = gerar automaticamente)'}</span>
          <div className="pw-row">
            <input type={show ? 'text' : 'password'} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" className="input num" />
            <button type="button" className="icon-btn sm" onClick={() => setShow(!show)} aria-label={show ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={show}>
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
            <button type="button" className="btn glass sm" onClick={generate}>
              <Dices size={14} /> Gerar
            </button>
          </div>
          {f.password && <StrengthMeter strength={strength} />}
        </label>
        <label className="field">
          <span>Notas</span>
          <textarea className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={3} />
        </label>
        {error && <p className="form-error">{error}</p>}
      </div>
    </Sheet>
  );
}

// --------------------------------------------------------------------- gerador

function Generator() {
  const [opts, setOpts] = useState({ length: 20, uppercase: true, lowercase: true, digits: true, symbols: true, excludeAmbiguous: true });
  const [pw, setPw] = useState<{ password: string; strength: Strength } | null>(null);
  const [spin, setSpin] = useState(0);
  async function gen(o = opts) {
    try {
      setPw(await api('/vault/generate', { body: o }));
      setSpin((s) => s + 1);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }
  useEffect(() => {
    gen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = (k: keyof typeof opts, v: boolean | number) => {
    const next = { ...opts, [k]: v };
    setOpts(next);
    gen(next);
  };
  return (
    <aside className="card generator">
      <div className="card-head">
        <h3>
          <span className="module" style={{ color: 'var(--c-vault)' }}>
            <Dices size={14} /> Gerador de senha
          </span>
        </h3>
      </div>
      <div className="gen-out" key={spin}>
        <code className="num">{pw?.password ?? '…'}</code>
      </div>
      {pw && <StrengthMeter strength={pw.strength} />}
      <div className="hstack" style={{ marginTop: 12 }}>
        <button className="btn glass sm" onClick={() => gen()}>
          <RefreshCw size={14} /> Outra
        </button>
        <button
          className="btn sm"
          onClick={() => {
            if (pw) navigator.clipboard.writeText(pw.password);
            toast('Senha copiada');
          }}
        >
          <Copy size={14} /> Copiar
        </button>
      </div>
      <div className="gen-opts">
        <label className="field">
          <span className="spread">
            Tamanho <b className="num">{opts.length}</b>
          </span>
          <input type="range" min={8} max={64} value={opts.length} onChange={(e) => set('length', Number(e.target.value))} />
        </label>
        {(
          [
            ['uppercase', 'Maiúsculas (A–Z)'],
            ['lowercase', 'Minúsculas (a–z)'],
            ['digits', 'Números (0–9)'],
            ['symbols', 'Símbolos (!@#…)'],
            ['excludeAmbiguous', 'Evitar parecidos (l, 1, O, 0)'],
          ] as const
        ).map(([k, label]) => (
          <div key={k} className="spread toggle-row">
            <span className="callout">{label}</span>
            <Switch checked={opts[k]} onChange={(v) => set(k, v)} label={label} />
          </div>
        ))}
      </div>
    </aside>
  );
}

// --------------------------------------------------------------------- utilitários

function StrengthMeter({ strength }: { strength: Strength | null }) {
  if (!strength) return null;
  const colors = ['var(--c-red-ring)', 'var(--c-red-ring)', 'var(--c-vault-ring)', 'var(--c-habits-ring)', 'var(--c-habits-ring)'];
  return (
    <div className="strength" aria-live="polite">
      <div className="strength-bar">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={{ background: i <= strength.score ? colors[strength.score] : undefined }} />
        ))}
      </div>
      <span className="caption secondary">
        {strength.label} · {strength.entropyBits} bits
      </span>
    </div>
  );
}

function useStrength(password: string) {
  const [s, setS] = useState<Strength | null>(null);
  useEffect(() => {
    if (!password) return setS(null);
    const t = setTimeout(() => {
      api<Strength>('/vault/strength', { body: { password } }).then(setS, () => undefined);
    }, 250);
    return () => clearTimeout(t);
  }, [password]);
  return s;
}

function useCountdown(target: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, target - now);
}
