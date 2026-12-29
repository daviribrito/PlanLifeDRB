import { LockKeyhole, LogOut, Palette, ShieldCheck, Sparkles, User as UserIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api, auth, errorMessage, vault } from '../api/client';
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
import { NAV_LAYOUTS, useNavLayout } from '../lib/nav-layout';
import { PALETTES, usePalette, useTheme } from '../lib/theme';
import { FRONT_INFO, useFlag } from '../lib/useAppInfo';
import { RECOVERY_CODE_COUNT } from '../lib/vault-recovery';
import { trocarSenhaPlanLife } from '../services/supabaseClient';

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
  const [nav, setNav] = useNavLayout();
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
      <div className="settings-row nav-picker">
        <div className="spread">
          <span>Menu</span>
          <Segmented label="Menu" value={nav} onChange={setNav} options={NAV_LAYOUTS} />
        </div>
        <p className="hint">
          No computador aparece só o menu escolhido: lateral (à esquerda) ou superior (abas no topo). No celular a barra do rodapé
          continua igual. Fica salvo neste aparelho.
        </p>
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
  // A senha de login é do Supabase Auth (BUG-001): confere a atual, grava a nova e desconecta os outros aparelhos.
  const change = useAction(
    async () => {
      const r = await trocarSenhaPlanLife(f.currentPassword, f.newPassword);
      if (!r.ok) throw new ApiError(400, r.code, r.message);
      return r;
    },
    { success: (r) => r.message, onSuccess: () => setF({ currentPassword: '', newPassword: '' }) },
  );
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

const ROUTING_LABEL: Record<string, string> = { auto: 'Automático', gemini: 'Sempre o Gemini', anthropic: 'Sempre o Claude', openai: 'Sempre a OpenAI' };

/**
 * Assistente de IA (ADR 0011): uma conexão por IA (Gemini, Claude, OpenAI) e a regra de escolha.
 * No automático, pedidos simples vão a uma IA (padrão: Gemini gratuito) e os complexos a outra (padrão: Claude).
 */
function AiSection() {
  const providers = useApi<AiProvider[]>('/ai/providers');
  const settings = useApi<AiSettings>('/ai/settings');
  const s = settings.data;
  const [temperature, setTemperature] = useState(0.4);
  useEffect(() => {
    if (s) setTemperature(s.temperature);
  }, [s]);
  const prefs = useAction((body: Record<string, unknown>) => api('/ai/settings', { method: 'PUT', body }), { success: 'Preferências da IA salvas' });
  const connected = (s?.connections ?? []).filter((c) => c.configured);
  const nameOf = (id: string) => providers.data?.find((p) => p.id === id)?.label ?? id;
  return (
    <Section icon={<Sparkles size={16} />} title="Assistente de IA" color="var(--c-routine)">
      <p className="footnote secondary" style={{ marginBottom: 16 }}>
        O assistente cria rotinas, planos de estudo, hábitos e lançamentos pelo chat e por voz. Ele não tem acesso ao cofre de senhas.
      </p>

      <h3 className="ai-sub">IAs conectadas</h3>
      <ul className="ai-conns">
        {(providers.data ?? []).map((p) => (
          <AiConnectionRow key={p.id} meta={p} conn={s?.connections.find((c) => c.provider === p.id)} />
        ))}
      </ul>

      <h3 className="ai-sub">Qual IA responde</h3>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          prefs.mutate({ temperature });
        }}
      >
        <label className="field">
          <span>Escolha</span>
          <select value={s?.routing ?? 'auto'} onChange={(e) => prefs.mutate({ routing: e.target.value })} disabled={!s}>
            {['auto', ...(providers.data ?? []).map((p) => p.id)].map((id) => (
              <option key={id} value={id}>
                {ROUTING_LABEL[id]}
              </option>
            ))}
          </select>
          <span className="hint">
            {s?.routing === 'auto' || !s
              ? 'No automático, o assistente avisa na conversa qual IA usou e por quê. Para trocar na hora, diga “usa o Claude” ou “volta pro Gemini”.'
              : `Todas as mensagens vão para ${nameOf(s.routing)}, a não ser que você escolha outra IA no painel da conversa.`}
          </span>
        </label>
        {(s?.routing ?? 'auto') === 'auto' && (
          <div className="ai-pair">
            <label className="field">
              <span>Pedidos simples</span>
              <select value={s?.simpleProvider ?? 'gemini'} onChange={(e) => prefs.mutate({ simpleProvider: e.target.value })} disabled={!s}>
                {(providers.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                    {p.free ? ' (gratuito)' : ''}
                  </option>
                ))}
              </select>
              <span className="hint">Criar ou mover um evento, marcar hábito, lançar gasto.</span>
            </label>
            <label className="field">
              <span>Pedidos complexos</span>
              <select value={s?.complexProvider ?? 'anthropic'} onChange={(e) => prefs.mutate({ complexProvider: e.target.value })} disabled={!s}>
                {(providers.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <span className="hint">Planos de estudo, organizar a semana, análises.</span>
            </label>
          </div>
        )}
        {connected.length > 0 && s && !connected.some((c) => c.provider === s.complexProvider) && s.routing === 'auto' && (
          <p className="footnote secondary">
            {nameOf(s.complexProvider)} ainda não está conectado: os pedidos complexos vão para {connected.map((c) => c.name).join(' ou ')} até você conectar.
          </p>
        )}
        <label className="field">
          <span className="spread">
            Criatividade <b className="num">{temperature.toFixed(1)}</b>
          </span>
          <input type="range" min={0} max={1.2} step={0.1} value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} />
          <span className="hint">Vale para o Gemini e a OpenAI. O Claude ajusta sozinho.</span>
        </label>
        <div className="hstack">
          <button className="btn primary" disabled={prefs.isPending || !s}>
            Salvar
          </button>
        </div>
      </form>
    </Section>
  );
}

