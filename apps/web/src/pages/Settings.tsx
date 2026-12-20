import { LockKeyhole, LogOut, Palette, ShieldCheck, Sparkles, User as UserIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, auth, errorMessage, vault } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { AiProvider, AiSettings, User, VaultStatus } from '../api/types';
import { tile } from '../components/icons';
import { PageHeader } from '../components/PageHeader';
import { toast } from '../components/Toast';
import { IntegrationsSection } from '../components/integrations/IntegrationsSection';
import { Segmented } from '../components/ui';
import { RegenerateCodesSheet } from '../components/vault/RegenerateCodesSheet';
import { ResetVaultSheet } from '../components/vault/ResetVaultSheet';
import type { VaultNavState } from '../components/vault/vault-state';
import { canViewCodeDocs } from '../lib/docs-access';
import { PALETTES, usePalette, useTheme } from '../lib/theme';
import { FRONT_INFO, useFlag } from '../lib/useAppInfo';
import { RECOVERY_CODE_COUNT } from '../lib/vault-recovery';

const TIMEZONES = ['America/Sao_Paulo', 'America/Manaus', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Cuiaba', 'America/Rio_Branco', 'America/Noronha', 'Europe/Lisbon', 'UTC'];

export function SettingsPage() {
  // Interruptor assistente_ia: a seção só monta com a flag confirmada ligada (=== true). Enquanto as flags
  // carregam (undefined) ela fica de fora, para não piscar nem buscar /ai/* à toa (BUG-QA-D1).
  // Desligada, as configurações salvas ficam intactas.
  const aiOff = useFlag('assistente_ia') !== true;
  const me = useApi<User>('/auth/me');
  return (
    <main className="page settings">
      <PageHeader title="Ajustes" sub={aiOff ? 'Perfil, aparência, segurança e integrações' : 'Perfil, aparência, assistente de IA, segurança e integrações'} />
      <div className="settings-grid">
        <div className="stack">
          <ProfileSection />
          <AppearanceSection />
          <AccountSection />
        </div>
        <div className="stack">
          {!aiOff && <AiSection />}
          <VaultSection />
          <IntegrationsSection />
        </div>
      </div>
      <p className="footnote secondary" style={{ marginTop: 'var(--s-6)', textAlign: 'center' }}>
        <Link to="/guide">Guia de uso</Link> · <Link to="/version">Versão <span className="num">{FRONT_INFO.version}</span></Link>
        {canViewCodeDocs(me.data) && (
          <>
            {' · '}
            <Link to="/docfilescode">Código por tela</Link>
          </>
        )}
      </p>
    </main>
  );
}

function Section({ icon, title, color, children }: { icon: React.ReactNode; title: string; color: string; children: React.ReactNode }) {
  return (
    <section className="card settings-card">
      <h2 className="settings-title">
        <span className="icon-tile" style={tile(color)}>
          {icon}
        </span>
        {title}
      </h2>
      <div className="settings-body">{children}</div>
    </section>
  );
}

function ProfileSection() {
  const me = useApi<User>('/auth/me');
  const [f, setF] = useState({ name: '', timezone: 'America/Sao_Paulo' });
  useEffect(() => {
    if (me.data) setF({ name: me.data.name, timezone: me.data.timezone });
  }, [me.data]);
  const save = useAction(() => api('/auth/me', { method: 'PATCH', body: f }), { success: 'Perfil salvo' });
  return (
    <Section icon={<UserIcon size={16} />} title="Perfil" color="var(--c-routine)">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <label className="field">
          <span>Nome</span>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="field">
          <span>E-mail</span>
          <input value={me.data?.email ?? ''} disabled />
        </label>
        <label className="field">
          <span>Fuso horário</span>
          <select value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
            {[...new Set([f.timezone, ...TIMEZONES])].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <span className="hint">Define o que é “hoje” na agenda e quando chegam os avisos.</span>
        </label>
        <button className="btn primary" style={{ justifySelf: 'start' }} disabled={save.isPending}>
          Salvar
        </button>
      </form>
    </Section>
  );
}

function AppearanceSection() {
  const { theme, set, setSystem, isSystem } = useTheme();
  const [palette, setPalette] = usePalette();
  // O tema também muda pelo botão do dock: o modo exibido acompanha (exceto "Sistema", escolha explícita).
  const [system, setSystemMode] = useState(isSystem());
  const mode: 'system' | 'light' | 'dark' = system && isSystem() ? 'system' : theme;
  return (
    <Section icon={<Palette size={16} />} title="Aparência" color="var(--c-pink)">
      <div className="settings-row spread">
        <span>Tema</span>
        <Segmented
          label="Tema"
          value={mode}
          onChange={(v) => {
            setSystemMode(v === 'system');
            if (v === 'system') setSystem();
            else set(v);
          }}
          options={[
            { value: 'system', label: 'Sistema' },
            { value: 'light', label: 'Claro' },
            { value: 'dark', label: 'Escuro' },
          ]}
        />
      </div>
      <fieldset className="settings-row palette-picker">
        <legend>Paleta</legend>
        <div className="palette-options">
          {PALETTES.map((p) => (
            <label key={p.value} className="palette-option" data-swatch={p.value}>
              <input type="radio" name="palette" value={p.value} checked={palette === p.value} onChange={() => setPalette(p.value)} />
              <span className="palette-swatch" aria-hidden>
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="palette-name">{p.label}</span>
              <span className="palette-hint">{p.hint}</span>
            </label>
          ))}
        </div>
        <p className="hint">Fica salva neste aparelho. Cores de alerta e de cada módulo (como o laranja do Cofre) não mudam.</p>
      </fieldset>
    </Section>
  );
}

function AccountSection() {
  const [f, setF] = useState({ currentPassword: '', newPassword: '' });
  const change = useAction(() => api('/auth/password', { body: f }), {
    success: 'Senha alterada. Outras sessões foram encerradas.',
    onSuccess: () => setF({ currentPassword: '', newPassword: '' }),
  });
  return (
    <Section icon={<ShieldCheck size={16} />} title="Conta" color="var(--label-2)">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          change.mutate(undefined);
        }}
      >
        <div className="form-row">
          <label className="field">
            <span>Senha atual</span>
            <input type="password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} autoComplete="current-password" />
          </label>
          <label className="field">
            <span>Nova senha</span>
            <input type="password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} minLength={8} autoComplete="new-password" />
          </label>
        </div>
        <div className="spread">
          <button className="btn" disabled={change.isPending || !f.currentPassword || f.newPassword.length < 8}>
            Trocar senha
          </button>
          <button
            type="button"
            className="btn destructive"
            onClick={async () => {
              await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
              auth.set(null);
            }}
          >
            <LogOut size={16} /> Sair
          </button>
        </div>
      </form>
    </Section>
  );
}

