import type { ReactNode } from 'react';

/**
 * Título de página com as palavras subindo de uma máscara (uma a uma). O texto inteiro fica num
 * span só para leitor de tela; as palavras animadas são decorativas.
 */
export function RiseTitle({ text, className = 'large-title' }: { text: string; className?: string }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <h1 className={`${className} rise-title`}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.map((w, i) => (
          <span key={i} className="rise-w">
            <span style={{ animationDelay: `${80 + i * 70}ms` }}>{w}</span>
          </span>
        ))}
      </span>
    </h1>
  );
}

/** Pílula de "status ao vivo": ponto (pulsante quando `live`) + texto curto. */
export function LivePill({ live, children }: { live?: boolean; children: ReactNode }) {
  return (
    <p className={`live-pill${live ? ' is-live' : ''}`}>
      <i className="live-dot" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function PageHeader({ title, sub, status, actions }: { title: string; sub?: ReactNode; status?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head page-head-v2">
      <div className="ph-text">
        <RiseTitle text={title} />
        {sub && <p className="sub">{sub}</p>}
      </div>
      {(status || actions) && (
        <div className="actions">
          {status}
          {actions}
        </div>
      )}
    </header>
  );
}
