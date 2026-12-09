/**
 * Cálculos puros da Rotina/Agenda (etapa 2 da reformulação "Vidro calmo").
 * Especificação: docs/design/reformulacao-visual.md §10. Testes: routine-calc.test.ts.
 */
import { addDays, addMonths, brDate, longDate, monthName, shortDate, toMinutes, weekdayOf, WEEKDAYS_LONG } from './format';

export type RoutineView = 'day' | 'week' | 'month';

/** Altura de uma hora na grade, em px. */
export const HOUR = 52;
/** Duração assumida para um item sem hora de fim, e altura mínima de um bloco (min). */
const DEFAULT_MIN = 30;
const MIN_BLOCK = 20;

interface TimedLike {
  startTime: string | null;
  endTime: string | null;
  allDay?: boolean;
}

/** Início e fim em minutos de um item com horário (fim ausente = +30 min; fim antes do início = +30 min). */
export function span(o: TimedLike): { s: number; e: number } | null {
  if (o.allDay || !o.startTime) return null;
  const s = toMinutes(o.startTime);
  if (!Number.isFinite(s)) return null;
  const end = o.endTime ? toMinutes(o.endTime) : NaN;
  const e = Number.isFinite(end) && end > s ? end : s + DEFAULT_MIN;
  return { s, e };
}

export interface Placed<T> {
  o: T;
  top: number;
  height: number;
  col: number;
  cols: number;
}

/** Distribui itens sobrepostos em colunas (como o Calendário). Itens de dia inteiro ou sem horário ficam de fora. */
export function layoutDay<T extends TimedLike>(occ: T[], hourPx = HOUR): Placed<T>[] {
  const timed = occ
    .map((o) => ({ o, sp: span(o) }))
    .filter((x): x is { o: T; sp: { s: number; e: number } } => x.sp !== null)
    .map(({ o, sp }) => ({ o, s: sp.s, e: Math.max(sp.e, sp.s + MIN_BLOCK) }))
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const out: Placed<T>[] = [];
  let cluster: typeof timed = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols: number[] = [];
    const placed = cluster.map((x) => {
      let c = cols.findIndex((end) => end <= x.s);
      if (c === -1) {
        c = cols.length;
        cols.push(x.e);
      } else cols[c] = x.e;
      return { x, c };
    });
    for (const { x, c } of placed) out.push({ o: x.o, top: (x.s / 60) * hourPx, height: ((x.e - x.s) / 60) * hourPx, col: c, cols: cols.length });
    cluster = [];
  };
  for (const t of timed) {
    if (t.s >= clusterEnd && cluster.length) flush();
    cluster.push(t);
    clusterEnd = Math.max(clusterEnd, t.e);
  }
  if (cluster.length) flush();
  return out;
}

export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Horário (em meia hora) do ponto clicado na coluna: 0 px = 00:00; limitado a 00:00–23:30. */
export function timeAtOffset(y: number, hourPx = HOUR): string {
  const half = Math.floor((y / hourPx) * 2);
  const clamped = Math.min(47, Math.max(0, Number.isFinite(half) ? half : 0));
  return hhmm(clamped * 30);
}

// ------------------------------------------------------------------ resumo da semana

interface SummaryOcc extends TimedLike {
  kind: string;
  habitId?: string | null;
  completed?: boolean;
}

/**
 * Resumo do período: itens, minutos planejados (só itens com horário) e conclusão.
 * "Concluíveis" segue a regra do Índice do dia: tudo que não é "evento" nem ocorrência de hábito.
 */
export function periodSummary(days: { occurrences: SummaryOcc[] }[]) {
  const all = days.flatMap((d) => d.occurrences);
  const planned = all.reduce((acc, o) => {
    const sp = span(o);
    return acc + (sp ? sp.e - sp.s : 0);
  }, 0);
  const completable = all.filter((o) => o.kind !== 'event' && !o.habitId);
  const done = completable.filter((o) => o.completed).length;
  return {
    items: all.length,
    plannedMinutes: planned,
    completable: completable.length,
    done,
    percent: completable.length ? Math.round((done / completable.length) * 100) : 0,
  };
}

