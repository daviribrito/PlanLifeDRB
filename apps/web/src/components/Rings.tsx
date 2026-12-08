import { useEffect, useRef, useState } from 'react';

export interface RingSpec {
  value: number; // 0–100
  color: string; // CSS color / var
  label: string;
}

/**
 * Anéis concêntricos no estilo Atividade (Apple Saúde). Cada anel anima de 0 até o valor com uma
 * mola; quando um anel passa a 100%, dispara um "burst" de partículas na cor do anel.
 */
export function Rings({ rings, size = 168, stroke = 16, gap = 4 }: { rings: RingSpec[]; size?: number; stroke?: number; gap?: number }) {
  const [shown, setShown] = useState(() => rings.map(() => 0));
  const [bursts, setBursts] = useState<{ id: number; color: string }[]>([]);
  const prev = useRef<number[] | null>(null);

  useEffect(() => {
    // primeiro frame em 0, depois anima até o valor (a transição CSS faz a mola)
    const raf = requestAnimationFrame(() => setShown(rings.map((r) => clamp(r.value))));
    const before = prev.current;
    if (before) {
      rings.forEach((r, i) => {
        if (clamp(r.value) >= 100 && (before[i] ?? 0) < 100) {
          const id = Date.now() + i;
          setBursts((b) => [...b, { id, color: r.color }]);
          setTimeout(() => setBursts((b) => b.filter((x) => x.id !== id)), 1400);
        }
      });
    }
    prev.current = rings.map((r) => clamp(r.value));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rings.map((r) => r.value).join(',')]);

  const c = size / 2;
  return (
    <div className="rings" style={{ width: size, height: size }} role="img" aria-label={rings.map((r) => `${r.label}: ${Math.round(r.value)}%`).join(', ')}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {rings.map((r, i) => {
          const radius = c - stroke / 2 - i * (stroke + gap);
          const circ = 2 * Math.PI * radius;
          const v = shown[i] ?? 0;
          return (
            <g key={r.label} style={{ color: r.color }}>
              <circle cx={c} cy={c} r={radius} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={stroke} />
              <circle
                className="ring-arc"
                cx={c}
                cy={c}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={circ * (1 - v / 100)}
                transform={`rotate(-90 ${c} ${c})`}
                style={{ transitionDelay: `${i * 90}ms` }}
              />
              {v >= 100 && <circle className="ring-glow" cx={c} cy={c} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} />}
            </g>
          );
        })}
      </svg>
      {bursts.map((b) => (
        <Burst key={b.id} color={b.color} />
      ))}
    </div>
  );
}

/** Partículas radiais (puro CSS). Some sob prefers-reduced-motion. */
export function Burst({ color, count = 18 }: { color: string; count?: number }) {
  return (
    <div className="burst" aria-hidden style={{ color }}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ ['--a' as string]: `${(360 / count) * i}deg`, ['--d' as string]: `${70 + (i % 3) * 18}px`, ['--s' as string]: `${5 + (i % 4)}px` }} />
      ))}
    </div>
  );
}

const clamp = (v: number) => Math.max(0, Math.min(100, Number.isFinite(v) ? v : 0));
