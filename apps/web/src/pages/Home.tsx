import { ArrowUpRight, CalendarCheck, CalendarClock, CalendarRange, ChartColumn, ChartPie, Check as CheckIcon, ChevronRight, Flame, LayoutGrid, LockKeyhole, RotateCcw, Sparkle, Sparkles, TriangleAlert, Wallet, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { Dashboard, MonthReport, Occurrence, User } from '../api/types';
import { DayGauge, MonthBars, RhythmHeatmap, SpendDonut, type MonthPoint, type Slice } from '../components/home/charts';
import { CountUp, Equalizer, KpiTile, MiniBars, Sparkline, TileRing } from '../components/home/kpi';
import { HomeGrid } from '../components/HomeGrid';
import { HabitIcon, HabitsIcon, KIND_LABEL, eventColor, tile } from '../components/icons';
import { LivePill, PageHeader } from '../components/PageHeader';
import { Rings } from '../components/Rings';
import { StudyQuizSheet } from '../components/StudyQuizSheet';
import { Bar, Check, Empty, MiniRing, Skeleton } from '../components/ui';
import { countdown, duration, longDate, money, monthName, moneyRound, relativeDay, shortDate, toMinutes } from '../lib/format';
import {
  countDelta,
  dayIndex,
  expenseDelta,
  habitsWeek,
  heatGrid,
  heatRange,
  netDelta,
  paceDelta,
  pct,
  perDayCounts,
  previousMonth,
  topSlices,
  habitsPace,
} from '../lib/home-calc';
import { NEW_WIDGETS_V2, showWidget } from '../lib/home-widgets';
import { canQuiz } from '../lib/study-quiz';
import { useFlag } from '../lib/useAppInfo';
import { useHomeLayout } from '../lib/useHomeLayout';

/** Semanas cobertas pelo mapa de calor "Ritmo da agenda". */
const HEAT_WEEKS = 4;
/** Convite dos widgets novos já respondido neste aparelho (adicionou ou dispensou). */
const NEW_WIDGETS_KEY = 'plan.home.novos-widgets-v2';

export function HomePage() {
  const { data: d, isLoading } = useApi<Dashboard>('/dashboard', { refetchInterval: 60_000 });
  const me = useApi<User>('/auth/me');
  // Flag inicio_layout_personalizavel (ADR 0005): desligada → layout padrão, ignorando o salvo na conta.
  const layoutFlag = useFlag('inicio_layout_personalizavel');
  // Espera a conta para não piscar o layout padrão antes do salvo.
  if (isLoading || !d || me.isLoading) return <HomeSkeleton />;
  return <HomeContent d={d} homeLayout={layoutFlag === false ? null : (me.data?.homeLayout ?? null)} />;
}

function HomeContent({ d, homeLayout }: { d: Dashboard; homeLayout: string | null }) {
  const layoutFlag = useFlag('inicio_layout_personalizavel');
  const { items, commit, reset, flush } = useHomeLayout(homeLayout);
  const [editing, setEditing] = useState(false);
  const [newAnswered, setNewAnswered] = useState(() => readFlag(NEW_WIDGETS_KEY));
  // Sessão de estudo de hoje aberta nas perguntas da IA.
  const [quizFor, setQuizFor] = useState<Occurrence | null>(null);
  const aiOn = useFlag('assistente_ia');
  const finishEditing = () => {
    setEditing(false);
    void flush();
  };

  const today = d.now.date;
  const heatSpan = heatRange(today, HEAT_WEEKS);
  const range = useApi<Occurrence[]>(`/routine/range?from=${heatSpan.from}&to=${heatSpan.to}`);
  const cashflow = useApi<MonthPoint[]>('/finance/reports/cashflow?months=12');
  const monthRep = useApi<MonthReport>('/finance/reports/month');

  const completeOcc = useAction((o: Occurrence) =>
    api(`/routine/events/${o.eventId}/occurrences/${o.date}/complete`, { method: o.completed ? 'DELETE' : 'POST' }),
  );
  const checkHabit = useAction(({ id, done, date }: { id: string; done: boolean; date: string }) =>
    api(`/habits/${id}/checkins/${date}`, { method: done ? 'DELETE' : 'PUT', body: done ? undefined : {} }),
  );

  const firstName = d.user.name.split(' ')[0];
  const nowMin = toMinutes(d.now.time);
  const next = d.routine.next;
  const wp = d.weekProgress;
  const { target: habitsTarget, percent: habitsPct } = habitsWeek(wp.habits);
  const recurringPct = pct(wp.recurring.reduce((a, r) => a + r.done, 0), wp.recurring.reduce((a, r) => a + r.total, 0));

  // ---------------------------------------------------------------- KPIs (dados reais da API; cálculos em lib/home-calc.ts)
  const perDay = range.data ? perDayCounts(range.data, today) : null;
  const todayCount = d.routine.today.length;
  const agendaDelta = countDelta(todayCount, perDay?.[5]);

  const pace = habitsPace(wp.habits, today);
  const habitsDelta = paceDelta(habitsPct, pace, habitsTarget);

  const prevMonth = previousMonth(cashflow.data, d.finance.month.month);
  const netCents = d.finance.month.netCents;
  const expenseCents = d.finance.month.expenseCents;
  const netSeal = netDelta(netCents, prevMonth);
  const expenseSeal = expenseDelta(expenseCents, prevMonth);
  const spent = (monthRep.data?.categories ?? []).filter((c) => c.spentCents > 0);

  // ---------------------------------------------------------------- índice do dia
  const habitsToday = d.habits.items.filter((h) => h.scheduled);
  const { total: dayTotal, done: dayDone, score: dayScore, habitsLeft, tasksLeft } = dayIndex(d.routine.today, d.habits.items);

  // ---------------------------------------------------------------- mapa de calor e donut
  const heat = range.data ? heatGrid(range.data, heatSpan) : null;
  const slices: Slice[] = topSlices(spent.map((c) => ({ label: c.category, cents: c.spentCents })));
  const cashEmpty = !!cashflow.data && cashflow.data.every((m) => !m.incomeCents && !m.expenseCents);

  const missingNew = homeLayout !== null && layoutFlag === true ? NEW_WIDGETS_V2.filter((c) => !items.some((i) => i.code === c)) : [];
  const answerNew = (add: boolean) => {
    if (add) commit(missingNew.reduce((acc, c) => showWidget(acc, c), items));
    writeFlag(NEW_WIDGETS_KEY);
    setNewAnswered(true);
  };

  const live =
    next && next.date === today && next.startTime ? (
      <LivePill live>
        <b className="num">{next.startTime}</b> {next.title} · <span className="num">{countdown(toMinutes(next.startTime) - nowMin)}</span>
      </LivePill>
    ) : habitsToday.length > 0 && habitsLeft > 0 ? (
      <LivePill>
        Hábitos de hoje: <b className="num">{d.habits.done}</b> de <span className="num">{d.habits.total}</span>
      </LivePill>
    ) : (
      <LivePill>Tudo em dia hoje</LivePill>
    );

  // Um card por widget; a letra é a que fica salva na conta (ver lib/home-widgets.ts).
  const widgets: Record<string, ReactNode> = {
    A: (
      <article className="card today-card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-routine)' }}>
              <CalendarCheck size={14} /> Hoje
            </span>
          </h3>
          <Link className="card-link" to="/rotina">
            Semana <ChevronRight size={14} />
          </Link>
        </div>

        {next ? (
          <div className="next-up" style={{ ['--ev' as string]: eventColor(next) }}>
            <h2 className="title1">{next.title}</h2>
            <div className="next-meta">
              <span className="next-label">{next.date === today ? 'A seguir' : relativeDay(next.date, today)}</span>
              {next.startTime && (
                <span className="num">
                  {next.startTime}
                  {next.endTime && `–${next.endTime}`}
                </span>
              )}
              <span className="kind">{KIND_LABEL[next.kind]}</span>
              {next.date === today && next.startTime && <span className="pill indigo num">{countdown(toMinutes(next.startTime) - nowMin)}</span>}
              {next.important && <span className="pill red">Importante</span>}
            </div>
          </div>
        ) : (
          <div className="next-up quiet">
            <h2 className="title2">Nada mais na agenda hoje</h2>
            <div className="next-meta">
              <span className="next-label">Aproveite o tempo livre</span>
            </div>
          </div>
        )}

        {d.routine.today.length > 0 ? (
          <ol className="timeline">
            {d.routine.today.map((o) => {
              const past = o.endTime ? toMinutes(o.endTime) < nowMin : o.startTime ? toMinutes(o.startTime) < nowMin : false;
              return (
                <li
                  key={o.eventId + o.date}
                  className={[past && !o.completed ? 'past' : '', next && o.eventId === next.eventId && o.date === next.date ? 'is-next' : ''].join(' ').trim() || undefined}
                  aria-current={next && o.eventId === next.eventId && o.date === next.date ? 'true' : undefined}
                >
                  <span className="t num">{o.allDay ? 'dia' : o.startTime}</span>
                  <i className="dot" style={{ background: eventColor(o) }} />
                  <span className={`grow title${o.completed ? ' done-text' : ''}`}>{o.title}</span>
                  {aiOn && !o.completed && canQuiz(o) && (
                    <button className="icon-btn sm ghost quiz-open" onClick={() => setQuizFor(o)} aria-label={`Perguntas da IA: ${o.title}`} title="Perguntas da IA">
                      <Sparkles size={15} />
                    </button>
                  )}
                  {o.kind !== 'event' && <Check on={o.completed} color={eventColor(o)} label={`Concluir ${o.title}`} onChange={() => completeOcc.mutate(o)} />}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="secondary callout" style={{ marginTop: 16 }}>
            Dia livre. Peça ao assistente para montar uma rotina ou adicione um evento na Rotina.
          </p>
        )}
        {d.routine.importantThisWeek.filter((o) => o.eventId !== next?.eventId || o.date !== next?.date).length > 0 && (
          <div className="upcoming">
            <h4>Importantes nos próximos dias</h4>
            <ul>
              {d.routine.importantThisWeek
                .filter((o) => o.eventId !== next?.eventId || o.date !== next?.date)
                .map((o) => (
                  <li key={o.eventId + o.date}>
                    <span className="when num">
                      {relativeDay(o.date, today)}
                      {o.startTime && ` ${o.startTime}`}
                    </span>
                    <i className="dot" style={{ background: eventColor(o) }} />
                    <span className="grow">{o.title}</span>
                  </li>
                ))}
            </ul>
          </div>
        )}
        <p className="today-sum footnote secondary num">
          {d.routine.summary.completed} de {d.routine.summary.total} concluídos · {duration(d.routine.summary.plannedMinutes)} planejadas
        </p>
      </article>
    ),
    B: (
      <article className="card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-habits)' }}>
              <HabitsIcon size={14} /> Hábitos de hoje
            </span>
          </h3>
          <span className="footnote secondary num">
            {d.habits.done}/{d.habits.total}
          </span>
        </div>
        {d.habits.items.length === 0 ? (
          <Empty
            icon={<HabitsIcon size={24} />}
            title="Nenhum hábito ainda"
            action={
              <Link className="btn tinted sm" to="/habitos">
                Escolher hábitos
              </Link>
            }
          />
        ) : (
          <ul className="habit-today">
            {d.habits.items.map((h) => (
              <li key={h.id} className={h.scheduled ? undefined : 'unscheduled'}>
                <span className="icon-tile" style={tile(h.color ?? 'var(--c-habits-ring)')}>
                  <HabitIcon name={h.icon} size={16} />
                </span>
                <span className="grow">
                  <span className={`title${h.done ? ' done-text' : ''}`}>{h.name}</span>
                  {h.streak > 0 && (
                    <span className="streak num">
                      <Flame size={12} /> {h.streak} {h.streakUnit === 'weeks' ? 'sem.' : h.streak === 1 ? 'dia' : 'dias'}
                    </span>
                  )}
                </span>
                <Check on={h.done} color={h.color ?? 'var(--c-habits-ring)'} label={`Marcar ${h.name}`} onChange={() => checkHabit.mutate({ id: h.id, done: h.done, date: today })} />
              </li>
            ))}
          </ul>
        )}
      </article>
    ),
    C: (
      <article className="card week-card">
        <div className="card-head">
          <h3>Meta da semana</h3>
          <span className="footnote tertiary num">
            {shortDate(wp.weekStart)} – {shortDate(wp.weekEnd)}
          </span>
        </div>
        <div className="week-rings">
          <Rings
            rings={[
              { value: wp.overall.percent, color: 'var(--c-routine)', label: 'Total' },
              { value: habitsPct, color: 'var(--c-habits-ring)', label: 'Hábitos' },
              { value: recurringPct, color: 'var(--c-recurring-ring)', label: 'Agenda' },
            ]}
          />
          <div className="ring-legend">
            <div className="item">
              <span className="label">Total</span>
              <span className="value" style={{ color: 'var(--c-routine)' }}>
                {wp.overall.percent}%
                <small>
                  {wp.overall.done}/{wp.overall.target}
                </small>
              </span>
            </div>
            <div className="item">
              <span className="label">Hábitos</span>
              <span className="value" style={{ color: 'var(--c-habits)' }}>
                {habitsPct}%
              </span>
            </div>
            <div className="item">
              <span className="label">Agenda recorrente</span>
              <span className="value" style={{ color: 'var(--c-recurring)' }}>
                {recurringPct}%
              </span>
            </div>
          </div>
        </div>
        {wp.habits.length + wp.recurring.length > 0 ? (
          <ul className="goal-list">
            {wp.habits.map((h) => (
              <li key={h.habitId}>
                <span className="name">{h.name}</span>
                <span className="frac num">
                  {h.done}/{h.target}
                </span>
                <span className="pct num">{h.percent}%</span>
                <Bar value={h.percent} color={h.color ?? 'var(--c-habits-ring)'} />
              </li>
            ))}
            {wp.recurring.map((r) => (
              <li key={r.eventId}>
                <span className="name">{r.title}</span>
                <span className="frac num">
                  {r.done}/{r.total}
                </span>
                <span className="pct num">{r.percent}%</span>
                <Bar value={r.percent} color={r.color ?? 'var(--c-recurring-ring)'} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="secondary callout">Crie hábitos ou eventos que se repetem para acompanhar a porcentagem da semana.</p>
        )}
      </article>
    ),
    D: (
      <article className="card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-finance)' }}>
              <Wallet size={14} /> Finanças
            </span>
          </h3>
          <Link className="card-link" to="/financas">
            Detalhes <ChevronRight size={14} />
          </Link>
        </div>
        <div className="balance">
          <span className="footnote secondary">Saldo total</span>
          <strong className="title1 num">{money(d.finance.totalBalanceCents)}</strong>
        </div>
        <div className="month-io num">
          <span>
            <i className="io in" /> Entradas <b>{moneyRound(d.finance.month.incomeCents)}</b>
          </span>
          <span>
            <i className="io out" /> Saídas <b>{moneyRound(d.finance.month.expenseCents)}</b>
          </span>
        </div>
        <div className="reserve">
          <div className="spread footnote">
            <span className="secondary">Reserva de emergência</span>
            <span className="num">
              {d.finance.reserve.coverageMonths !== null ? `${d.finance.reserve.coverageMonths.toLocaleString('pt-BR')} de ${d.finance.reserve.recommendedMonths} meses` : moneyRound(d.finance.reserve.reserveCents)}
            </span>
          </div>
          <Bar value={d.finance.reserve.percentOfRecommended ?? 0} color="var(--c-finance-ring)" />
        </div>
        {d.finance.goals.length > 0 && (
          <ul className="goal-minis">
            {d.finance.goals.map((g) => (
              <li key={g.id}>
                <MiniRing value={g.progress.percent} color={g.progress.status === 'behind' || g.progress.status === 'overdue' ? 'var(--c-vault-ring)' : 'var(--c-finance-ring)'} />
                <span className="grow">
                  <span className="title">{g.name}</span>
                  <span className="meta num">
                    {moneyRound(g.progress.savedCents)} de {moneyRound(g.targetCents)}
                  </span>
                </span>
                <span className="num footnote secondary">{Math.round(g.progress.percent)}%</span>
              </li>
            ))}
          </ul>
        )}
      </article>
    ),
    E: (
      <article className="card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-recurring)' }}>
              <CalendarRange size={14} /> Planos de estudo
            </span>
          </h3>
        </div>
        {d.plans.length === 0 ? (
          <p className="secondary callout">
            Nenhum plano em andamento ou a começar. Crie em Rotina ou diga ao assistente algo como <em>“quero estudar programação por 3 meses”</em>.
          </p>
        ) : (
          <ul className="plan-list">
            {d.plans.map((p) => (
              <li key={p.id}>
                <div className="spread">
                  <span className="title">{p.title}</span>
                  <span className="num footnote secondary">{p.status === 'upcoming' ? 'a começar' : `${p.completedSessions}/${p.totalSessions} · ${p.progress}%`}</span>
                </div>
                <Bar value={p.progress} color="var(--c-recurring-ring)" />
                <span className="meta">
                  {p.status === 'upcoming'
                    ? `Começa ${relativeDay(p.startDate, today) === 'Amanhã' ? 'amanhã' : `em ${shortDate(p.startDate)}`}`
                    : p.nextSession
                      ? `Próxima: ${relativeDay(p.nextSession.date, today)} · ${p.nextSession.title}`
                      : `Até ${shortDate(p.endDate)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </article>
    ),
    F: (
      <Link to="/cofre" className="card vault-mini">
        <span className="icon-tile" style={tile('var(--c-vault-ring)')}>
          <LockKeyhole size={16} />
        </span>
        <span className="grow">
          <span className="title">Cofre de senhas</span>
          <span className="meta">
            {!d.vault.configured
              ? 'Ainda não configurado'
              : d.vault.expiredCount
                ? `${d.vault.expiredCount} vencida(s) · ${d.vault.entryCount} senhas`
                : d.vault.expiringCount
                  ? `${d.vault.expiringCount} vencendo · ${d.vault.entryCount} senhas`
                  : `${d.vault.entryCount} senhas em dia`}
          </span>
        </span>
        <ArrowUpRight size={16} className="tertiary" />
      </Link>
    ),
    G: (
      <article className="card feature-card">
        <div className="card-head">
          <h3>Índice do dia</h3>
          <span className="feature-chip num">
            {dayDone}/{dayTotal}
          </span>
        </div>
        <DayGauge value={dayScore} />
        <p className="feature-note">
          {dayTotal === 0
            ? 'Nada para concluir hoje: nenhum hábito agendado nem tarefa na agenda.'
            : dayDone === dayTotal
              ? 'Tudo concluído hoje. Bom trabalho.'
              : `Faltam ${[habitsLeft && plural(habitsLeft, 'hábito', 'hábitos'), tasksLeft && plural(tasksLeft, 'item da agenda', 'itens da agenda')].filter(Boolean).join(' e ')}.`}
        </p>
        <Link className="feature-link" to="/rotina">
          Abrir a rotina <ArrowUpRight size={14} />
        </Link>
      </article>
    ),
    H: (
      <article className="card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-finance)' }}>
              <ChartColumn size={14} /> Saldo mensal
            </span>
          </h3>
          <Link className="card-link" to="/financas">
            Finanças <ChevronRight size={14} />
          </Link>
        </div>
        {cashflow.isError ? (
          <WidgetError onRetry={() => void cashflow.refetch()} />
        ) : !cashflow.data ? (
          <Skeleton h={190} r={14} />
        ) : cashEmpty ? (
          <Empty icon={<ChartColumn size={24} />} title="Sem lançamentos ainda" action={<Link className="btn tinted sm" to="/financas">Lançar em Finanças</Link>}>
            O saldo de cada mês aparece aqui quando houver entradas ou saídas.
          </Empty>
        ) : (
          <MonthBars data={cashflow.data} />
        )}
      </article>
    ),
    I: (
      <article className="card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-routine)' }}>
              <CalendarClock size={14} /> Ritmo da agenda
            </span>
          </h3>
          <span className="footnote tertiary">últimas {HEAT_WEEKS} semanas</span>
        </div>
        {range.isError ? (
          <WidgetError onRetry={() => void range.refetch()} />
        ) : !heat ? (
          <Skeleton h={190} r={14} />
        ) : heat.flat().every((c) => !c.total) ? (
          <Empty icon={<CalendarClock size={24} />} title="Agenda vazia nessas semanas" action={<Link className="btn tinted sm" to="/rotina">Abrir a Rotina</Link>}>
            Quando houver compromissos com horário, você vê aqui em que dias e faixas eles se concentram.
          </Empty>
        ) : (
          <RhythmHeatmap grid={heat} weeks={HEAT_WEEKS} />
        )}
      </article>
    ),
    J: (
      <article className="card">
        <div className="card-head">
          <h3>
            <span className="module" style={{ color: 'var(--c-finance)' }}>
              <ChartPie size={14} /> Gastos por categoria
            </span>
          </h3>
          <span className="footnote tertiary">{capitalize(monthName(d.finance.month.month))}</span>
        </div>
        {monthRep.isError ? (
          <WidgetError onRetry={() => void monthRep.refetch()} />
        ) : !monthRep.data ? (
          <Skeleton h={190} r={14} />
        ) : slices.length === 0 ? (
          <Empty icon={<ChartPie size={24} />} title="Nenhum gasto neste mês">
            As saídas lançadas em Finanças aparecem aqui divididas por categoria.
          </Empty>
        ) : (
          <SpendDonut slices={slices} />
        )}
      </article>
    ),
  };

  return (
    <main className="page home">
      <PageHeader
        title={`${d.greeting}, ${firstName}`}
        sub={capitalize(longDate(today))}
        status={live}
        actions={
          /* Flag inicio_layout_personalizavel (ADR 0005) */
          layoutFlag === true &&
          !editing && (
            <button className="btn glass" onClick={() => setEditing(true)}>
              <LayoutGrid size={16} /> Editar Início
            </button>
          )
        }
      />

      {(d.vault.expiredCount > 0 || d.finance.alerts.budgetsOver.length > 0) && (
        <div className="alert-strip" role="status">
          <TriangleAlert size={16} />
          <span>
            {[
              d.vault.expiredCount > 0 && `${d.vault.expiredCount} senha(s) vencida(s) no cofre`,
              d.finance.alerts.budgetsOver.length > 0 && `Orçamento de ${d.finance.alerts.budgetsOver.join(', ')} estourado`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <Link to={d.vault.expiredCount > 0 ? '/cofre' : '/financas'}>Resolver</Link>
        </div>
      )}

      <section className="kpi-band" aria-label="Resumo do dia e do mês">
        <KpiTile
          tone={1}
          index={0}
          label="Agenda de hoje"
          info="Compromissos de hoje na Rotina. A comparação é com o número de compromissos de ontem (não aparece se ontem não teve nenhum); as barras mostram os últimos 7 dias."
          value={<CountUp value={todayCount} format={(n) => String(Math.round(n))} />}
          caption={`${d.routine.summary.completed} ${d.routine.summary.completed === 1 ? 'concluído' : 'concluídos'}`}
          delta={agendaDelta}
          chart={perDay ? <MiniBars values={perDay} highlight={6} /> : null}
          link={{ to: '/rotina', label: 'Ver agenda' }}
        />
        <KpiTile
          tone={2}
          index={1}
          label="Hábitos na semana"
          info={`Check-ins feitos ÷ meta da semana. "No ritmo" compara com o esperado até hoje, contando só os dias programados de cada hábito (${pace}%).`}
          value={habitsTarget ? <CountUp value={habitsPct} format={(n) => `${Math.round(n)}%`} /> : '—'}
          caption={habitsTarget ? `hoje ${d.habits.done} de ${d.habits.total}` : 'nenhum hábito com meta'}
          delta={habitsDelta}
          chart={habitsTarget ? <TileRing value={habitsPct} /> : null}
          link={{ to: '/habitos', label: 'Ver hábitos' }}
        />
        <KpiTile
          tone={3}
          index={2}
          label="Saldo do mês"
          info="Entradas menos saídas lançadas no mês atual, inclusive as com data mais adiante no mês, comparado ao mês anterior inteiro (não aparece se ele não teve lançamentos). A linha mostra os últimos 6 meses."
          value={<CountUp value={netCents} format={(n) => moneyRound(Math.round(n))} />}
          caption={`${moneyRound(d.finance.month.incomeCents)} de entradas`}
          delta={netSeal}
          chart={cashflow.data ? <Sparkline values={cashflow.data.slice(-6).map((m) => m.netCents)} /> : null}
          link={{ to: '/financas', label: 'Ver finanças' }}
        />
        <KpiTile
          tone={4}
          index={3}
          label="Gastos do mês"
          info="Saídas lançadas no mês atual, inclusive as com data mais adiante no mês, comparado ao mês anterior inteiro (não aparece se ele não teve saídas). Gastar menos aparece em verde. As barras são as 5 maiores categorias."
          value={<CountUp value={expenseCents} format={(n) => moneyRound(Math.round(n))} />}
          caption={spent[0] ? `mais em ${spent[0].category}` : 'sem gastos ainda'}
          delta={expenseSeal}
          chart={monthRep.data ? <Equalizer values={spent.slice(0, 5).map((c) => c.spentCents)} /> : null}
          link={{ to: '/financas', label: 'Ver gastos' }}
        />
      </section>

      {editing && (
        <div className="hw-editbar" role="region" aria-label="Edição do Início">
          <p className="footnote secondary">
            {/* Tamanho só ajusta em tela larga (4 colunas, >1080px); a dica certa é escolhida por CSS (BUG-QA-B3). */}
            <span className="hw-hint-wide">Arraste para reordenar e use a alça do canto (ou os botões) para redimensionar. No teclado: setas movem, Shift + setas redimensionam.</span>
            <span className="hw-hint-narrow">Arraste para reordenar (no toque, pela alça). No teclado: setas movem. O tamanho dos widgets só pode ser ajustado em telas largas.</span>
          </p>
          <div className="actions">
            <button className="btn ghost sm" onClick={reset}>
              <RotateCcw size={14} /> Restaurar padrão
            </button>
            <button className="btn primary sm" onClick={finishEditing}>
              <CheckIcon size={14} /> Concluir
            </button>
          </div>
        </div>
      )}

      {!editing && !newAnswered && missingNew.length > 0 && (
        <div className="new-widgets" role="region" aria-label="Novos widgets">
          <Sparkle size={16} aria-hidden />
          <p className="grow">
            <b>Novos widgets:</b> {missingNew.map((c) => NEW_NAMES[c]).join(', ')}. Seu layout salvo continua igual até você adicioná-los.
          </p>
          <button className="btn ink sm" onClick={() => answerNew(true)}>
            Adicionar ao Início
          </button>
          <button className="icon-btn sm ghost" onClick={() => answerNew(false)} aria-label="Agora não">
            <X size={16} />
          </button>
        </div>
      )}

      <HomeGrid items={items} content={widgets} editing={editing} onCommit={commit} onEdit={() => setEditing(true)} />
      {quizFor && <StudyQuizSheet occ={quizFor} onClose={() => setQuizFor(null)} />}
    </main>
  );
}

const NEW_NAMES: Record<string, string> = { G: 'Índice do dia', H: 'Saldo mensal', I: 'Ritmo da agenda', J: 'Gastos por categoria' };

function WidgetError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="widget-error" role="alert">
      <TriangleAlert size={16} aria-hidden />
      <span className="grow">Não deu para carregar agora.</span>
      <button className="btn sm" onClick={onRetry}>
        Tentar de novo
      </button>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <main className="page home" aria-busy="true">
      <header className="page-head">
        <div style={{ display: 'grid', gap: 8 }}>
          <Skeleton h={38} w={320} />
          <Skeleton h={16} w={200} />
        </div>
      </header>
      <section className="kpi-band" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="kpi kpi-skeleton">
            <Skeleton h={14} w={110} />
            <Skeleton h={34} w={130} />
            <Skeleton h={12} w={80} />
          </div>
        ))}
      </section>
      <section className="hgrid" style={{ ['--hcols' as string]: 2 }}>
        <div className="card" style={{ gridColumn: 'span 1' }}>
          <Skeleton h={260} />
        </div>
        <div className="card" style={{ gridColumn: 'span 1' }}>
          <Skeleton h={260} />
        </div>
      </section>
    </main>
  );
}

/* ------------------------------------------------------------------ utilitários locais */

const readFlag = (k: string) => {
  try {
    return localStorage.getItem(k) === '1';
  } catch {
    return false;
  }
};
const writeFlag = (k: string) => {
  try {
    localStorage.setItem(k, '1');
  } catch {
    /* sem armazenamento: o convite volta na próxima visita */
  }
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
