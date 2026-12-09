import { CalendarPlus, CalendarRange, ChevronLeft, ChevronRight, Repeat, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { Occurrence, Plan, Week } from '../api/types';
import { EventSheet, type EventDraft } from '../components/EventSheet';
import { KIND_LABEL, eventColor, tile } from '../components/icons';
import { LivePill, PageHeader } from '../components/PageHeader';
import { PlanSheet } from '../components/PlanSheet';
import { StudyPlanSheet } from '../components/StudyPlanSheet';
import { Bar, Empty, Segmented, Sheet, Skeleton } from '../components/ui';
import { WEEKDAYS_SHORT, addDays, countdown, duration, plural, shortDate, startOfWeek, weekdayOf } from '../lib/format';
import {
  HOUR,
  gridNeighbor,
  layoutDay,
  liveStatus,
  msToNextMinute,
  occurrenceLabel,
  periodAnnouncement,
  periodSummary,
  periodTitle,
  stepCursor,
  timeAtOffset,
  type GridKey,
  type RoutineView,
} from '../lib/routine-calc';

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const clockMin = () => {
  const n = new Date();
  return n.getHours() * 60 + n.getMinutes();
};

/**
 * Minutos desde 00:00 (linha do agora e pílula ao vivo), alinhados à virada do minuto do relógio: antes o
 * intervalo de 60 s contava desde a abertura da página e a troca "agora" → "próximo" atrasava até ~1 min.
 * Ao voltar para a aba (os timers dormem em segundo plano), recalcula na hora.
 */
function useNowMin() {
  const [now, setNow] = useState(clockMin);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(t);
      setNow(clockMin());
      t = setTimeout(tick, msToNextMinute(new Date()));
    };
    t = setTimeout(tick, msToNextMinute(new Date()));
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}

