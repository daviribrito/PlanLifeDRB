import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { HabitWeekly } from '../../api/types';
import { shortDate } from '../../lib/format';
import { HOUR_ROWS, cleanGrid, hourCellLabel, hourLevel, hourText, weekCell, weekMonths, type WeekCell } from '../../lib/habits-calc';
import { HabitIcon } from '../icons';

/* Gráficos da tela Hábitos (etapa 3). Padrão comum: o gráfico é UMA parada no Tab; as setas, Home e End movem um
   cursor de célula (anel em volta), a linha de leitura embaixo mostra a célula (mouse ou teclado) e um aria-live
   anuncia só os movimentos do teclado. Ver docs/design/reformulacao-visual.md §12. */

export type Cell = { r: number; c: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Cursor de célula por teclado para grades de `rows` × `cols`. `start` = célula inicial ao focar. */
export function useGridCursor(rows: number, cols: number, describe: (r: number, c: number) => string, start: () => Cell, scope?: RefObject<HTMLElement | null>) {
  const [at, setAt] = useState<Cell | null>(null);
  const [said, setSaid] = useState('');
  const go = (r: number, c: number, announce = true) => {
    if (rows <= 0 || cols <= 0) return;
    const n = { r: clamp(r, 0, rows - 1), c: clamp(c, 0, cols - 1) };
    setAt(n);
    if (announce) setSaid(describe(n.r, n.c));
  };
  useEffect(() => {
    if (!at || !scope?.current) return;
    scope.current.querySelector<HTMLElement>(`[data-r="${at.r}"][data-c="${at.c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [at, scope]);
  const onKeyDown = (e: KeyboardEvent) => {
    const cur = at ?? start();
    const map: Record<string, [number, number]> = {
      ArrowRight: [cur.r, cur.c + 1],
      ArrowLeft: [cur.r, cur.c - 1],
      ArrowDown: [cur.r + 1, cur.c],
      ArrowUp: [cur.r - 1, cur.c],
      Home: [cur.r, 0],
      End: [cur.r, cols - 1],
    };
    const k = map[e.key];
    if (!k) return;
    e.preventDefault();
    go(k[0], k[1]);
  };
  return {
    at,
    said,
    hover: (r: number, c: number) => setAt({ r, c }),
    leave: () => setAt(null),
    grid: {
      tabIndex: 0,
      onKeyDown,
      onFocus: () => {
        if (!at) {
          const s = start();
          go(s.r, s.c, false);
        }
      },
      onBlur: () => setAt(null),
    },
  };
}

/** Rola um contêiner horizontal até o fim (a semana de hoje fica à vista). */
export function useScrollToEnd(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = el.scrollWidth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Linha de leitura sob um gráfico (decorativa: o leitor de tela usa o aria-live e a tabela). */
export function Readout({ children }: { children: ReactNode }) {
  return (
    <p className="hb-readout" aria-hidden>
      {children}
    </p>
  );
}

export function Legend({ items, scale }: { items?: { cls: string; label: string }[]; scale?: { from: string; to: string; cls: string } }) {
  return (
    <div className="hb-legend" aria-hidden>
      {scale && (
        <span className="hb-legend-scale">
          <span>{scale.from}</span>
          {[0, 1, 2, 3, 4].map((l) => (
            <i key={l} className={`${scale.cls} l${l}`} />
          ))}
          <span>{scale.to}</span>
        </span>
      )}
      {items?.map((it) => (
        <span key={it.label} className="hb-legend-item">
          <i className={it.cls} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/* ===================================================================== semana a semana (hábitos × semanas) */

interface Row {
  key: string;
  name: string;
  icon: string | null;
  color: string;
  total?: boolean;
  cells: WeekCell[];
}

/**
 * Comparação semana a semana: uma linha de total e uma por hábito ativo; colunas = semanas (seg–dom).
 * Nível pela % da semana; semanas antes do início ficam tracejadas; a semana de hoje tem um aro "em andamento".
 */
export function WeekMatrix({ data, today, fallbackColor }: { data: HabitWeekly; today: string; fallbackColor: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const rows: Row[] = [
    { key: 'total', name: 'Total', icon: null, color: 'var(--c-habits-ring)', total: true, cells: data.totals.map((w) => weekCell(w, { today })) },
    ...data.habits.map((h) => ({ key: h.habitId, name: h.name, icon: h.icon, color: h.color ?? fallbackColor, cells: h.weeks.map((w) => weekCell(w, { startDate: h.startDate, today })) })),
  ];
  const n = data.weeks.length;
  const months = weekMonths(data.weeks);
  const describe = (r: number, c: number) => `${rows[r]!.name}. ${rows[r]!.cells[c]!.label}`;
  const cur = useGridCursor(rows.length, n, describe, () => ({ r: 0, c: n - 1 }), scroller);
  useScrollToEnd(scroller, [n]);
  const active = cur.at ? rows[cur.at.r]?.cells[cur.at.c] : null;
  const now = rows[0]!.cells[n - 1];
  const prev = rows[0]!.cells[n - 2];

  return (
    <div className={`hb-matrix${n > 12 ? ' wide' : ''}`} style={{ ['--weeks' as string]: n } as CSSProperties}>
      <div className="hb-matrix-scroll" ref={scroller}>
        <div className="hb-matrix-grid" onMouseLeave={cur.leave}>
          <div className="hb-mx-head" aria-hidden>
            <span className="hb-mx-corner" />
            {months.map((m, c) => (
              <span key={c} className="hb-mx-month">
                {m}
              </span>
            ))}
          </div>
          <div
            className="hb-mx-body"
            role="group"
            aria-roledescription="mapa semanal"
            aria-label={`Metas por semana nas últimas ${n} semanas: total e cada hábito. Use as setas para percorrer.`}
            {...cur.grid}
          >
            {rows.map((row, r) => (
              <div key={row.key} className={`hb-mx-row${row.total ? ' total' : ''}`} role="presentation" style={{ ['--h' as string]: row.color } as CSSProperties}>
                <span className="hb-mx-name" aria-hidden>
                  {row.total ? <i className="hb-mx-dot" /> : <HabitIcon name={row.icon} size={14} />}
                  <span>{row.name}</span>
                </span>
                {row.cells.map((cell, c) => (
                  <span
                    key={c}
                    data-r={r}
                    data-c={c}
                    className={`hb-wk k-${cell.kind} l${cell.level}${cell.current ? ' current' : ''}${cur.at?.r === r && cur.at?.c === c ? ' on' : ''}`}
                    onMouseEnter={() => cur.hover(r, c)}
                    aria-hidden
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Readout>
        {active && cur.at ? (
          <>
            <b>{rows[cur.at.r]!.name}</b> · {active.label}
          </>
        ) : now && now.kind === 'open' ? (
          <>
            <b>Esta semana</b> · {now.percent}% da meta{prev && prev.kind === 'open' ? ` · semana passada ${prev.percent}%` : ''}
          </>
        ) : (
          'Nenhuma meta nesta semana ainda.'
        )}
      </Readout>
      <Legend
        scale={{ from: '0%', to: '100%', cls: 'hb-wk k-open' }}
        items={[
          { cls: 'hb-wk k-pre', label: 'antes do início' },
          { cls: 'hb-wk k-open l0 current', label: 'em andamento' },
        ]}
      />
      <p className="sr-only" aria-live="polite">
        {cur.said}
      </p>
      <div className="sr-only">
        <table>
          <caption>Metas por semana</caption>
          <thead>
            <tr>
              <th>Hábito</th>
              {data.weeks.map((w) => (
                <th key={w.weekStart}>Semana de {shortDate(w.weekStart)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th>{row.name}</th>
                {row.cells.map((cell, c) => (
                  <td key={c}>{cell.label.split(': ').slice(1).join(': ')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ===================================================================== barras semanais de um hábito (folha de detalhe) */

export function WeekBars({ weeks, startDate, today, color }: { weeks: HabitWeekly['totals']; startDate: string; today: string; color: string }) {
  const cells = weeks.map((w) => ({ w, cell: weekCell(w, { startDate, today }) }));
  return (
    <div className="hb-bars-wrap">
      <div className="hb-bars" style={{ ['--h' as string]: color } as CSSProperties} aria-hidden>
        {cells.map(({ w, cell }, i) => (
          <span key={w.weekStart} className={`hb-bar k-${cell.kind}${cell.current ? ' current' : ''}`} title={cell.label} style={{ ['--p' as string]: `${Math.max(cell.kind === 'open' ? 4 : 0, cell.percent)}%`, animationDelay: `${i * 30}ms` } as CSSProperties}>
            <i />
          </span>
        ))}
      </div>
      <div className="hb-bars-axis" aria-hidden>
        <span>{weeks[0] ? shortDate(weeks[0].weekStart) : ''}</span>
        <span>esta semana</span>
      </div>
      <div className="sr-only">
        <table>
          <caption>Meta por semana</caption>
          <tbody>
            {cells.map(({ w, cell }) => (
              <tr key={w.weekStart}>
                <th>Semana de {shortDate(w.weekStart)}</th>
                <td>{cell.label.split(': ').slice(1).join(': ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ===================================================================== horários dos check-ins (7 × 24) */

const ROW_NAMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** Grade dia da semana × hora local (linhas seg → dom; a API usa 0 = domingo). Nível relativo ao maior valor. */
export function HoursMap({ grid: raw, caption }: { grid: number[][]; caption: string }) {
  const grid = cleanGrid(raw);
  const max = Math.max(0, ...grid.flat());
  const wrap = useRef<HTMLDivElement>(null);
  const describe = (r: number, c: number) => hourCellLabel(HOUR_ROWS[r]!, c, grid[HOUR_ROWS[r]!]![c]!);
  const cur = useGridCursor(7, 24, describe, () => ({ r: 0, c: 8 }), wrap);
  return (
    <div className="hb-hours" ref={wrap}>
      <div className="hb-hours-grid" onMouseLeave={cur.leave}>
        <div className="hb-hours-body" role="group" aria-roledescription="mapa de horários" aria-label={`${caption} Use as setas para percorrer dias e horas.`} {...cur.grid}>
          {HOUR_ROWS.map((d, r) => (
            <div key={d} className="hb-hours-row" role="presentation">
              <span className="hb-hours-day" aria-hidden>
                {ROW_NAMES[d]}
              </span>
              {grid[d]!.map((v, h) => (
                <span
                  key={h}
                  data-r={r}
                  data-c={h}
                  className={`hb-hr l${hourLevel(v, max)}${cur.at?.r === r && cur.at?.c === h ? ' on' : ''}`}
                  onMouseEnter={() => cur.hover(r, h)}
                  aria-hidden
                />
              ))}
            </div>
          ))}
        </div>
        <div className="hb-hours-axis" aria-hidden>
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h}>{h % 6 === 0 ? hourText(h) : ''}</span>
          ))}
        </div>
      </div>
      <Readout>{cur.at ? describe(cur.at.r, cur.at.c) : caption}</Readout>
      <Legend scale={{ from: 'Menos', to: 'Mais', cls: 'hb-hr' }} />
      <p className="sr-only" aria-live="polite">
        {cur.said}
      </p>
      <div className="sr-only">
        <table>
          <caption>Check-ins por dia da semana e hora</caption>
          <thead>
            <tr>
              <th>Dia</th>
              {Array.from({ length: 24 }, (_, h) => (
                <th key={h}>{hourText(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {HOUR_ROWS.map((d) => (
              <tr key={d}>
                <th>{ROW_NAMES[d]}</th>
                {grid[d]!.map((v, h) => (
                  <td key={h}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