function AiSection() {
  const providers = useApi<AiProvider[]>('/ai/providers');
  const settings = useApi<AiSettings>('/ai/settings');
  const [f, setF] = useState({ provider: 'gemini' as 'gemini' | 'openai', model: '', apiKey: '', baseUrl: '', temperature: 0.4 });
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    const s = settings.data;
    if (s?.provider) setF({ provider: s.provider, model: s.model ?? '', apiKey: '', baseUrl: s.baseUrl ?? '', temperature: s.temperature });
  }, [settings.data]);
  const meta = providers.data?.find((p) => p.id === f.provider);
  const save = useAction(
    () =>
      api('/ai/settings', {
        method: 'PUT',
        body: {
          provider: f.provider,
          ...(f.model ? { model: f.model } : {}),
          ...(f.apiKey ? { apiKey: f.apiKey } : {}),
          baseUrl: f.provider === 'openai' && f.baseUrl ? f.baseUrl : null,
          temperature: f.temperature,
        },
      }),
    { success: 'Configuração da IA salva', onSuccess: () => setF((x) => ({ ...x, apiKey: '' })) },
  );
  async function test() {
    setTesting(true);
    try {
      const r = await api<{ reply: string; latencyMs: number }>('/ai/settings/test', { method: 'POST' });
      toast(`Conectado (${r.latencyMs} ms): “${r.reply}”`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setTesting(false);
    }
  }
  const s = settings.data;
  return (
    <Section icon={<Sparkles size={16} />} title="Assistente de IA" color="var(--c-routine)">
      <p className="footnote secondary" style={{ marginBottom: 16 }}>
        O assistente cria rotinas, planos de estudo, hábitos e lançamentos pelo chat. Ele não tem acesso ao cofre de senhas.
      </p>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <label className="field">
          <span>Provedor</span>
          <select value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value as typeof f.provider, model: '', apiKey: '' })}>
            {(providers.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Modelo</span>
          <input list="ai-models" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder={meta?.defaultModel} />
          <datalist id="ai-models">
            {meta?.suggestedModels.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Chave de API {s?.hasApiKey && s.provider === f.provider && <span className="pill green">salva {s.apiKeyPreview}</span>}</span>
          <input type="password" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} placeholder={s?.hasApiKey && s.provider === f.provider ? 'Deixe vazio para manter a atual' : 'Cole aqui o token'} autoComplete="off" />
          {meta && (
            <span className="hint">
              Obtenha em{' '}
              <a href={meta.keyUrl} target="_blank" rel="noreferrer">
                {new URL(meta.keyUrl).host}
              </a>
              . Fica cifrada no servidor.
            </span>
          )}
        </label>
        {f.provider === 'openai' && (
          <label className="field">
            <span>URL base (opcional)</span>
            <input value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1 · http://localhost:11434/v1 (Ollama)" />
          </label>
        )}
        <label className="field">
          <span className="spread">
            Criatividade <b className="num">{f.temperature.toFixed(1)}</b>
          </span>
          <input type="range" min={0} max={1.2} step={0.1} value={f.temperature} onChange={(e) => setF({ ...f, temperature: Number(e.target.value) })} />
        </label>
        <div className="hstack">
          <button className="btn primary" disabled={save.isPending}>
            Salvar
          </button>
          <button type="button" className="btn" onClick={test} disabled={testing || !s?.configured}>
            {testing ? <span className="spinner" /> : 'Testar conexão'}
          </button>
        </div>
      </form>
    </Section>
  );
}

