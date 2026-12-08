import {
  Bell,
  CalendarDays,
  Cloud,
  Database,
  House,
  LockKeyhole,
  LockKeyholeOpen,
  Monitor,
  Settings,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { animKind, type AnimKind } from '../lib/produto-anim';
import { HabitsIcon, tile } from './icons';

/**
 * Ilustrações animadas dos marcadores `<!-- anim: … -->` (docs/produto). Decorativas (aria-hidden).
 * Tocam uma vez quando entram na tela; com prefers-reduced-motion as animações colapsam para 1 ms
 * (regra global do app.css + reforço no produto.css) e o estado final aparece direto.
 * Tokens de motion do DESIGN.md: ease-out exponencial nas entradas, spring só em anéis/press/badge.
 */

const v = (n: number) => ({ ['--i' as string]: n }) as CSSProperties;

/** Liga a classe `.in` quando o elemento entra na viewport (uma vez). */
function Reveal({ kind, children, className = '' }: { kind: AnimKind; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setOn(true);
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`pd-anim pd-anim-${kind}${on ? ' in' : ''} ${className}`} aria-hidden="true">
      {children}
    </div>
  );
}

const DOCK = [
  { icon: House, label: 'Início', c: 'var(--tint)' },
  { icon: CalendarDays, label: 'Rotina', c: 'var(--c-routine)' },
  { icon: HabitsIcon, label: 'Hábitos', c: 'var(--c-habits-ring)' },
  { icon: Wallet, label: 'Finanças', c: 'var(--c-finance-ring)' },
  { icon: LockKeyhole, label: 'Cofre', c: 'var(--c-vault-ring)' },
];

function Rings({ values }: { values: { c: string; v: number }[] }) {
  return (
    <svg viewBox="0 0 120 120" className="pd-rings">
      {values.map((r, i) => {
        const radius = 50 - i * 14;
        const circ = 2 * Math.PI * radius;
        return (
          <g key={i} style={{ color: r.c, ...v(i) }}>
            <circle cx="60" cy="60" r={radius} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth="10" />
            <circle
              className="pd-ring-arc"
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circ}
              style={{ ['--circ' as string]: circ, ['--off' as string]: circ * (1 - r.v) } as CSSProperties}
              transform="rotate(-90 60 60)"
            />
          </g>
        );
      })}
    </svg>
  );
}

function Illustration({ kind }: { kind: AnimKind }) {
  switch (kind) {
    case 'abertura':
      return (
        <div className="pd-row">
          {DOCK.map(({ icon: Icon, c }, i) => (
            <span key={i} className="icon-tile lg pd-pop" style={{ ...tile(c), ...v(i) }}>
              <Icon size={20} />
            </span>
          ))}
        </div>
      );
    case 'dock':
      return (
        <div className="pd-dock">
          {[...DOCK, { icon: Bell, label: 'Avisos', c: 'var(--c-red-ring)' }, { icon: Settings, label: 'Ajustes', c: 'var(--label-2)' }].map(({ icon: Icon, label }, i) => (
            <span key={label} className="pd-dock-item" style={v(i)}>
              <Icon size={20} />
              <small>{label}</small>
            </span>
          ))}
        </div>
      );
    case 'atalho':
      return (
        <div className="pd-keys">
          <kbd className="pd-key" style={v(0)}>
            Ctrl
          </kbd>
          <span className="pd-plus">+</span>
          <kbd className="pd-key" style={v(1)}>
            K
          </kbd>
          <div className="pd-mini-panel">
            <Sparkles size={16} />
            <i />
            <i />
          </div>
        </div>
      );
    case 'aneis':
      return (
        <Rings
          values={[
            { c: 'var(--c-red-ring)', v: 0.78 },
            { c: 'var(--c-habits-ring)', v: 0.62 },
            { c: 'var(--c-recurring-ring)', v: 0.9 },
          ]}
        />
      );
    case 'arrastar':
      return (
        <div className="pd-cards">
          <span className="pd-card pd-card-a" />
          <span className="pd-card pd-card-b" />
          <span className="pd-card pd-card-c" />
        </div>
      );
    case 'plano':
      return (
        <div className="pd-week">
          {[0, 1, 2, 3, 4].map((d) => (
            <span key={d} className="pd-week-col">
              <i className="pd-session" style={v(d)} />
            </span>
          ))}
        </div>
      );
    case 'heatmap':
      return (
        <div className="pd-heat">
          {Array.from({ length: 14 * 7 }, (_, k) => {
            const col = Math.floor(k / 7);
            const on = (k * 7 + col * 3) % 10 < 7;
            return <i key={k} className={on ? 'on' : ''} style={v(col)} />;
          })}
        </div>
      );
    case 'fluxo':
      return (
        <div className="pd-flow">
          <div className="pd-bars">
            {[0.55, 0.7, 0.45, 0.8, 0.62, 0.9].map((h, i) => (
              <span key={i} style={{ ...v(i), ['--h' as string]: h } as CSSProperties}>
                <i className="in" />
                <i className="out" />
              </span>
            ))}
          </div>
          <Rings values={[{ c: 'var(--c-finance-ring)', v: 0.66 }]} />
        </div>
      );
    case 'cofre':
      return (
        <div className="pd-vault">
          {['Palavra mestre', 'Autenticador', 'Códigos'].map((s, i) => (
            <span key={s} className="pd-step" style={v(i)}>
              <b>{i + 1}</b>
              <small>{s}</small>
            </span>
          ))}
          <span className="pd-lock">
            <LockKeyholeOpen size={32} className="open" />
            <LockKeyhole size={32} className="closed" />
          </span>
        </div>
      );
    case 'sino':
      return (
        <span className="pd-bell">
          <Bell size={32} />
          <b className="pd-badge">3</b>
        </span>
      );
    case 'orb':
      return (
        <div className="pd-chat">
          <span className="pd-orb">
            <Sparkles size={22} />
          </span>
          <div className="pd-bubbles">
            <i className="user" style={v(0)} />
            <i className="bot" style={v(1)} />
            <i className="bot short" style={v(2)} />
          </div>
        </div>
      );
    case 'arquitetura':
      return (
        <div className="pd-arch">
          {[
            { icon: Monitor, label: 'Navegador' },
            { icon: Cloud, label: 'Vercel · front + API' },
            { icon: Database, label: 'Supabase · Auth + Postgres' },
          ].map(({ icon: Icon, label }, i) => (
            <span key={label} className="pd-arch-step" style={v(i)}>
              {i > 0 && <i className="pd-arrow" style={v(i)} />}
              <span className="pd-node">
                <Icon size={20} />
                <small>{label}</small>
              </span>
            </span>
          ))}
        </div>
      );
    default:
      return null;
  }
}

/** Ilustração de um marcador `anim`. Marcador sem par conhecido não desenha nada. */
export function ProdutoAnim({ name }: { name: string }) {
  const kind = animKind(name);
  if (!kind || kind === 'selo') return null; // o selo é desenhado pela própria página /version
  return (
    <Reveal kind={kind}>
      <Illustration kind={kind} />
    </Reveal>
  );
}

export { Reveal };
