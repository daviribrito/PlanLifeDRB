import { useState } from 'react';
import { monthShort, moneyRound } from '../lib/format';

interface Point {
  month: string;
  incomeCents: number;
  expenseCents: number;
}

/**
 * Barras agrupadas entradas × saídas por mês. Um eixo, grade recessiva, pontas arredondadas de
 * 4px, 2px de respiro entre barras, legenda sempre visível, tooltip por mês e tabela acessível.
 */
export function CashflowChart({ data }: { data: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 220;
  const pad = { t: 12, r: 8, b: 26, l: 56 };
  const max = Math.max(1, ...data.flatMap((d) => [d.incomeCents, d.expenseCents]));
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const slot = iw / data.length;
  const bw = Math.min(22, (slot - 18) / 2);
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const empty = data.every((d) => !d.incomeCents && !d.expenseCents);

  return (
    <figure className="chart">
      <div className="chart-legend" aria-hidden>
        <span>
          <i style={{ background: 'var(--series-in)' }} /> Entradas
        </span>
        <span>
          <i style={{ background: 'var(--series-out)' }} /> Saídas
        </span>
      </div>
      <div className="chart-box">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Entradas e saídas dos últimos meses" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis' : 'grid'} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="tick num">
                {short(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + slot * i + slot / 2;
            return (
              <g key={d.month} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} tabIndex={0} aria-label={`${monthShort(d.month)}: entradas ${moneyRound(d.incomeCents)}, saídas ${moneyRound(d.expenseCents)}`}>
                <rect x={pad.l + slot * i} y={pad.t} width={slot} height={ih} className={`hit${hover === i ? ' on' : ''}`} />
                <Bar x={cx - bw - 1} w={bw} y0={y(0)} y1={y(d.incomeCents)} fill="var(--series-in)" delay={i * 50} />
                <Bar x={cx + 1} w={bw} y0={y(0)} y1={y(d.expenseCents)} fill="var(--series-out)" delay={i * 50 + 25} />
                <text x={cx} y={H - 8} textAnchor="middle" className="tick">
                  {monthShort(d.month)}
                </text>
              </g>
            );
          })}
        </svg>
        {hover !== null && data[hover] && (
          <div className="chart-tip" style={{ left: `${((pad.l + slot * hover + slot / 2) / W) * 100}%` }}>
            <b>{monthShort(data[hover].month)}</b>
            <span>
              <i style={{ background: 'var(--series-in)' }} /> Entradas <b className="num">{moneyRound(data[hover].incomeCents)}</b>
            </span>
            <span>
              <i style={{ background: 'var(--series-out)' }} /> Saídas <b className="num">{moneyRound(data[hover].expenseCents)}</b>
            </span>
            <span className="secondary">
              Saldo <b className="num">{moneyRound(data[hover].incomeCents - data[hover].expenseCents)}</b>
            </span>
          </div>
        )}
        {empty && <p className="chart-empty footnote secondary">Sem lançamentos nos últimos meses.</p>}
      </div>
      <table className="sr-only">
        <caption>Fluxo de caixa</caption>
        <thead>
          <tr>
            <th>Mês</th>
            <th>Entradas</th>
            <th>Saídas</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}>
              <td>{d.month}</td>
              <td>{moneyRound(d.incomeCents)}</td>
              <td>{moneyRound(d.expenseCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Bar({ x, w, y0, y1, fill, delay }: { x: number; w: number; y0: number; y1: number; fill: string; delay: number }) {
  const h = Math.max(0, y0 - y1);
  if (h < 0.5) return null;
  const r = Math.min(4, h, w / 2);
  // ponta superior arredondada, base reta ancorada no eixo
  const d = `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
  return <path d={d} fill={fill} className="bar-mark" style={{ animationDelay: `${delay}ms`, transformOrigin: `0 ${y0}px` }} />;
}

function niceStep(raw: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function short(cents: number) {
  const v = cents / 100;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace('.', ',')} mi`;
  if (v >= 1000) return `${Math.round(v / 1000)} mil`;
  return String(Math.round(v));
}