// ------------------------------------------------------------------ status ao vivo

interface LiveOcc extends TimedLike {
  title: string;
  completed?: boolean;
}

/** `endsAt` (HH:MM) é o fim desenhado na grade: o `endTime` ou, sem fim, início + 30 min (BUG-QA-M1). */
export type LiveStatus<T> = { state: 'now'; occ: T; endsIn: number; endsAt: string } | { state: 'next'; occ: T; startsIn: number } | { state: 'free' };

/**
 * Item acontecendo agora (início ≤ agora < fim) ou o próximo de hoje. Itens concluídos e de dia inteiro
 * ficam de fora. Se dois acontecem agora, vale o que começou por último.
 */
export function liveStatus<T extends LiveOcc>(today: T[], nowMin: number): LiveStatus<T> {
  const timed = today
    .filter((o) => !o.completed)
    .map((o) => ({ o, sp: span(o) }))
    .filter((x): x is { o: T; sp: { s: number; e: number } } => x.sp !== null);
  const now = timed.filter((x) => x.sp.s <= nowMin && nowMin < x.sp.e).sort((a, b) => b.sp.s - a.sp.s)[0];
  if (now) return { state: 'now', occ: now.o, endsIn: now.sp.e - nowMin, endsAt: hhmm(now.sp.e % (24 * 60)) };
  const next = timed.filter((x) => x.sp.s > nowMin).sort((a, b) => a.sp.s - b.sp.s)[0];
  if (next) return { state: 'next', occ: next.o, startsIn: next.sp.s - nowMin };
  return { state: 'free' };
}

/**
 * Milissegundos até a próxima virada de minuto do relógio (+20 ms de folga para cair depois dela).
 * O relógio da pílula ao vivo e da linha do agora se alinha a isso, em vez de contar 60 s desde a abertura.
 */
export function msToNextMinute(now: Date): number {
  const into = now.getSeconds() * 1000 + now.getMilliseconds();
  const ms = 60_000 - (Number.isFinite(into) ? Math.min(59_999, Math.max(0, into)) : 0);
  return ms + 20;
}

// ------------------------------------------------------------------ recorrência

const WD_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const listPt = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);

/** Frase curta da repetição, para conferir antes de salvar. Dias em ordem seg→dom. */
export function recurrenceSummary(r: { repeat: 'none' | 'daily' | 'weekly' | 'monthly'; byWeekday?: number[]; until?: string; date: string }): string {
  if (r.repeat === 'none') return 'Não se repete';
  let base: string;
  if (r.repeat === 'daily') base = 'Todos os dias';
  else if (r.repeat === 'monthly') base = `Todo mês no dia ${Number(r.date.slice(8, 10))}`;
  else {
    const days = [...new Set(r.byWeekday ?? [])].filter((d) => d >= 0 && d <= 6).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const key = days.join(',');
    if (days.length === 0) base = 'Toda semana (escolha os dias)';
    else if (days.length === 7) base = 'Todos os dias';
    else if (key === '1,2,3,4,5') base = 'De segunda a sexta';
    else if (key === '6,0') base = 'Sábados e domingos';
    else if (days.length === 1) base = `Toda ${WEEKDAYS_LONG[days[0]!]!.replace('-feira', '')}`.replace('Toda sábado', 'Todo sábado').replace('Toda domingo', 'Todo domingo');
    else base = `Toda ${listPt(days.map((d) => WD_SHORT[d]!))}`;
  }
  return r.until ? `${base}, até ${brDate(r.until)}` : base;
}

// ------------------------------------------------------------------ rótulos acessíveis e período

interface LabelOcc extends TimedLike {
  title: string;
  date: string;
  recurring?: boolean;
  completed?: boolean;
  important?: boolean;
}

/** Nome completo de um bloco da agenda para leitor de tela. */
export function occurrenceLabel(o: LabelOcc, kindLabel: string): string {
  const when = o.allDay || !o.startTime ? 'dia inteiro' : o.endTime ? `das ${o.startTime} às ${o.endTime}` : `às ${o.startTime}`;
  return [o.title, longDate(o.date), when, kindLabel, o.recurring && 'repete', o.important && 'importante', o.completed && 'concluído'].filter(Boolean).join(', ');
}

