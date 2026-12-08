import { useState } from 'react';
import { auth } from '../api/client';
import { Rings } from '../components/Rings';
import { Backdrop } from '../components/Shell';
import { ECOSYSTEM_NOTICE, MESSAGES } from '../services/authService';
import { cadastrarPlanLife, loginPlanLife } from '../services/supabaseClient';

/** Entrada: faz login ou cria conta usando autenticação Supabase. */
export function LoginPage() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ name: '', email: '', password: '', termos: false });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [showEcosystem, setShowEcosystem] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    setShowEcosystem(false);
    try {
      if (mode === 'login') {
        const result = await loginPlanLife(form.email, form.password);
        if (result.ok && result.session) {
          auth.set(result.session.access_token);
        } else {
          setError(result.message);
          if (result.showEcosystemBanner) setShowEcosystem(true);
        }
      } else {
        const result = await cadastrarPlanLife({
          nome: form.name,
          email: form.email,
          password: form.password,
          aceitouTermos: form.termos,
        });
        if (result.ok && result.session) {
          auth.set(result.session.access_token);
        } else if (result.code === 'SIGNUP_PENDING_CONFIRMATION') {
          setInfo(result.message);
        } else {
          setError(result.message);
          if (result.showEcosystemBanner) setShowEcosystem(true);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: k === 'termos' ? (e.target as HTMLInputElement).checked : e.target.value });

  const switchMode = () => {
    setMode(mode === 'login' ? 'register' : 'login');
    setError('');
    setInfo('');
    setShowEcosystem(false);
  };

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
        <p className="secondary">
          {mode === 'register' ? MESSAGES.SIGNUP_OK.replace('Bem-vindo ao PlanLifeDRB!', 'Crie sua conta para começar.') : 'Sua rotina, hábitos, finanças e senhas em um só lugar.'}
        </p>
        {showEcosystem && (
          <p className="form-info" role="note" style={{ fontSize: '0.8rem', opacity: 0.75, marginTop: 8 }}>
            {ECOSYSTEM_NOTICE}
          </p>
        )}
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
          {mode === 'register' && (
            <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input type="checkbox" checked={form.termos} onChange={set('termos')} required />
              <span style={{ fontSize: '0.85rem' }}>Aceito os Termos de Uso do PlanLifeDRB</span>
            </label>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
          {info && <p className="form-info" role="status">{info}</p>}
          <button className="btn primary lg block" disabled={busy}>
            {busy ? <span className="spinner" /> : mode === 'register' ? 'Criar conta' : 'Entrar'}
          </button>
          <button type="button" className="btn plain sm touch" disabled={busy} onClick={switchMode}>
            {mode === 'register' ? 'Já tenho conta' : 'Criar conta'}
          </button>
        </div>
      </form>
    </main>
  );
}
