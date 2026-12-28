import { AlertTriangle, Plug, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, errorMessage } from '../api/client';
import { SCOPE_TEXT, type Scope } from '../components/integrations/IntegrationsSection';
import { PageHeader } from '../components/PageHeader';
import { Notice, Switch } from '../components/ui';

interface AuthorizeInfo {
  client: { id: string; name: string };
  redirectHost: string;
  scopes: { id: Scope; label: string }[];
}

/** Parâmetros do OAuth que a tela repassa para a API, exatamente como vieram na URL. */
const PARAMS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'scope', 'state', 'resource'] as const;

/**
 * Tela de autorização do conector (ADR 0010). Um app (ex.: Claude) manda o usuário para cá; logado no PlanLife,
 * ele vê quem pede acesso, para onde volta e o que poderá fazer, e aprova ou recusa. Só depois do clique o
 * navegador volta para o app. Erro no pedido (app ou retorno não registrados) fica aqui, sem redirecionar.
 */
export function OAuthAuthorizePage() {
  const { search } = useLocation();
  const params = useMemo(() => {
    const q = new URLSearchParams(search);
    const out: Record<string, string> = {};
    for (const k of PARAMS) {
      const v = q.get(k);
      if (v !== null) out[k] = v;
    }
    return out;
  }, [search]);

  const [info, setInfo] = useState<AuthorizeInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Scope[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<AuthorizeInfo>(`/integrations/oauth/authorize?${new URLSearchParams(params).toString()}`)
      .then((r) => {
        if (!alive) return;
        setInfo(r);
        setChosen(r.scopes.map((s) => s.id));
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [params]);

  async function decide(decision: 'approve' | 'deny') {
    setBusy(true);
    try {
      const r = await api<{ redirectTo: string }>('/integrations/oauth/authorize', { body: { ...params, decision, scopes: chosen } });
      window.location.assign(r.redirectTo);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  const toggle = (s: Scope, on: boolean) => setChosen((c) => (on ? [...new Set([...c, s])] : c.filter((x) => x !== s)));

  return (
    <main className="page oauth-page">
      <PageHeader title="Conectar app" sub="Autorizar acesso ao seu PlanLife" />
      {error && (
        <Notice tone="danger" icon={<AlertTriangle size={18} />} title="Não foi possível autorizar" role="alert">
          {error}
        </Notice>
      )}
      {!error && !info && <p className="footnote secondary">Conferindo o pedido…</p>}
      {info && !error && (
        <section className="card settings-card">
          <h2 className="settings-title">
            <Plug size={18} aria-hidden /> {info.client.name} quer acessar seu PlanLife
          </h2>
          <p className="footnote secondary" style={{ marginBottom: 12 }}>
            Depois de aprovar, você volta para <strong>{info.redirectHost}</strong>. Só aprove se foi você quem pediu essa conexão agora.
          </p>
          <h3 className="settings-subtitle">O que o app poderá fazer</h3>
          {info.scopes.map((s) => (
            <div key={s.id} className="spread toggle-row">
              <span>{SCOPE_TEXT[s.id]}</span>
              {s.id === 'read' ? (
                <span className="footnote secondary">sempre</span>
              ) : (
                <Switch checked={chosen.includes(s.id)} onChange={(v) => toggle(s.id, v)} label={SCOPE_TEXT[s.id]} />
              )}
            </div>
          ))}
          <p className="footnote secondary" style={{ margin: '12px 0' }}>
            <ShieldCheck size={14} aria-hidden /> O cofre de senhas nunca é acessível. Você pode desconectar quando quiser em Ajustes → Integrações.
          </p>
          <div className="hstack">
            <button type="button" className="btn primary" disabled={busy} onClick={() => decide('approve')}>
              Aprovar
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => decide('deny')}>
              Recusar
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