/** Uma IA: modelo, chave (cifrada no servidor), testar e desconectar. */
function AiConnectionRow({ meta, conn }: { meta: AiProvider; conn?: AiSettings['connections'][number] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ model: '', apiKey: '', baseUrl: '' });
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    setF({ model: conn?.model ?? '', apiKey: '', baseUrl: conn?.baseUrl ?? '' });
  }, [conn?.model, conn?.baseUrl]);
  const save = useAction(
    () =>
      api('/ai/settings', {
        method: 'PUT',
        body: {
          provider: meta.id,
          ...(f.model ? { model: f.model } : {}),
          ...(f.apiKey ? { apiKey: f.apiKey } : {}),
          baseUrl: meta.id === 'openai' && f.baseUrl ? f.baseUrl : null,
        },
      }),
    {
      success: `${meta.label} salvo`,
      onSuccess: () => {
        setF((x) => ({ ...x, apiKey: '' }));
        setOpen(false);
      },
    },
  );
  const remove = useAction(() => api(`/ai/connections/${meta.id}`, { method: 'DELETE' }), { success: `${meta.label} desconectado` });
  async function test() {
    setTesting(true);
    try {
      const r = await api<{ reply: string; latencyMs: number }>('/ai/settings/test', { method: 'POST', body: { provider: meta.id } });
      toast(`${meta.label} conectado (${r.latencyMs} ms): “${r.reply}”`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setTesting(false);
    }
  }
  return (
    <li className="ai-conn">
      <div className="spread">
        <div>
          <strong>{meta.label}</strong>
          {meta.free && <span className="pill green">gratuito</span>}
          <div className="caption secondary">
            {conn?.configured ? `${conn.model}${conn.apiKeyPreview ? ` · chave ${conn.apiKeyPreview}` : ''}` : 'Não conectado'}
          </div>
        </div>
        <div className="hstack">
          {conn?.configured && (
            <button type="button" className="btn sm" onClick={test} disabled={testing}>
              {testing ? <span className="spinner" /> : 'Testar'}
            </button>
          )}
          <button type="button" className="btn sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {conn ? 'Editar' : 'Conectar'}
          </button>
        </div>
      </div>
      {open && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(undefined);
          }}
        >
          <label className="field">
            <span>Modelo</span>
            <input list={`ai-models-${meta.id}`} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder={meta.defaultModel} />
            <datalist id={`ai-models-${meta.id}`}>
              {meta.suggestedModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Chave de API {conn?.hasApiKey && <span className="pill green">salva {conn.apiKeyPreview}</span>}</span>
            <input type="password" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} placeholder={conn?.hasApiKey ? 'Deixe vazio para manter a atual' : 'Cole aqui o token'} autoComplete="off" />
            <span className="hint">
              Obtenha em{' '}
              <a href={meta.keyUrl} target="_blank" rel="noreferrer">
                {new URL(meta.keyUrl).host}
              </a>
              . Fica cifrada no servidor.
            </span>
          </label>
          {meta.id === 'openai' && (
            <label className="field">
              <span>URL base (opcional)</span>
              <input value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1 · http://localhost:11434/v1 (Ollama)" />
            </label>
          )}
          <div className="hstack">
            <button className="btn primary sm" disabled={save.isPending}>
              Salvar
            </button>
            {conn && (
              <button type="button" className="btn sm danger-text" onClick={() => remove.mutate(undefined)} disabled={remove.isPending}>
                Desconectar
              </button>
            )}
          </div>
        </form>
      )}
    </li>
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
