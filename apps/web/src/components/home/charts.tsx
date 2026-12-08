import { useEffect, useId, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { monthName, monthShort, moneyRound } from '../../lib/format';
import { CountUp, useReducedMotion } from './kpi';

/* ===================================================================== medidor semicircular */

const TICKS = 31;

/**
 * Medidor do "Índice do dia" (0–100) no cartão de destaque escuro: ticks que acendem até o valor,
 * arco em gradiente e um knob na ponta. O arco e o knob usam a mesma duração/curva (ficam juntos).
 */
export function DayGauge({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const target = Math.max(0, Math.min(100, value));
  const [v, setV] = useState(reduced ? target : 0);
  useEffect(() => {
    if (reduced) return setV(target);
    const id = requestAnimationFrame(() => setV(target));
    return () => cancelAnimationFrame(id);
  }, [target, reduced]);
  const gid = useId().replace(/:/g, '');
  const cx = 120;
  const cy = 122;
  const r = 92;
  return (
    <div className="gauge" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(target)} aria-label="Índice do dia">
      <svg viewBox="0 0 240 136" aria-hidden>
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--gauge-b)" />
            <stop offset="100%" stopColor="var(--gauge-a)" />
          </linearGradient>
        </defs>
        {Array.from({ length: TICKS }, (_, i) => {
          const a = Math.PI - (i / (TICKS - 1)) * Math.PI;
          const r1 = r + 13;
          const r2 = r + (i % 5 === 0 ? 23 : 19);
          const lit = (i / (TICKS - 1)) * 100 <= v + 0.001 && v > 0;
          return (
            <line
              key={i}
              x1={cx + r1 * Math.cos(a)}
              y1={cy - r1 * Math.sin(a)}
              x2={cx + r2 * Math.cos(a)}
              y2={cy - r2 * Math.sin(a)}
              className={`tick${lit ? ' lit' : ''}`}
              style={{ transitionDelay: lit ? `${i * 28}ms` : '0ms' }}
            />
          );
        })}
        <path d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`} className="track" />
        <path d={`M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`} className="arc" stroke={`url(#g${gid})`} pathLength={100} strokeDasharray="100 100" strokeDashoffset={100 - v} />
        <g className="knob" style={{ transform: `rotate(${(v / 100) * 180}deg)`, transformOrigin: `${cx}px ${cy}px` }}>
          <circle cx={cx - r} cy={cy} r={11} />
          <circle cx={cx - r} cy={cy} r={4} className="knob-core" />
        </g>
      </svg>
      <p className="gauge-value num">
        <CountUp value={target} format={(n) => String(Math.round(n))} />
        <small>/100</small>
      </p>
    </div>
  );
}

/* ===================================================================== barras mensais */

export interface MonthPoint {
  month: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

/**
 * Saldo mensal: barras hachuradas, uma "lente" sólida em gradiente que desliza até o mês em foco,
 * tooltip escuro que acompanha, linha tracejada de média. Teclado: setas, Home, End (aria-live).
 */
export function MonthBars({ data }: { data: MonthPoint[] }) {
  const n = data.length;
  const [focus, setFocus] = useState(n - 1);
  const [said, setSaid] = useState('');
  const active = data[Math.min(focus, n - 1)];
  const pos = Math.max(0, ...data.map((d) => d.netCents));
  const neg = Math.max(0, ...data.map((d) => -d.netCents));
  const range = pos + neg || 1;
  const zero = neg / range; // fração a partir da base
  const geo = (v: number) => (v >= 0 ? { b: zero, h: v / range } : { b: zero + v / range, h: -v / range });
  const moved = data.filter((d) => d.incomeCents || d.expenseCents);
  const avg = moved.length ? moved.reduce((a, d) => a + d.netCents, 0) / moved.length : null;
  const pct = (f: number) => `${(f * 100).toFixed(2)}%`;
  const describe = (d: MonthPoint) => `${monthName(d.month)}: saldo ${moneyRound(d.netCents)}, entradas ${moneyRound(d.incomeCents)}, saídas ${moneyRound(d.expenseCents)}`;

  const go = (i: number) => {
    const next = Math.max(0, Math.min(n - 1, i));
    setFocus(next);
    setSaid(describe(data[next]!));
  };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, number> = { ArrowLeft: focus - 1, ArrowRight: focus + 1, ArrowUp: focus + 1, ArrowDown: focus - 1, Home: 0, End: n - 1 };
    if (!(e.key in map)) return;
    e.preventDefault();
    go(map[e.key]!);
  };

  if (!active) return null;
  const ag = geo(active.netCents);
  const lensH = Math.max(0.02, ag.h);
  const lensB = ag.b;

  return (
    <div className="mbars">
      <div
        className="mbars-plot"
        tabIndex={0}
        role="group"
        aria-roledescription="gráfico de barras"
        aria-label={`Saldo mensal dos últimos ${n} meses. Em foco: ${describe(active)}. Use as setas para trocar de mês.`}
        onKeyDown={onKey}
        onMouseLeave={() => setFocus(n - 1)}
      >
        <div className="mbars-area">
          <span className="mbars-zero" style={{ bottom: pct(zero) }} aria-hidden />
          {avg !== null && (
            <span className="mbars-avg" style={{ bottom: pct(zero + avg / range) }} aria-hidden>
              <span>média {moneyRound(avg)}</span>
            </span>
          )}
          <span
            className={`mbars-lens${active.netCents < 0 ? ' neg' : ''}`}
            style={{ left: pct((focus + 0.5) / n), bottom: pct(lensB), height: pct(lensH), width: `calc(${100 / n}% - 6px)` } as CSSProperties}
            aria-hidden
          />
          {data.map((d, i) => {
            const g = geo(d.netCents);
            return (
              <span
                key={d.month}
                className={`mbars-bar${d.netCents < 0 ? ' neg' : ''}`}
                style={{ left: pct(i / n), width: pct(1 / n), ['--b' as string]: pct(g.b), ['--h' as string]: pct(Math.max(g.h, 0.012)), animationDelay: `${200 + i * 40}ms` } as CSSProperties}
                onMouseEnter={() => setFocus(i)}
                onClick={() => go(i)}
                aria-hidden
              >
                <i />
              </span>
            );
          })}
          <span className="mbars-tip" style={{ left: pct((focus + 0.5) / n), bottom: `calc(${pct(Math.min(0.86, lensB + lensH))} + 10px)` }} aria-hidden>
            <b>{monthShort(active.month)}</b>
            <span className="num">{moneyRound(active.netCents)}</span>
          </span>
        </div>
        <div className="mbars-labels" aria-hidden>
          {data.map((d, i) => (
            <span key={d.month} className={i === focus ? 'on' : undefined}>
              {monthShort(d.month)}
            </span>
          ))}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {/* Tabela dentro de um div: tabela ignora a largura de 1px do .sr-only e estoura a página no celular. */}
      <div className="sr-only">
      <table>
        <caption>Saldo mensal</caption>
        <thead>
          <tr>
            <th>Mês</th>
            <th>Entradas</th>
            <th>Saídas</th>
            <th>Saldo</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}>
              <td>{monthName(d.month)}</td>
              <td>{moneyRound(d.incomeCents)}</td>
              <td>{moneyRound(d.expenseCents)}</td>
              <td>{moneyRound(d.netCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

/* ===================================================================== mapa de calor (dia × faixa) */

export const SLOTS = ['Madrugada', 'Manhã', 'Tarde', 'Noite'] as const;
export const DAYS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'] as const;
const DAYS_LONG = ['segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados', 'domingos'];

export interface HeatCell {
  total: number;
  done: number;
}

/** Grade [faixa][dia] → nível 0–4 relativo ao maior valor. */
const level = (v: number, max: number) => (v <= 0 || max <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 4)));

export function RhythmHeatmap({ grid, weeks }: { grid: HeatCell[][]; weeks: number }) {
  const [at, setAt] = useState<{ r: number; c: number } | null>(null);
  const [said, setSaid] = useState('');
  const max = Math.max(0, ...grid.flat().map((c) => c.total));
  const describe = (r: number, c: number) => {
    const cell = grid[r]![c]!;
    const slot = SLOTS[r]!.toLowerCase();
    if (!cell.total) return `${capital(DAYS_LONG[c]!)} de ${slot}: nada nas últimas ${weeks} semanas`;
    return `${capital(DAYS_LONG[c]!)} de ${slot}: ${cell.total} ${cell.total === 1 ? 'compromisso' : 'compromissos'}, ${cell.done} ${cell.done === 1 ? 'concluído' : 'concluídos'}`;
  };
  const move = (r: number, c: number) => {
    const next = { r: (r + SLOTS.length) % SLOTS.length, c: (c + DAYS.length) % DAYS.length };
    setAt(next);
    setSaid(describe(next.r, next.c));
  };
  const onKey = (e: KeyboardEvent) => {
    const cur = at ?? { r: 1, c: 0 };
    const keys: Record<string, [number, number]> = {
      ArrowRight: [cur.r, cur.c + 1],
      ArrowLeft: [cur.r, cur.c - 1],
      ArrowDown: [cur.r + 1, cur.c],
      ArrowUp: [cur.r - 1, cur.c],
      Home: [cur.r, 0],
      End: [cur.r, DAYS.length - 1],
    };
    const k = keys[e.key];
    if (!k) return;
    e.preventDefault();
    move(k[0], k[1]);
  };
  return (
    <div className="heat">
      <div
        className="heat-grid"
        tabIndex={0}
        role="group"
        aria-roledescription="mapa de calor"
        aria-label={`Compromissos por dia da semana e faixa do dia, últimas ${weeks} semanas. Use as setas para percorrer.`}
        onKeyDown={onKey}
        onBlur={() => setAt(null)}
        onMouseLeave={() => setAt(null)}
      >
        <span aria-hidden />
        {DAYS.map((d) => (
          <span key={d} className="heat-day" aria-hidden>
            {d}
          </span>
        ))}
        {SLOTS.map((s, r) => (
          <div key={s} className="heat-row" role="presentation">
            <span className="heat-slot" aria-hidden>
              {s}
            </span>
            {DAYS.map((d, c) => {
              const cell = grid[r]![c]!;
              const on = at?.r === r && at?.c === c;
              return (
                <span
                  key={d}
                  className={`heat-cell l${level(cell.total, max)}${on ? ' on' : ''}`}
                  style={{ animationDelay: `${150 + (r * 7 + c) * 14}ms` }}
                  onMouseEnter={() => setAt({ r, c })}
                  aria-hidden
                >
                  {on && <span className="heat-tip">{describe(r, c)}</span>}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="heat-legend" aria-hidden>
        <span>Menos</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <i key={l} className={`heat-cell l${l}`} />
        ))}
        <span>Mais</span>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      <div className="sr-only">
      <table>
        <caption>Compromissos por faixa do dia nas últimas {weeks} semanas</caption>
        <thead>
          <tr>
            <th>Faixa</th>
            {DAYS.map((d) => (
              <th key={d}>{d}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SLOTS.map((s, r) => (
            <tr key={s}>
              <th>{s}</th>
              {DAYS.map((d, c) => (
                <td key={d}>
                  {grid[r]![c]!.total} ({grid[r]![c]!.done} concluídos)
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ===================================================================== donut */

export interface Slice {
  label: string;
  cents: number;
}

/**
 * Donut com segmentos separados por pequenos espaços. A legenda é clicável: destaca um segmento e
 * esmaece os outros; o centro mostra o percentual do segmento destacado (ou do maior).
 */
export function SpendDonut({ slices }: { slices: Slice[] }) {
  const reduced = useReducedMotion();
  const [sel, setSel] = useState<number | null>(null);
  const [shown, setShown] = useState(reduced);
  useEffect(() => {
    if (reduced) return setShown(true);
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, [reduced]);
  const total = slices.reduce((a, s) => a + s.cents, 0);
  const gap = slices.length > 1 ? 1.4 : 0;
  let start = 0;
  const segs = slices.map((s, i) => {
    const len = total ? (s.cents / total) * 100 : 0;
    const seg = { ...s, i, start, len, pct: total ? Math.round((s.cents / total) * 100) : 0 };
    start += len;
    return seg;
  });
  const focus = segs[sel ?? 0];
  const color = (i: number) => (i < 5 ? `var(--cat-${i + 1})` : 'var(--cat-6)');
  return (
    <div className={`donut${sel !== null ? ' has-sel' : ''}`}>
      <div className="donut-chart">
        <svg viewBox="0 0 160 160" aria-hidden>
          <circle cx="80" cy="80" r="60" className="donut-track" />
          {segs.map((s) => (
            <circle
              key={s.label}
              cx="80"
              cy="80"
              r="60"
              pathLength={100}
              className={`donut-seg${sel === s.i ? ' on' : ''}`}
              stroke={color(s.i)}
              strokeDasharray={`${shown ? Math.max(0.01, s.len - gap) : 0} 100`}
              strokeDashoffset={-s.start - gap / 2}
              transform="rotate(-90 80 80)"
              style={{ transitionDelay: `${s.i * 70}ms` }}
            />
          ))}
        </svg>
        {focus && (
          <p className="donut-center">
            <b className="num">{focus.pct}%</b>
            <span>{focus.label}</span>
          </p>
        )}
      </div>
      <ul className="donut-legend">
        {segs.map((s) => (
          <li key={s.label}>
            <button type="button" aria-pressed={sel === s.i} className={sel !== null && sel !== s.i ? 'dim' : undefined} onClick={() => setSel(sel === s.i ? null : s.i)}>
              <i style={{ background: color(s.i) }} />
              <span className="grow">{s.label}</span>
              <span className="num amount">{moneyRound(s.cents)}</span>
              <span className="num pct">{s.pct}%</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
