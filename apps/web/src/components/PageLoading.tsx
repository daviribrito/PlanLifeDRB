import { Component, type ReactNode } from 'react';
import { Skeleton } from './ui';

/**
 * Esqueleto das páginas de documentação (/version e /guide) enquanto o chunk e o conteúdo carregam.
 * Usa só classes globais: o CSS próprio dessas páginas (produto.css) vem junto com o chunk lazy.
 */
export function DocsPageLoading({ title }: { title: string }) {
  return (
    <main className="page" aria-busy="true">
      <header className="page-head">
        <div>
          <h1 className="large-title">{title}</h1>
          <p className="sub">
            <span className="sr-only" role="status">
              Carregando…
            </span>
          </p>
        </div>
      </header>
      <section className="card" aria-hidden="true" style={{ display: 'grid', gap: 12, padding: 20 }}>
        <Skeleton h={20} w="40%" />
        <Skeleton h={14} />
        <Skeleton h={14} w="92%" />
        <Skeleton h={14} w="75%" />
      </section>
      <section className="card" aria-hidden="true" style={{ display: 'grid', gap: 12, padding: 20, marginTop: 16 }}>
        <Skeleton h={20} w="30%" />
        <Skeleton h={14} />
        <Skeleton h={14} w="85%" />
      </section>
    </main>
  );
}

/**
 * Se o chunk lazy não carregar (rede caiu, ou deploy novo trocou o nome do arquivo), mostra um aviso
 * com "Recarregar" em vez de deixar a tela em branco.
 */
export class LazyBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="page">
        <section className="card" role="alert" style={{ display: 'grid', gap: 12, padding: 20 }}>
          <strong>Não foi possível carregar esta página.</strong>
          <p className="secondary">Confira sua conexão. Se o PlanLifeDRB acabou de ser atualizado, recarregar resolve.</p>
          <div>
            <button type="button" className="btn primary sm" onClick={() => window.location.reload()}>
              Recarregar
            </button>
          </div>
        </section>
      </main>
    );
  }
}
