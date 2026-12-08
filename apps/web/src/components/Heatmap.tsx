import { useRef, type CSSProperties } from 'react';
import { WEEKDAY_INITIALS, weekdayOf } from '../lib/format';
import { firstDays, heatColumns, heatSummary, newHabitText, weekStrip, type HeatDay, type HistoryDay } from '../lib/habits-calc';
import { Legend, Readout, useGridCursor, useScrollToEnd } from './habits/charts';

/*
 * Mapa de calor de um hábito (etapa 3): colunas = semanas (seg → dom), 5 níveis pela meta de minutos
 * (sem meta: feito = nível 3). Uma parada no Tab, setas movem o cursor. Cálculos em lib/habits-calc.ts.
 */

const DAY_ROWS = ['seg', '', 'qua', '', 'sex', '', 'dom'];

export function Heatmap({
  days,
  from,
  today,
  startDate,
  targetMinutes,
  flexible,
  color,
  name,
  period,
}: {
  days: HistoryDay[];
  from: string;
  today: string;
  startDate: string;
  targetMinutes: number | null;
  flexible: boolean;
  color: string;
  name: string;
  /** "nas últimas 12 semanas", "no último ano" */
  period: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const { weeks, months } = heatColumns(days, { from, today, startDate, targetMinutes, flexible });
  const sum = heatSummary(weeks);
  const todayCell = (): { r: number; c: number } => ({ r: (weekdayOf(today) + 6) % 7, c: weeks.length - 1 });
  const cur = useGridCursor(7, weeks.length, (r, c) => weeks[c]![r]!.label, todayCell, scroller);
  useScrollToEnd(scroller, [weeks.length]);
  const active = cur.at ? weeks[cur.at.c]?.[cur.at.r] : null;
  const summary = flexible ? `${sum.done} ${sum.done === 1 ? 'dia feito' : 'dias feitos'} ${period}` : `${sum.done} de ${sum.due} dias programados feitos ${period} (${sum.percent}%)`;

  return (
    <div className="hb-heat" style={{ ['--h' as string]: color, ['--cols' as string]: weeks.length } as CSSProperties}>
      <div className="hb-heat-frame">
        <div className="hb-heat-days" aria-hidden>
          {DAY_ROWS.map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="hb-heat-scroll" ref={scroller}>
          <div className="hb-heat-months" aria-hidden>
            {months.map((m, i) => (
              <span key={i}>{m}</span>
            ))}
          </div>
          <div
            className="hb-heat-grid"
            role="group"
            aria-roledescription="mapa de calor"
            aria-label={`${name}: ${summary}. Use as setas para percorrer os dias.`}
            onMouseLeave={cur.leave}
            {...cur.grid}
          >
            {weeks.map((col, c) =>
              col.map((d, r) => (
                <i
                  key={d.date}
                  data-r={r}
                  data-c={c}
                  className={`hd k-${d.kind} l${d.level}${d.today ? ' today' : ''}${cur.at?.r === r && cur.at?.c === c ? ' on' : ''}`}
                  onMouseEnter={() => cur.hover(r, c)}
                />
              )),
            )}
          </div>
        </div>
      </div>
      <Readout>{active ? active.label : summary}</Readout>
      {targetMinutes ? (
        <Legend scale={{ from: 'Menos minutos', to: 'Mais', cls: 'hd k-done' }} items={[flexible ? { cls: 'hd k-off', label: 'sem marcação' } : { cls: 'hd k-miss', label: 'não feito' }]} />
      ) : (
        <Legend
          items={[
            { cls: 'hd k-done l3', label: 'feito' },
            ...(flexible ? [] : [{ cls: 'hd k-miss', label: 'não feito' }]),
            { cls: 'hd k-off', label: flexible ? 'sem marcação' : 'folga' },
          ]}
        />
      )}
      <p className="sr-only" aria-live="polite">
        {cur.said}
      </p>
    </div>
  );
}

/** Estado de hábito novo: as duas primeiras semanas em 2 linhas de 7, em vez de um mapa quase vazio. */
export function FreshDays({ days, today, startDate, flexible, color }: { days: HistoryDay[]; today: string; startDate: string; flexible: boolean; color: string }) {
  const cells = firstDays(days, startDate, today, flexible);
  const done = cells.filter((d) => d.kind === 'done').length;
  const wrap = useRef<HTMLDivElement>(null);
  const cur = useGridCursor(2, 7, (r, c) => cells[r * 7 + c]!.label, () => {
    const i = Math.max(0, cells.findIndex((d) => d.today));
    return { r: Math.floor(i / 7), c: i % 7 };
  }, wrap);
  const active = cur.at ? cells[cur.at.r * 7 + cur.at.c] : null;
  const text = newHabitText(startDate, today, done);
  return (
    <div className="hb-fresh" style={{ ['--h' as string]: color } as CSSProperties} ref={wrap}>
      <div className="hb-fresh-text">
        <b>Primeiras duas semanas</b>
        <span>{text}</span>
      </div>
      <div
        className="hb-fresh-grid"
        role="group"
        aria-roledescription="primeiros dias"
        aria-label={`Primeiras duas semanas: ${done} de 14 dias feitos. Use as setas para percorrer.`}
        onMouseLeave={cur.leave}
        {...cur.grid}
      >
        {[0, 1].map((r) => (
          <div key={r} className="hb-fresh-row" role="presentation">
            <span className="hb-fresh-label" aria-hidden>
              {r + 1}ª sem.
            </span>
            {cells.slice(r * 7, r * 7 + 7).map((d, c) => (
              <span key={d.date} className="hb-fresh-cell" aria-hidden onMouseEnter={() => cur.hover(r, c)}>
                <i data-r={r} data-c={c} className={`hd k-${d.kind} l${d.level}${d.today ? ' today' : ''}${cur.at?.r === r && cur.at?.c === c ? ' on' : ''}`} />
                <small>{WEEKDAY_INITIALS[weekdayOf(d.date)]}</small>
              </span>
            ))}
          </div>
        ))}
      </div>
      <Readout>{active ? active.label : ' '}</Readout>
      <p className="sr-only" aria-live="polite">
        {cur.said}
      </p>
    </div>
  );
}

/** Faixa de 7 pontos (seg → dom) com a semana atual do hábito. */
export function WeekDots({ days, today, startDate, flexible }: { days: HistoryDay[]; today: string; startDate: string; flexible: boolean }) {
  const strip: HeatDay[] = weekStrip(days, today, startDate, flexible);
  return (
    <ol className="hb-dots" aria-label="Esta semana, de segunda a domingo">
      {strip.map((d) => (
        <li key={d.date} className={`k-${d.kind}${d.today ? ' today' : ''}`}>
          <span aria-hidden>{WEEKDAY_INITIALS[weekdayOf(d.date)]}</span>
          <i aria-hidden />
          <span className="sr-only">{d.label}</span>
        </li>
      ))}
    </ol>
  );
}