export const weekStartOf = (d: string) => addDays(d, -((weekdayOf(d) + 6) % 7));

/** Título do período mostrado ("dezembro de 2026", "30 nov – 6 dez" quando a semana cruza meses, "qui, 4 dez"). */
export function periodTitle(view: RoutineView, cursor: string): string {
  if (view === 'month') return monthName(cursor.slice(0, 7));
  if (view === 'day') return shortDate(cursor);
  const ws = weekStartOf(cursor);
  const we = addDays(ws, 6);
  return ws.slice(0, 7) === we.slice(0, 7) ? monthName(ws.slice(0, 7)) : `${shortDate(ws)} – ${shortDate(we)}`;
}

/** Texto do aria-live ao trocar de período ou de visualização. */
export function periodAnnouncement(view: RoutineView, cursor: string, items: number | null): string {
  const ws = weekStartOf(cursor);
  const what = view === 'month' ? monthName(cursor.slice(0, 7)) : view === 'week' ? `semana de ${shortDate(ws)} a ${shortDate(addDays(ws, 6))}` : longDate(cursor);
  if (items === null) return `Carregando ${what}`;
  return `${what[0]!.toUpperCase()}${what.slice(1)}: ${items === 0 ? 'nenhum item' : items === 1 ? '1 item' : `${items} itens`}`;
}

/** Próxima data do cursor ao avançar/voltar na visualização. */
export const stepCursor = (view: RoutineView, cursor: string, dir: 1 | -1) =>
  view === 'day' ? addDays(cursor, dir) : view === 'week' ? addDays(cursor, 7 * dir) : addMonths(cursor, dir);

// ------------------------------------------------------------------ navegação por teclado na grade

export type GridKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

/**
 * Foco itinerante entre blocos: ↑/↓ item anterior/seguinte do mesmo dia; ←/→ dia vizinho com itens,
 * no bloco de início mais próximo; Home/End primeiro/último do dia. `starts[d]` = inícios (min) do dia d, em ordem.
 * Devolve null quando não há para onde ir.
 */
export function gridNeighbor(starts: number[][], day: number, idx: number, key: GridKey): { day: number; idx: number } | null {
  const col = starts[day];
  if (!col || !col.length) return null;
  if (key === 'ArrowUp') return idx > 0 ? { day, idx: idx - 1 } : null;
  if (key === 'ArrowDown') return idx < col.length - 1 ? { day, idx: idx + 1 } : null;
  if (key === 'Home') return { day, idx: 0 };
  if (key === 'End') return { day, idx: col.length - 1 };
  const dir = key === 'ArrowRight' ? 1 : -1;
  const at = col[Math.min(idx, col.length - 1)]!;
  for (let d = day + dir; d >= 0 && d < starts.length; d += dir) {
    const c = starts[d]!;
    if (!c.length) continue;
    let best = 0;
    for (let i = 1; i < c.length; i++) if (Math.abs(c[i]! - at) < Math.abs(c[best]! - at)) best = i;
    return { day: d, idx: best };
  }
  return null;
}

// ------------------------------------------------------------------ plano de estudos

export interface PlanSessionLike {
  date: string;
  startTime: string | null;
  completed: boolean;
}

/**
 * Sessões de um plano separadas para a folha do plano: atrasadas (antes de hoje e não feitas, mais antiga primeiro),
 * próximas (hoje em diante e não feitas) e feitas (mais recente primeiro).
 */
export function planSessionGroups<T extends PlanSessionLike>(sessions: T[], today: string) {
  const byTime = (a: T, b: T) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? '');
  const sorted = [...sessions].sort(byTime);
  return {
    late: sorted.filter((s) => !s.completed && s.date < today),
    upcoming: sorted.filter((s) => !s.completed && s.date >= today),
    done: sorted.filter((s) => s.completed).reverse(),
  };
}

/** Texto do andamento: "3 de 40 sessões · 8%". */
export function planProgressText(done: number, total: number): string {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return `${done} de ${total} ${total === 1 ? 'sessão' : 'sessões'} · ${pct}%`;
}
