import { ArrowDownRight, ArrowRight, ArrowUpRight, Info } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const fn = () => setReduced(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return reduced;
}

/** Valor animado de 0 (ou do valor anterior) até `value`. Com movimento reduzido, mostra direto. */
export function useCountUp(value: number, duration = 1100) {
  const reduced = useReducedMotion();
  const [v, setV] = useState(reduced ? value : 0);
  const from = useRef(reduced ? value : 0);
  useEffect(() => {
    if (reduced) {
      from.current = value;
      setV(value);
      return;
    }
    const a = from.current;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const e = p === 1 ? 1 : 1 - Math.pow(2, -10 * p); // expo out: chega rápido e assenta devagar
      const cur = a + (value - a) * e;
      setV(cur);
      from.current = cur;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration, reduced]);
  return v;
}

/** Número que conta até o valor. O leitor de tela recebe só o valor final. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const v = useCountUp(value);
  return (
    <>
      <span aria-hidden>{format(v)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

export interface DeltaInfo {
  dir: 'up' | 'down' | 'flat';
  /** Cor pelo significado (favorável/desfavorável/neutro), não pela direção. */
  tone: 'good' | 'bad' | 'neutral';
  text: string;
  sr: string;
}

export function Delta({ d }: { d: DeltaInfo }) {
  const Icon = d.dir === 'up' ? ArrowUpRight : d.dir === 'down' ? ArrowDownRight : ArrowRight;
  return (
    <span className={`delta ${d.tone}`}>
      <Icon size={12} aria-hidden />
      <span aria-hidden className="num">
        {d.text}
      </span>
      <span className="sr-only">{d.sr}</span>
    </span>
  );
}

/** Ícone de info com dica (hover/foco; Esc fecha). */
function InfoTip({ text }: { text: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="kpi-info-wrap" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        className="kpi-info"
        aria-label="Como é calculado"
        aria-describedby={id}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        <Info size={14} aria-hidden />
      </button>
      <span id={id} role="tooltip" className={`kpi-tip${open ? ' open' : ''}`}>
        {text}
      </span>
    </span>
  );
}

export function KpiTile({
  tone,
  index,
  label,
  info,
  value,
  caption,
  delta,
  chart,
  link,
}: {
  tone: 1 | 2 | 3 | 4;
  index: number;
  label: string;
  info: string;
  value: ReactNode;
  caption?: ReactNode;
  delta?: DeltaInfo | null;
  chart?: ReactNode;
  /** Opcional fora do Início (na tela Hábitos o tile já está na tela de destino). */
  link?: { to: string; label: string };
}) {
  return (
    <article className="kpi" data-tone={tone} style={{ ['--i' as string]: index } as CSSProperties}>
      <div className="kpi-head">
        <h3 className="kpi-label">{label}</h3>
        <InfoTip text={info} />
      </div>
      <div className="kpi-main">
        <div className="kpi-figure">
          <p className="kpi-num num">{value}</p>
          <div className="kpi-sub">
            {delta && <Delta d={delta} />}
            {caption && <span className="kpi-caption">{caption}</span>}
          </div>
        </div>
        {chart && (
          <div className="kpi-chart" aria-hidden>
            {chart}
          </div>
        )}
      </div>
      {link && (
        <Link className="kpi-link" to={link.to}>
          {link.label}
        </Link>
      )}
    </article>
  );
}

/* ------------------------------------------------------------------ mini-gráficos (decorativos) */

export function MiniBars({ values, highlight }: { values: number[]; highlight: number }) {
  const max = Math.max(1, ...values);
  return (
    <svg className="mini-bars" viewBox={`0 0 ${values.length * 10} 40`} preserveAspectRatio="none">
      {values.map((v, i) => {
        const h = Math.max(3, (v / max) * 38);
        return <rect key={i} x={i * 10 + 2} y={40 - h} width={6} height={h} rx={3} className={i === highlight ? 'on' : undefined} style={{ animationDelay: `${300 + i * 45}ms` }} />;
      })}
    </svg>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 96 + 2, 36 - ((v - min) / span) * 32] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1]!;
  return (
    <svg className="sparkline" viewBox="0 0 100 40">
      <path d={`${line} L98,40 L2,40 Z`} className="area" />
      <path d={line} className="line" pathLength={1} />
      <circle cx={last[0]} cy={last[1]} r={3.2} className="end" />
    </svg>
  );
}

export function TileRing({ value }: { value: number }) {
  const v = useCountUp(Math.max(0, Math.min(100, value)), 1300);
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <svg className="tile-ring" viewBox="0 0 48 48">
      <circle cx="24" cy="24" r={r} className="track" />
      <circle cx="24" cy="24" r={r} className="arc" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} transform="rotate(-90 24 24)" />
    </svg>
  );
}

export function Equalizer({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const bars = values.length ? values : [0, 0, 0, 0, 0];
  return (
    <span className="equalizer">
      {bars.map((v, i) => (
        <i key={i} style={{ ['--h' as string]: `${Math.max(10, (v / max) * 100)}%`, animationDelay: `${300 + i * 70}ms` } as CSSProperties} />
      ))}
    </span>
  );
}
