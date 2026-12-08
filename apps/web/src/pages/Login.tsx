import { useEffect, useState } from 'react';
import { api, auth, errorMessage } from '../api/client';
import { Rings } from '../components/Rings';
import { Backdrop } from '../components/Shell';
import { type AuthStatus, entryScreen } from '../lib/login-entry';

/** Entrada: faz login; cria a conta no primeiro acesso ou quando o cadastro está aberto. */
export function LoginPage() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [mode, setMode] = useState<'login' | 'register' | null>(null);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<AuthStatus>('/auth/status')
      .then((s) => {
        setStatus(s);
        setMode(entryScreen(s).start);
      })
      .catch(() => setMode('login'));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body =
        mode === 'register'
          ? { ...form, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo' }
          : { email: form.email, password: form.password };
      const res = await api<{ token: string }>(mode === 'register' ? '/auth/register' : '/auth/login', { body });
      auth.set(res.token);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const { canSwitch, text } = entryScreen(status, mode);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <main className="login">
      {/* Mesmo fundo vivo do shell (manchas que derivam; paradas com movimento reduzido). */}
      <Backdrop />
      <div className="login-art" aria-hidden>
        <Rings
          size={220}
          stroke={22}
          gap={5}
          rings={[
            { value: 78, color: 'var(--tint)', label: 'Semana' },
            { value: 62, color: 'var(--c-habits-ring)', label: 'Hábitos' },
            { value: 90, color: 'var(--c-recurring-ring)', label: 'Agenda' },
          ]}
        />
      </div>
      <form className="login-card card" onSubmit={submit}>
        {/* Monograma tipográfico provisório, igual ao da barra superior (o produto ainda não tem logo). */}
        <h1 className="login-brand">
          <span className="login-monogram" aria-hidden>
            P
          </span>
          <span>
            PlanLife<strong>DRB</strong>
          </span>
        </h1>
        <p className="secondary">{text}</p>
        <div className="form" style={{ marginTop: 24 }}>
          {mode === 'register' && (
            <label className="field">
              <span>Nome</span>
              <input value={form.name} onChange={set('name')} autoComplete="name" required />
            </label>
          )}
          <label className="field">
            <span>E-mail</span>
            <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
          </label>
          <label className="field">
            <span>Senha</span>
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              minLength={mode === 'register' ? 8 : undefined}
              required
            />
            {mode === 'register' && <span className="hint">Mínimo de 8 caracteres.</span>}
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn primary lg block" disabled={busy || !mode}>
            {busy ? <span className="spinner" /> : mode === 'register' ? 'Criar conta' : 'Entrar'}
          </button>
          {canSwitch && (
            <button type="button" className="btn plain sm touch" disabled={busy} onClick={() => (setMode(mode === 'register' ? 'login' : 'register'), setError(''))}>
              {mode === 'register' ? 'Já tenho conta' : 'Criar conta'}
            </button>
          )}
        </div>
      </form>
    </main>
  );
}
