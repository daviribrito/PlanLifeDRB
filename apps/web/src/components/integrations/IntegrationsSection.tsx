import { Copy, KeyRound, Plug, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../api/client';
import { useAction, useApi } from '../../api/hooks';
import { shortDate } from '../../lib/format';
import { tile } from '../icons';
import { toast } from '../Toast';
import { Notice, Switch } from '../ui';

/** Escopos de uma chave (ADR 0010). `read` vem sempre. */
export type Scope = 'read' | 'write' | 'finance';

export interface ApiKeyItem {
  id: string;
  name: string;
  prefix: string;
  scopes: Scope[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

export interface ConnectedApp {
  clientId: string;
  name: string;
  scopes: Scope[];
  connectedAt: string;
  lastUsedAt: string | null;
}

export const SCOPE_TEXT: Record<Scope, string> = {
  read: 'Ler agenda, planos, hábitos e avisos',
  write: 'Criar, alterar e excluir itens',
  finance: 'Acessar finanças',
};

const scopeSummary = (s: Scope[]) => [s.includes('write') ? 'leitura e escrita' : 'só leitura', s.includes('finance') ? 'finanças' : null].filter(Boolean).join(' · ');

const EXPIRY = [
  { value: '', label: 'Não expira' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
  { value: '365', label: '1 ano' },
];

/**
 * Ajustes → Integrações: chaves de API pessoais e apps conectados por OAuth (ex.: Claude).
 * A chave aparece uma única vez, logo depois de criada. Nenhuma chave abre o Cofre de Senhas.
 */
export function IntegrationsSection() {
  const keys = useApi<ApiKeyItem[]>('/integrations/keys');
  const apps = useApi<ConnectedApp[]>('/integrations/apps');
  const [f, setF] = useState({ name: '', write: false, finance: false, expires: '' });
  const [created, setCreated] = useState<string | null>(null);

  const create = useAction(
    () =>
      api<{ key: string; item: ApiKeyItem }>('/integrations/keys', {
        body: {
          name: f.name.trim(),
          scopes: ['read', ...(f.write ? ['write'] : []), ...(f.finance ? ['finance'] : [])],
          expiresInDays: f.expires ? Number(f.expires) : null,
        },
      }),
    {
      success: 'Chave criada. Copie agora: ela não aparece de novo.',
      onSuccess: (r) => {
        setCreated(r.key);
        setF({ name: '', write: false, finance: false, expires: '' });
      },
    },
  );
  const revoke = useAction((id: string) => api(`/integrations/keys/${id}`, { method: 'DELETE' }), { success: 'Chave revogada' });
  const disconnect = useAction((clientId: string) => api(`/integrations/apps/${encodeURIComponent(clientId)}`, { method: 'DELETE' }), {
    success: 'App desconectado',
  });

  const mcpUrl = `${window.location.origin}/api/mcp`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${what} copiado`);
    } catch {
      toast('Não consegui copiar. Selecione e copie à mão.', 'error');
    }
  };

  return (
    <section className="card settings-card">
      <h2 className="settings-title">
        <span className="icon-tile" style={tile('var(--c-habits)')}>
          <Plug size={16} />
        </span>
        Integrações
      </h2>
      <p className="footnote secondary" style={{ marginBottom: 16 }}>
        Deixe um assistente de IA (como o Claude) ler e organizar sua agenda, planos e hábitos. Ele nunca acessa o cofre de senhas.
      </p>

      <div className="field" style={{ marginBottom: 16 }}>
        <span>Endereço do conector (MCP)</span>
        <div className="hstack">
          <input readOnly value={mcpUrl} onFocus={(e) => e.currentTarget.select()} aria-label="Endereço do conector MCP" />
          <button type="button" className="btn" onClick={() => copy(mcpUrl, 'Endereço')} aria-label="Copiar endereço do conector">
            <Copy size={16} />
          </button>
        </div>
        <span className="hint">No Claude, adicione um conector personalizado com este endereço e entre com sua conta do PlanLife.</span>
      </div>

      <h3 className="settings-subtitle">Apps conectados</h3>
      {apps.data && apps.data.length === 0 && <p className="footnote secondary">Nenhum app conectado ainda.</p>}
      <ul className="list-plain" style={{ marginBottom: 16 }}>
        {(apps.data ?? []).map((a) => (
          <li key={a.clientId} className="spread" style={{ padding: '8px 0' }}>
            <span>
              <strong>{a.name}</strong>
              <span className="footnote secondary" style={{ display: 'block' }}>
                {scopeSummary(a.scopes)} · conectado em {shortDate(a.connectedAt.slice(0, 10))}
                {a.lastUsedAt ? ` · usado em ${shortDate(a.lastUsedAt.slice(0, 10))}` : ''}
              </span>
            </span>
            <button type="button" className="btn destructive" disabled={disconnect.isPending} onClick={() => disconnect.mutate(a.clientId)}>
              Desconectar
            </button>
          </li>
        ))}
      </ul>

      <h3 className="settings-subtitle">Chaves de API</h3>
      <p className="footnote secondary" style={{ marginBottom: 12 }}>
        Para o Claude Code, scripts e outros agentes. Envie no cabeçalho <code>Authorization: Bearer &lt;chave&gt;</code>.
      </p>

      {created && (
        <Notice
          tone="warning"
          icon={<KeyRound size={18} />}
          title="Copie a chave agora"
          action={
            <button type="button" className="btn" onClick={() => copy(created, 'Chave')}>
              <Copy size={16} /> Copiar
            </button>
          }
        >
          <code style={{ wordBreak: 'break-all' }}>{created}</code>
          <span className="footnote" style={{ display: 'block' }}>
            Ela não aparece de novo. Se perder, revogue e crie outra.
          </span>
        </Notice>
      )}

      <ul className="list-plain" style={{ margin: '12px 0' }}>
        {(keys.data ?? []).map((k) => (
          <li key={k.id} className="spread" style={{ padding: '8px 0' }}>
            <span>
              <strong>{k.name}</strong> <code className="secondary">{k.prefix}</code>
              <span className="footnote secondary" style={{ display: 'block' }}>
                {scopeSummary(k.scopes)} · criada em {shortDate(k.createdAt.slice(0, 10))}
                {k.expiresAt ? ` · expira em ${shortDate(k.expiresAt.slice(0, 10))}` : ''}
                {k.lastUsedAt ? ` · usada em ${shortDate(k.lastUsedAt.slice(0, 10))}` : ' · nunca usada'}
              </span>
            </span>
            <button
              type="button"
              className="btn destructive"
              aria-label={`Revogar a chave ${k.name}`}
              disabled={revoke.isPending}
              onClick={() => {
                if (created) setCreated(null);
                revoke.mutate(k.id);
              }}
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>

      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setCreated(null);
          create.mutate(undefined);
        }}
      >
        <div className="form-row">
          <label className="field">
            <span>Nome da chave</span>
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} placeholder="Ex.: Claude Code no notebook" />
          </label>
          <label className="field">
            <span>Validade</span>
            <select value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })}>
              {EXPIRY.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="spread toggle-row">
          <span>{SCOPE_TEXT.read}</span>
          <span className="footnote secondary">sempre</span>
        </div>
        <div className="spread toggle-row">
          <span>{SCOPE_TEXT.write}</span>
          <Switch checked={f.write} onChange={(v) => setF({ ...f, write: v })} label={SCOPE_TEXT.write} />
        </div>
        <div className="spread toggle-row">
          <span>{SCOPE_TEXT.finance}</span>
          <Switch checked={f.finance} onChange={(v) => setF({ ...f, finance: v })} label={SCOPE_TEXT.finance} />
        </div>
        <button className="btn primary" disabled={create.isPending || !f.name.trim()}>
          Gerar chave
        </button>
      </form>
    </section>
  );
}