export function RoutinePage() {
  // no celular a semana fica estreita demais: abre no dia
  const [view, setView] = useState<RoutineView>(() => (matchMedia('(max-width: 720px)').matches ? 'day' : 'week'));
  const [cursor, setCursor] = useState(todayLocal());
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const nowMin = useNowMin();

  const monthStart = `${cursor.slice(0, 7)}-01`;
  const gridStart = startOfWeek(monthStart);
  const gridEnd = addDays(gridStart, 41);

  const week = useApi<Week>(view !== 'month' ? `/routine/week?date=${cursor}` : null);
  const month = useApi<Occurrence[]>(view === 'month' ? `/routine/range?from=${gridStart}&to=${gridEnd}` : null);
  // Semana de hoje para a pílula ao vivo (mesma chave da semana visível quando o cursor está em hoje).
  const thisWeek = useApi<Week>(`/routine/week?date=${todayLocal()}`, { refetchInterval: 60_000 });
  const plans = useApi<Plan[]>('/routine/plans');
  const today = thisWeek.data?.today ?? week.data?.today ?? todayLocal();

  const days = week.data?.days ?? [];
  const visibleDays = view === 'day' ? days.filter((d) => d.date === cursor) : days;
  const monthDays = useMemo(() => {
    const key = cursor.slice(0, 7);
    return [{ occurrences: (month.data ?? []).filter((o) => o.date.slice(0, 7) === key) }];
  }, [month.data, cursor]);
  const active = view === 'month' ? month : week;
  const summary = active.data ? periodSummary(view === 'month' ? monthDays : visibleDays) : null;

  const todayOcc = thisWeek.data?.days.find((d) => d.date === today)?.occurrences ?? [];
  const live = liveStatus(todayOcc, nowMin);

  // Anuncia o período (e quantos itens ele tem) quando a visualização ou o cursor mudam.
  const [said, setSaid] = useState('');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaid(periodAnnouncement(view, cursor, summary ? summary.items : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cursor, summary?.items]);

  const pickDay = (d: string) => {
    setCursor(d);
    setView('day');
  };

  return (
    <main className="page routine">
      <PageHeader
        title="Rotina"
        sub={<span className="cap">{periodTitle(view, cursor)}</span>}
        status={
          !thisWeek.data ? null : live.state === 'now' ? (
            <LivePill live>
              Agora: <b>{live.occ.title}</b> · até <span className="num">{live.endsAt}</span>
            </LivePill>
          ) : live.state === 'next' ? (
            <LivePill>
              <b className="num">{live.occ.startTime}</b> {live.occ.title} · <span className="num">{countdown(live.startsIn)}</span>
            </LivePill>
          ) : (
            <LivePill>{todayOcc.length ? 'Nada mais hoje' : 'Dia livre hoje'}</LivePill>
          )
        }
        actions={
          <>
            <button className="btn glass" onClick={() => setPlanOpen(true)}>
              <CalendarRange size={16} /> Plano de estudos
            </button>
            <button className="btn primary" onClick={() => setDraft({ date: view === 'day' ? cursor : today })}>
              <CalendarPlus size={16} /> Novo evento
            </button>
          </>
        }
      />

      <div className="rt-toolbar">
        <Segmented<RoutineView>
          label="Visualização"
          value={view}
          onChange={setView}
          options={[
            { value: 'day', label: 'Dia' },
            { value: 'week', label: 'Semana' },
            { value: 'month', label: 'Mês' },
          ]}
        />
        <div className="rt-nav" role="group" aria-label="Navegar no calendário">
          <button className="icon-btn glass" onClick={() => setCursor((c) => stepCursor(view, c, -1))} aria-label={view === 'day' ? 'Dia anterior' : view === 'week' ? 'Semana anterior' : 'Mês anterior'}>
            <ChevronLeft size={18} />
          </button>
          <button className="btn glass sm" onClick={() => setCursor(todayLocal())} aria-label="Ir para hoje">
            Hoje
          </button>
          <button className="icon-btn glass" onClick={() => setCursor((c) => stepCursor(view, c, 1))} aria-label={view === 'day' ? 'Próximo dia' : view === 'week' ? 'Próxima semana' : 'Próximo mês'}>
            <ChevronRight size={18} />
          </button>
        </div>
        {summary && (
          <div className="rt-summary">
            <span>
              <b className="num">{summary.items}</b> {summary.items === 1 ? 'item' : 'itens'}
            </span>
            <span>
              <b className="num">{duration(summary.plannedMinutes)}</b> planejadas
            </span>
            {summary.completable > 0 && (
              <span className="rt-done">
                <b className="num">
                  {summary.done}/{summary.completable}
                </b>{' '}
                concluídos
                <Bar value={summary.percent} color="var(--c-routine)" />
              </span>
            )}
          </div>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>

      {view === 'day' && week.data && <WeekStrip days={days} cursor={cursor} today={today} onPick={setCursor} />}

      {active.isError ? (
        <section className="card rt-error" role="alert">
          <TriangleAlert size={18} aria-hidden />
          <span className="grow">Não deu para carregar a agenda agora.</span>
          <button className="btn sm" onClick={() => void active.refetch()}>
            Tentar de novo
          </button>
        </section>
      ) : !active.data ? (
        <section className="card rt-loading" aria-busy="true" aria-label="Carregando a agenda">
          <Skeleton h={36} r={12} />
          <Skeleton h={view === 'month' ? 420 : 360} r={14} />
        </section>
      ) : view === 'month' ? (
        <MonthGrid start={gridStart} monthKey={cursor.slice(0, 7)} today={today} occurrences={month.data ?? []} onPickDay={pickDay} onOpen={(o) => setDraft({ occurrence: o })} />
      ) : (
        <TimeGrid
          days={visibleDays}
          today={today}
          nowMin={nowMin}
          view={view}
          onCreate={(date, startTime) => setDraft({ date, startTime })}
          onOpen={(o) => setDraft({ occurrence: o })}
          onPickDay={pickDay}
        />
      )}

      <PlansSection plans={plans.data} error={plans.isError} onRetry={() => void plans.refetch()} onNew={() => setPlanOpen(true)} today={today} />

      {draft && <EventSheet draft={draft} onClose={() => setDraft(null)} />}
      {planOpen && <StudyPlanSheet onClose={() => setPlanOpen(false)} defaultStart={today} />}
    </main>
  );
}

// --------------------------------------------------------------------- faixa da semana (visão Dia)

function WeekStrip({ days, cursor, today, onPick }: { days: Week['days']; cursor: string; today: string; onPick: (d: string) => void }) {
  return (
    <nav className="rt-strip" aria-label="Dias desta semana">
      {days.map((d) => {
        const n = d.occurrences.length;
        return (
          <button
            key={d.date}
            className={`rt-strip-day${d.date === cursor ? ' on' : ''}${d.date === today ? ' today' : ''}`}
            aria-pressed={d.date === cursor}
            aria-label={`${shortDate(d.date)}${d.date === today ? ', hoje' : ''}, ${n === 0 ? 'nenhum item' : plural(n, 'item', 'itens')}`}
            onClick={() => onPick(d.date)}
          >
            <span className="wd" aria-hidden>
              {WEEKDAYS_SHORT[weekdayOf(d.date)]}
            </span>
            <span className="dn num" aria-hidden>
              {Number(d.date.slice(8))}
            </span>
            <i className={n ? 'has' : ''} aria-hidden />
          </button>
        );
      })}
    </nav>
  );
}

// --------------------------------------------------------------------- grade de horários

function TimeGrid({
  days,
  today,
  nowMin,
  view,
  onCreate,
  onOpen,
  onPickDay,
}: {
  days: Week['days'];
  today: string;
  nowMin: number;
  view: RoutineView;
  onCreate: (date: string, time: string) => void;
  onOpen: (o: Occurrence) => void;
  onPickDay: (d: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const showsToday = days.some((d) => d.date === today);
  useEffect(() => {
    // como no Calendário: se hoje está visível, centraliza perto da hora atual; senão abre às 7h
    if (!scroller.current) return;
    scroller.current.scrollTop = showsToday ? Math.max(0, (clockMin() / 60) * HOUR - HOUR * 2) : HOUR * 6.6;
  }, [showsToday, days.length]);
  const layouts = useMemo(() => days.map((d) => layoutDay(d.occurrences)), [days]);
  const starts = useMemo(() => layouts.map((l) => l.map((p) => p.top)), [layouts]);
  const hasAllDay = days.some((d) => d.occurrences.some((o) => o.allDay));
  const empty = days.every((d) => d.occurrences.length === 0);

  // Foco itinerante: só um bloco da grade fica no Tab; as setas andam entre eles.
  const firstFocus = () => {
    const t = days.findIndex((d) => d.date === today);
    const order = t >= 0 ? [t, ...days.keys()] : [...days.keys()];
    const d = order.find((i) => layouts[i]!.length > 0);
    return d === undefined ? null : { day: d, idx: 0 };
  };
  const [cur, setCur] = useState<{ day: number; idx: number } | null>(null);
  const focusKey = cur && layouts[cur.day]?.[cur.idx] ? cur : firstFocus();
  const onGridKey = (e: KeyboardEvent<HTMLButtonElement>, day: number, idx: number) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const next = gridNeighbor(starts, day, idx, e.key as GridKey);
    e.preventDefault();
    if (!next) return;
    setCur(next);
    gridRef.current?.querySelector<HTMLElement>(`[data-d="${next.day}"][data-i="${next.idx}"]`)?.focus();
  };

  return (
    <section className={`card flush cal${view === 'day' ? ' is-day' : ''}`} style={{ ['--cols' as string]: days.length || 7 }} aria-label={view === 'day' ? 'Agenda do dia' : 'Agenda da semana'}>
      <div className="cal-head">
        <div className="gutter" />
        {days.map((d) => {
          const isToday = d.date === today;
          return (
            <button key={d.date} className={`cal-day-head${isToday ? ' today' : ''}`} onClick={() => onPickDay(d.date)} aria-label={`Abrir ${shortDate(d.date)}${isToday ? ', hoje' : ''} na visão Dia`}>
              <span className="wd" aria-hidden>
                {WEEKDAYS_SHORT[weekdayOf(d.date)]}
              </span>
              <span className="dn num" aria-hidden>
                {Number(d.date.slice(8))}
              </span>
            </button>
          );
        })}
      </div>
      {hasAllDay && (
        <div className="cal-allday">
          <div className="gutter caption tertiary">dia todo</div>
          {days.map((d) => (
            <div key={d.date} className="allday-cell">
              {d.occurrences
                .filter((o) => o.allDay)
                .map((o) => (
                  <button
                    key={o.eventId + o.date}
                    className={`allday-chip${o.completed ? ' done' : ''}`}
                    style={{ ['--ev' as string]: eventColor(o) }}
                    onClick={() => onOpen(o)}
                    aria-label={occurrenceLabel(o, KIND_LABEL[o.kind])}
                  >
                    {o.title}
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
      <p id="cal-help" className="sr-only">
        Use as setas para ir de um compromisso a outro e Enter para abrir. Para criar, use Novo evento.
      </p>
      <div className="cal-body" ref={scroller}>
        <div className="cal-grid" ref={gridRef} style={{ height: HOUR * 24 }} aria-describedby="cal-help">
          <div className="gutter hours" aria-hidden>
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} style={{ top: h * HOUR }} className="num">
                {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
              </span>
            ))}
          </div>
          {days.map((d, i) => (
            <div
              key={d.date}
              className={`cal-col${d.date === today ? ' today' : ''}`}
              onDoubleClick={(e) => onCreate(d.date, timeAtOffset(e.clientY - (e.currentTarget as HTMLElement).getBoundingClientRect().top))}
              title="Clique duas vezes para criar um evento"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <i key={h} className="hour-line" style={{ top: h * HOUR }} />
              ))}
              {layouts[i]!.map(({ o, top, height, col, cols }, idx) => (
                <button
                  key={o.eventId + o.date}
                  data-d={i}
                  data-i={idx}
                  tabIndex={focusKey && focusKey.day === i && focusKey.idx === idx ? 0 : -1}
                  className={`cal-event${o.completed ? ' done' : ''}${height < 34 ? ' tight' : height < 66 ? ' short' : ''}`}
                  style={{
                    top,
                    height: height - 2,
                    left: `calc(${(col / cols) * 100}% + 2px)`,
                    width: `calc(${100 / cols}% - 4px)`,
                    ['--ev' as string]: eventColor(o),
                    animationDelay: `${Math.min(idx, 8) * 30}ms`,
                  }}
                  aria-label={occurrenceLabel(o, KIND_LABEL[o.kind])}
                  onFocus={() => setCur({ day: i, idx })}
                  onKeyDown={(e) => onGridKey(e, i, idx)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpen(o);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <span className="ev-title" aria-hidden>
                    {o.recurring && <Repeat size={10} />} {o.title}
                  </span>
                  {height >= 34 && (
                    <span className="ev-time num" aria-hidden>
                      {o.startTime}
                      {o.endTime && `–${o.endTime}`}
                    </span>
                  )}
                </button>
              ))}
              {d.date === today && (
                <div className="now-line" style={{ top: (nowMin / 60) * HOUR }} aria-hidden>
                  <i />
                </div>
              )}
            </div>
          ))}
        </div>
        {empty && (
          <p className="cal-empty">
            {view === 'day' ? 'Dia livre.' : 'Semana livre.'} Clique duas vezes num horário ou use <b>Novo evento</b>.
          </p>
        )}
      </div>
    </section>
  );
}

// --------------------------------------------------------------------- mês

function MonthGrid({
  start,
  monthKey,
  today,
  occurrences,
  onPickDay,
  onOpen,
}: {
  start: string;
  monthKey: string;
  today: string;
  occurrences: Occurrence[];
  onPickDay: (d: string) => void;
  onOpen: (o: Occurrence) => void;
}) {
  const byDate = useMemo(() => {
    const m = new Map<string, Occurrence[]>();
    for (const o of occurrences) {
      const list = m.get(o.date);
      if (list) list.push(o); // push em vez de [...lista, o]: evita recopiar a lista do dia a cada item
      else m.set(o.date, [o]);
    }
    return m;
  }, [occurrences]);
  return (
    <section className="card flush month" aria-label="Agenda do mês">
      <div className="month-head" aria-hidden>
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <span key={d}>{WEEKDAYS_SHORT[d]}</span>
        ))}
      </div>
      <div className="month-grid">
        {Array.from({ length: 42 }, (_, i) => {
          const d = addDays(start, i);
          const list = byDate.get(d) ?? [];
          const out = d.slice(0, 7) !== monthKey;
          return (
            <div key={d} className={`month-cell${out ? ' out' : ''}${d === today ? ' today' : ''}`}>
              <button className="mday num" onClick={() => onPickDay(d)} aria-label={`Abrir ${shortDate(d)}${d === today ? ', hoje' : ''}, ${list.length === 0 ? 'nenhum item' : plural(list.length, 'item', 'itens')}`}>
                {Number(d.slice(8))}
              </button>
              {list.slice(0, 3).map((o) => (
                <button key={o.eventId + o.date} className={`month-ev${o.completed ? ' done' : ''}`} style={{ ['--ev' as string]: eventColor(o) }} onClick={() => onOpen(o)} aria-label={occurrenceLabel(o, KIND_LABEL[o.kind])}>
                  <i aria-hidden />
                  <span aria-hidden>
                    {o.startTime && <b className="num">{o.startTime}</b>} {o.title}
                  </span>
                </button>
              ))}
              {list.length > 3 && (
                <button className="month-more" onClick={() => onPickDay(d)} aria-label={`Mais ${list.length - 3} em ${shortDate(d)}`}>
                  +{list.length - 3}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// --------------------------------------------------------------------- planos

function PlansSection({ plans, error, onRetry, onNew, today }: { plans: Plan[] | undefined; error: boolean; onRetry: () => void; onNew: () => void; today: string }) {
  const [confirming, setConfirming] = useState<Plan | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = plans?.find((p) => p.id === openId);
  const del = useAction((id: string) => api(`/routine/plans/${id}`, { method: 'DELETE' }), { success: 'Plano excluído', onSuccess: () => setConfirming(null) });
  return (
    <>
      <div className="section-title">
        <h2>Planos de estudo</h2>
        <button className="btn plain sm" onClick={onNew}>
          Novo plano
        </button>
      </div>
      {error ? (
        <div className="card rt-error" role="alert">
          <TriangleAlert size={18} aria-hidden />
          <span className="grow">Não deu para carregar os planos.</span>
          <button className="btn sm" onClick={onRetry}>
            Tentar de novo
          </button>
        </div>
      ) : !plans ? (
        <div className="card" aria-busy="true" aria-label="Carregando planos">
          <Skeleton h={56} r={12} />
        </div>
      ) : plans.length === 0 ? (
        <div className="card">
          <Empty icon={<CalendarRange size={24} />} title="Nenhum plano ainda" action={<button className="btn tinted sm" onClick={onNew}>Criar um plano</button>}>
            Um plano distribui os tópicos de um roteiro em sessões na sua agenda por dias, semanas ou meses. Crie aqui ou peça ao assistente.
          </Empty>
        </div>
      ) : (
        <div className="list">
          {plans.map((p) => (
            <div key={p.id} className="row plan-row">
              <span className="icon-tile" style={tile('var(--c-recurring-ring)')}>
                <CalendarRange size={16} />
              </span>
              <button type="button" className="grow plan-open" onClick={() => setOpenId(p.id)} aria-label={`Abrir plano ${p.title}: sessões e andamento`}>
                <div className="spread">
                  <span className="title">{p.title}</span>
                  <span className="trail num">
                    {p.stats.completedSessions}/{p.stats.totalSessions} · {p.stats.progress}%
                  </span>
                </div>
                <Bar value={p.stats.progress} color="var(--c-recurring-ring)" />
                <span className="meta">
                  {shortDate(p.startDate)} – {shortDate(p.endDate)}
                  {p.source === 'ai' && ' · criado pelo assistente'}
                  {p.stats.nextSession && ` · próxima: ${shortDate(p.stats.nextSession.date)}, ${p.stats.nextSession.title}`}
                </span>
              </button>
              <button className="icon-btn ghost sm" aria-label={`Excluir plano ${p.title}`} onClick={() => setConfirming(p)}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      {opened && (
        <PlanSheet
          planId={opened.id}
          today={today}
          onClose={() => setOpenId(null)}
          onDelete={() => {
            setOpenId(null);
            setConfirming(opened);
          }}
        />
      )}
      {confirming && (
        <Sheet
          title="Excluir plano"
          onClose={() => setConfirming(null)}
          dismissible={!del.isPending}
          footer={
            <>
              <button className="btn" onClick={() => setConfirming(null)} disabled={del.isPending}>
                Cancelar
              </button>
              <button className="btn destructive" onClick={() => del.mutate(confirming.id)} disabled={del.isPending}>
                {del.isPending ? <span className="spinner" /> : 'Excluir plano e sessões'}
              </button>
            </>
          }
        >
          <p>
            <b>{confirming.title}</b> e as {plural(confirming.stats.totalSessions, 'sessão', 'sessões')} dele saem da sua agenda, inclusive as já concluídas. Isso
            não pode ser desfeito.
          </p>
        </Sheet>
      )}
    </>
  );
}
