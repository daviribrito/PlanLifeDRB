import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

const prefersReduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function scrollToId(id: string, instant = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: instant || prefersReduced() ? 'auto' : 'smooth', block: 'start' });
  el.focus({ preventScroll: true });
}

/**
 * Navegação por âncora nas páginas de conteúdo: o hash fica na URL (link compartilhável, "voltar"
 * funciona), a rolagem é suave (ou instantânea com movimento reduzido) e o alvo recebe foco.
 * `onTarget` roda antes da rolagem (ex.: expandir o item do FAQ).
 */
export function useAnchorNav(onTarget?: (id: string) => void) {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const targetRef = useRef(onTarget);
  targetRef.current = onTarget;

  useEffect(() => {
    if (!hash) return;
    const id = decodeURIComponent(hash.slice(1));
    targetRef.current?.(id);
    // espera o React aplicar a expansão/filtro antes de medir a posição; ao chegar de outra tela
    // (ex.: link do assistente) a página ainda está montando, então confere de novo e corrige sem animação.
    const t1 = window.setTimeout(() => scrollToId(id), 60);
    const t2 = window.setTimeout(() => {
      const top = document.getElementById(id)?.getBoundingClientRect().top;
      if (top !== undefined && Math.abs(top) > 80) scrollToId(id, true);
    }, 700);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [hash]);

  return useCallback(
    (id: string) => {
      if (window.location.hash === `#${id}`) {
        targetRef.current?.(id);
        window.setTimeout(() => scrollToId(id), 60);
      } else navigate({ hash: id });
    },
    [navigate],
  );
}

export interface TocEntry {
  id: string;
  title: string;
}

const WIDE = '(min-width: 1024px)';
function useWide() {
  const [wide, setWide] = useState(() => typeof window === 'undefined' || !window.matchMedia || window.matchMedia(WIDE).matches);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(WIDE);
    const fn = () => setWide(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return wide;
}

/**
 * Índice gerado dos `##`, em vidro. ≥ 1024px: à direita do conteúdo, fixo ao rolar (sticky).
 * Abaixo disso: recolhido num `<details>` "Nesta página" antes do conteúdo; escolher uma seção fecha.
 * Destaca a seção visível.
 */
export function Toc({ entries, onGo }: { entries: TocEntry[]; onGo: (id: string) => void }) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(entries[0]?.id ?? null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const els = entries.map((e) => document.getElementById(e.id)).filter((x): x is HTMLElement => !!x);
    const io = new IntersectionObserver(
      (obs) => {
        const vis = obs.filter((o) => o.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: '-15% 0px -70% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [entries]);
  const list = (
    <ul>
      {entries.map((e) => (
        <li key={e.id}>
          <a
            href={`#${e.id}`}
            aria-current={active === e.id ? 'location' : undefined}
            onClick={(ev) => {
              ev.preventDefault();
              setActive(e.id);
              setOpen(false);
              onGo(e.id);
            }}
          >
            {e.title}
          </a>
        </li>
      ))}
    </ul>
  );
  const current = entries.find((e) => e.id === active)?.title;
  return (
    <nav className="pd-toc" aria-label="Nesta página">
      {wide ? (
        <>
          <p className="pd-toc-label">Nesta página</p>
          {list}
        </>
      ) : (
        <details className="pd-toc-details" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>
            <span className="pd-toc-label">Nesta página</span>
            {current && <span className="pd-toc-current">{current}</span>}
            <ChevronDown size={16} aria-hidden className="pd-toc-chev" />
          </summary>
          {list}
        </details>
      )}
    </nav>
  );
}

export function PdSection({ id, title, icon, children, className = '' }: { id: string; title: string; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`card pd-section ${className}`} aria-labelledby={`${id}-titulo`} tabIndex={-1}>
      <h2 id={`${id}-titulo`} className="pd-h2">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}