function VaultSection() {
  // Com o token do Cofre: só assim o status diz se ele está aberto.
  const status = useApi<VaultStatus>('/vault/status', { vault: true });
  const nav = useNavigate();
  const [days, setDays] = useState(90);
  const [sheet, setSheet] = useState<'reset' | 'codes' | null>(null);
  const savedDays = status.data?.rotationDays;
  useEffect(() => {
    if (savedDays !== undefined) setDays(savedDays);
  }, [savedDays]);
  const save = useAction(() => api('/vault/settings', { method: 'PATCH', body: { rotationDays: days } }), { success: 'Prazo de troca atualizado' });
  const open = !!vault.token && !!status.data?.unlocked;
  const codesLeft = status.data?.recoveryCodesLeft ?? 0;
  // Nada na URL: o que fazer em seguida vai no estado da navegação.
  const toVault = (state: VaultNavState) => nav('/cofre', { state });
  return (
    <Section icon={<LockKeyhole size={16} />} title="Cofre de senhas" color="var(--c-vault-ring)">
      {sheet === 'reset' && status.data && (
        <ResetVaultSheet origin="settings" status={status.data} onClose={() => setSheet(null)} onReset={() => (setSheet(null), toVault({ justReset: true }))} />
      )}
      {sheet === 'codes' && (
        <RegenerateCodesSheet
          codesLeft={codesLeft}
          onClose={() => setSheet(null)}
          onInterrupted={(why) => {
            setSheet(null);
            toVault(why === 'deleted' ? { justReset: true } : why === 'session' ? { next: 'recovery-codes' } : {});
          }}
        />
      )}
      {!status.data?.configured ? (
        <p className="secondary callout">Configure o cofre na aba Cofre para ajustar o prazo de troca de senhas.</p>
      ) : (
        <div>
          <div className="settings-row form">
            <label className="field">
              <span className="spread">
                Avisar para trocar senhas com mais de <b className="num">{days} dias</b>
              </span>
              <input type="range" min={30} max={365} step={15} value={days} onChange={(e) => setDays(Number(e.target.value))} />
            </label>
            <button className="btn" style={{ justifySelf: 'start' }} onClick={() => save.mutate(undefined)} disabled={days === status.data.rotationDays}>
              Salvar prazo
            </button>
          </div>
          <div className="settings-row field">
            <div className="spread" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="callout">
                  Códigos de recuperação {codesLeft === 0 ? <span className="pill red">Nenhum</span> : codesLeft <= 2 && <span className="pill amber">Acabando</span>}
                </div>
                <span className="footnote secondary num">
                  {codesLeft} de {RECOVERY_CODE_COUNT} disponíveis
                </span>
              </div>
              <button type="button" className="btn tinted sm touch" onClick={() => (open ? setSheet('codes') : toVault({ next: 'recovery-codes' }))} aria-describedby={open ? undefined : 'codes-locked-hint'}>
                Gerar novos códigos
              </button>
            </div>
            {!open && (
              <span className="hint" id="codes-locked-hint">
                Você vai destrancar o Cofre primeiro.
              </span>
            )}
          </div>
          <p className="settings-row footnote secondary">O cofre tranca sozinho após 10 minutos sem uso.</p>
          <div className="settings-row danger-zone vault-danger">
            <p className="footnote secondary">Apaga todas as senhas guardadas, a palavra mestre e os códigos de recuperação. Não dá para desfazer.</p>
            <button type="button" className="btn destructive" onClick={() => setSheet('reset')}>
              Apagar Cofre e começar de novo
            </button>
          </div>
        </div>
      )}
    </Section>
  );
}
