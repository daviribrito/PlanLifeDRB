import { Archive, ArchiveRestore, ChevronRight, Flame, NotebookPen, Plus, Trash2, TriangleAlert, Trophy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { CheckinTimes, FrequencyType, Habit, HabitHistory, HabitTemplate, HabitWeekly } from '../api/types';
import { HoursMap, WeekBars, WeekMatrix } from '../components/habits/charts';
import { FreshDays, Heatmap, WeekDots } from '../components/Heatmap';
import { Equalizer, KpiTile, MiniBars, TileRing } from '../components/home/kpi';
import { COLOR_CHOICES, HABIT_ICON_NAMES, HabitIcon, HabitsIcon, tile } from '../components/icons';
import { LivePill, PageHeader } from '../components/PageHeader';
import { Burst } from '../components/Rings';
import { Bar, Check, DayPicker, Empty, MiniRing, Segmented, Sheet, Skeleton, Switch } from '../components/ui';
import { WEEKDAYS_SHORT, addDays, plural, shortDate, startOfWeek } from '../lib/format';
import {
  bestStreak,
  cardWeeks,
  checkinDays,
  coverageText,
  isNewHabit,
  lastDays,
  peakHour,
  recentNotes,
  relativeLabel,
  slotTotals,
  todayProgress,
  todayStatus,
  weekCompare,
  weeklyEmptyState,
  weekPercent,
  yearRange,
} from '../lib/habits-calc';
import { habitsPace, paceDelta } from '../lib/home-calc';

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function frequencyText(h: { frequencyType: FrequencyType; weekdays?: number[] | null; timesPerWeek?: number | null }) {
  if (h.frequencyType === 'daily') return 'Todos os dias';
  if (h.frequencyType === 'times_per_week') return `${h.timesPerWeek}× por semana`;
  const d = [...(h.weekdays ?? [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (d.length === 5 && !d.includes(0) && !d.includes(6)) return 'Seg a sex';
  return d.map((x) => WEEKDAYS_SHORT[x]).join(', ');
}

const FALLBACK = 'var(--c-habits-ring)';
const colorOf = (h: { color: string | null }) => h.color ?? FALLBACK;
const isFlexible = (h: { frequencyType: FrequencyType }) => h.frequencyType === 'times_per_week';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

/**
 * Foco depois que um item sai de uma lista (arquivar, restaurar): quando `ids` deixa de ter o item marcado, o foco vai
 * para o primeiro elemento focável do item que ficou no lugar dele (o seguinte) ou, se ele era o último, do primeiro
 * item. Lista vazia: `fallback`. Sem isso o foco caía no `body` (BUG-QA-N3).
 */
function useFocusAfterRemoval(container: RefObject<HTMLElement | null>, ids: string[], fallback?: () => HTMLElement | null | undefined) {
  const pending = useRef<{ id: string; index: number } | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    const p = pending.current;
    if (!p || ids.includes(p.id)) return;
    pending.current = null;
    const items = container.current ? [...container.current.children] : [];
    const item = items[p.index] ?? items[0];
    const target = item?.querySelector<HTMLElement>(FOCUSABLE) ?? fallback?.();
    target?.focus({ preventScroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useCallback((id: string, index: number) => {
    pending.current = { id, index };
  }, []);
}

type WeekRange = '12' | '26' | '53';
type HourRange = '30' | '90' | '365';
type SheetState =
  | { kind: 'add' }
  | { kind: 'edit'; habit: Habit }
  | { kind: 'detail'; habit: Habit }
  | { kind: 'log'; habit: Habit }
  | { kind: 'delete'; habit: Habit };

export function HabitsPage() {
  const habits = useApi<Habit[]>('/habits');
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [weekRange, setWeekRange] = useState<WeekRange>('12');
  const [hourRange, setHourRange] = useState<HourRange>('90');
  const [hourHabit, setHourHabit] = useState('');
  const list = habits.data ?? [];
  const today = list[0]?.today.date ?? todayLocal();
  const has = list.length > 0;

  // O resumo usa sempre 12 semanas e 90 dias; com os filtros no padrão, as seções reaproveitam a mesma consulta.
  const weeklyKpi = useApi<HabitWeekly>(has ? '/habits/weekly?weeks=12' : null);
  const weekly = useApi<HabitWeekly>(has ? `/habits/weekly?weeks=${weekRange}` : null);
  const r90 = lastDays(today, 90);
  const hoursKpi = useApi<CheckinTimes>(has ? `/habits/checkin-times?from=${r90.from}&to=${r90.to}` : null);
  const hr = lastDays(today, Number(hourRange));
  const hours = useApi<CheckinTimes>(has ? `/habits/checkin-times?from=${hr.from}&to=${hr.to}${hourHabit ? `&habitId=${hourHabit}` : ''}` : null);

  const p = todayProgress(list);
  const open = (s: SheetState) => setSheet(s);
  const close = () => setSheet(null);
  // a folha de detalhe e a de registro mostram o hábito atualizado depois de um check-in
  const fresh = (h: Habit) => list.find((x) => x.id === h.id) ?? h;
  // arquivar tira o cartão da lista: o foco vai para o cartão seguinte (ou o primeiro; sem cartões, "Adicionar hábito")
  const cardsRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const markRemoved = useFocusAfterRemoval(cardsRef, list.map((h) => h.id), () => addRef.current);

  return (
    <main className="page habits hb">
      <PageHeader
        title="Hábitos"
        sub={has ? `${shortDate(today)} · ${p.done} de ${p.total} feitos hoje` : 'Construa consistência, um dia de cada vez'}
        status={has ? <LivePill>{todayStatus(p)}</LivePill> : null}
        actions={
          <button ref={addRef} className="btn primary" onClick={() => open({ kind: 'add' })}>
            <Plus size={16} /> Adicionar hábito
          </button>
        }
      />

      {habits.isError ? (
        <section className="card rt-error" role="alert">
          <TriangleAlert size={18} aria-hidden />
          <span className="grow">Não deu para carregar seus hábitos agora.</span>
          <button className="btn sm" onClick={() => void habits.refetch()}>
            Tentar de novo
          </button>
        </section>
      ) : habits.isLoading ? (
        <div aria-busy="true" aria-label="Carregando hábitos">
          <div className="kpi-band">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="kpi kpi-skeleton" style={{ ['--i' as string]: i } as CSSProperties}>
                <Skeleton h={14} w="55%" />
                <Skeleton h={34} w="45%" />
              </div>
            ))}
          </div>
          <div className="hb-cards">
            <Skeleton h={260} r={22} />
            <Skeleton h={260} r={22} />
          </div>
        </div>
      ) : !has ? (
        <div className="card hb-empty">
          <Empty icon={<HabitsIcon size={24} />} title="Comece com um hábito" action={<button className="btn primary" onClick={() => open({ kind: 'add' })}>Ver modelos</button>}>
            Estudar inglês, academia, programar, ler… escolha um modelo pronto ou crie o seu. A sequência, a semana e o mapa aparecem aqui depois do primeiro dia.
          </Empty>
        </div>
      ) : (
        <>
          <KpiBand today={today} progress={p} habits={list} weekly={weeklyKpi.data} weeklyError={weeklyKpi.isError} hours={hoursKpi.data} hoursError={hoursKpi.isError} />

          <div className="section-title">
            <h2>Seus hábitos</h2>
            <span className="footnote secondary">{plural(list.length, 'ativo', 'ativos')}</span>
          </div>
          <div className="hb-cards" ref={cardsRef}>
            {list.map((h, i) => (
              <HabitCard key={h.id} habit={h} index={i} today={today} onDetail={() => open({ kind: 'detail', habit: h })} onLog={() => open({ kind: 'log', habit: h })} />
            ))}
          </div>

          <section className="card hb-section" aria-labelledby="hb-weekly-title">
            <div className="hb-section-head">
              <div>
                <h2 id="hb-weekly-title">Semana a semana</h2>
                <p className="footnote secondary">Quanto da meta você cumpriu em cada semana, de segunda a domingo.</p>
              </div>
              <Segmented<WeekRange>
                label="Período da comparação"
                value={weekRange}
                onChange={setWeekRange}
                options={[
                  { value: '12', label: '12 sem.' },
                  { value: '26', label: '26 sem.' },
                  { value: '53', label: '1 ano' },
                ]}
              />
            </div>
            {weekly.isError ? (
              <SectionError text="Não deu para carregar a comparação." onRetry={() => void weekly.refetch()} />
            ) : !weekly.data ? (
              <Skeleton h={48 + list.length * 26} r={14} />
            ) : weeklyEmptyState(weekly.data) ? (
              <WeeklyEmpty state={weeklyEmptyState(weekly.data)!} weeks={weekly.data.weeks.length} />
            ) : (
              <WeekMatrix data={weekly.data} today={today} fallbackColor={FALLBACK} />
            )}
          </section>

          <section className="card hb-section" aria-labelledby="hb-hours-title">
            <div className="hb-section-head">
              <div>
                <h2 id="hb-hours-title">Horários dos check-ins</h2>
                <p className="footnote secondary">Quando você costuma marcar, no seu fuso.</p>
              </div>
              <div className="hb-filters">
                <label className="hb-select">
                  <span className="sr-only">Hábito</span>
                  <select value={hourHabit} onChange={(e) => setHourHabit(e.target.value)}>
                    <option value="">Todos os hábitos</option>
                    {list.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Segmented<HourRange>
                  label="Período dos horários"
                  value={hourRange}
                  onChange={setHourRange}
                  options={[
                    { value: '30', label: '30 dias' },
                    { value: '90', label: '90 dias' },
                    { value: '365', label: '12 meses' },
                  ]}
                />
              </div>
            </div>
            <HoursBlock data={hours.data} error={hours.isError} onRetry={() => void hours.refetch()} />
          </section>

          <ArchivedSection onDelete={(h) => open({ kind: 'delete', habit: h })} />
        </>
      )}

      {sheet?.kind === 'add' && <AddHabitSheet onClose={close} existing={list.map((h) => h.templateKey).filter(Boolean) as string[]} />}
      {sheet?.kind === 'edit' && (
        <EditHabitSheet
          habit={sheet.habit}
          onClose={close}
          onArchived={() => markRemoved(sheet.habit.id, list.findIndex((x) => x.id === sheet.habit.id))}
          onDelete={() => open({ kind: 'delete', habit: sheet.habit })}
        />
      )}
      {sheet?.kind === 'detail' && (
        <HabitDetailSheet
          habit={fresh(sheet.habit)}
          today={today}
          weekly={weeklyKpi.data}
          onClose={close}
          onEdit={() => open({ kind: 'edit', habit: fresh(sheet.habit) })}
          onLog={() => open({ kind: 'log', habit: fresh(sheet.habit) })}
        />
      )}
      {sheet?.kind === 'log' && <CheckinSheet habit={fresh(sheet.habit)} today={today} onClose={close} />}
      {sheet?.kind === 'delete' && <DeleteHabitSheet habit={sheet.habit} onClose={close} />}
    </main>
  );
}

function SectionError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="hb-inline-error" role="alert">
      <TriangleAlert size={16} aria-hidden />
      <span className="grow">{text}</span>
      <button className="btn sm" onClick={onRetry}>
        Tentar de novo
      </button>
    </div>
  );
}

function HoursBlock({ data, error, onRetry }: { data: CheckinTimes | undefined; error: boolean; onRetry: () => void }) {
  if (error) return <SectionError text="Não deu para carregar os horários." onRetry={onRetry} />;
  if (!data) return <Skeleton h={190} r={14} />;
  if (data.withTime === 0)
    return (
      <div className="hb-hours-empty">
        <p>
          <b>{data.total === 0 ? 'Nenhum check-in neste período.' : 'Nenhum check-in com horário neste período.'}</b>
        </p>
        <p className="footnote secondary">
          {data.total === 0
            ? 'Marque um hábito no dia em que fizer e o horário aparece aqui.'
            : `${plural(data.total, 'check-in foi marcado', 'check-ins foram marcados')} depois do dia, e marcações atrasadas ficam sem hora.`}
        </p>
      </div>
    );
  const peak = peakHour(data.grid);
  const s = slotTotals(data.grid);
  const caption = `${coverageText(data.total, data.withTime)}${s.peak ? ` ${s.peak.name} concentra ${s.peak.share}%.` : ''}${peak ? ` Pico: ${['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][peak.weekday]}, ${String(peak.hour).padStart(2, '0')}h.` : ''}`;
  return <HoursMap grid={data.grid} caption={caption} />;
}

// --------------------------------------------------------------------- faixa de resumo

function KpiBand({
  today,
  progress: p,
  habits,
  weekly,
  weeklyError,
  hours,
  hoursError,
}: {
  today: string;
  progress: ReturnType<typeof todayProgress>;
  habits: Habit[];
  weekly: HabitWeekly | undefined;
  weeklyError: boolean;
  hours: CheckinTimes | undefined;
  hoursError: boolean;
}) {
  const cmp = weekly ? weekCompare(weekly.totals) : null;
  const cur = cmp?.current;
  const streak = bestStreak(habits);
  const slots = hours ? slotTotals(hours.grid) : null;
  const bars = weekly ? weekly.totals.slice(-8).map(weekPercent) : [];
  return (
    <div className="kpi-band">
      <KpiTile
        tone={2}
        index={0}
        label="Hoje"
        info="Hábitos programados para hoje e os de “vezes por semana”, que valem em qualquer dia. Feitos ÷ total."
        value={p.total ? `${p.done}/${p.total}` : '—'}
        caption={p.total === 0 ? 'nada programado hoje' : p.left === 0 ? 'tudo feito' : `${p.left === 1 ? 'falta 1' : `faltam ${p.left}`}`}
        chart={p.total ? <TileRing value={p.percent} /> : undefined}
      />
      <KpiTile
        tone={1}
        index={1}
        label="Meta da semana"
        info="Soma dos feitos de cada hábito (até a meta dele) ÷ soma das metas, de segunda a domingo — a mesma conta do Início. O selo compara com o ritmo esperado até hoje, contando só os dias programados de cada hábito; as barras são as últimas 8 semanas."
        value={weeklyError ? '—' : !cur ? '…' : cur.target > 0 ? `${cur.percent}%` : '—'}
        delta={cur ? paceDelta(cur.percent, habitsPace(habits.filter((h) => !h.archived).map((h) => ({ target: h.stats.thisWeek.target, expected: h.weekExpected })), today), cur.target) : null}
        caption={weeklyError ? 'não carregou' : !cur ? 'carregando' : cur.target === 0 ? 'nenhum hábito com meta' : cmp?.previous ? `semana passada ${cmp.previous.percent}%` : 'primeira semana com meta'}
        chart={bars.length > 1 ? <MiniBars values={bars} highlight={bars.length - 1} /> : undefined}
      />
      <KpiTile
        tone={3}
        index={2}
        label="Maior sequência"
        info="A maior sequência atual entre seus hábitos. Hoje, enquanto não termina, não quebra a sequência. Hábitos “vezes por semana” contam semanas em que a meta foi batida."
        value={
          streak ? (
            <>
              {streak.value} <small className="kpi-unit">{streak.unit}</small>
            </>
          ) : (
            '—'
          )
        }
        caption={streak ? streak.name : 'nenhuma sequência ativa'}
      />
      <KpiTile
        tone={4}
        index={3}
        label="Horário mais comum"
        info="Faixa do dia em que você mais marcou hábitos nos últimos 90 dias, no seu fuso (madrugada 0–6h, manhã 6–12h, tarde 12–18h, noite 18–24h). Marcações feitas depois do dia não têm hora e ficam de fora."
        value={hoursError ? '—' : !slots ? '…' : slots.peak ? slots.peak.name : '—'}
        caption={hoursError ? 'não carregou' : !slots ? 'carregando' : slots.peak ? `${slots.peak.share}% dos check-ins com hora` : 'sem horários ainda'}
        chart={slots?.peak ? <Equalizer values={slots.totals} /> : undefined}
      />
    </div>
  );
}

// --------------------------------------------------------------------- cartão do hábito

function HabitCard({ habit: h, index, today, onDetail, onLog }: { habit: Habit; index: number; today: string; onDetail: () => void; onLog: () => void }) {
  const color = colorOf(h);
  const flexible = isFlexible(h);
  const [burst, setBurst] = useState(0);
  const toggle = useAction((done: boolean) => api(`/habits/${h.id}/checkins/${today}`, { method: done ? 'PUT' : 'DELETE', body: done ? {} : undefined }));
  const fresh = isNewHabit(h.startDate, today);
  const ws = startOfWeek(today);
  const weeks = cardWeeks(h.startDate, today, 26);
  const from = fresh ? (h.startDate <= today && h.startDate < ws ? h.startDate : ws) : startOfWeek(addDays(today, -(weeks - 1) * 7));
  const history = useApi<HabitHistory>(`/habits/${h.id}/history?from=${from}&to=${today}`);
  const week = h.stats.thisWeek;
  const unit = h.stats.streakUnit === 'weeks' ? (h.stats.currentStreak === 1 ? 'semana seguida' : 'semanas seguidas') : h.stats.currentStreak === 1 ? 'dia seguido' : 'dias seguidos';
  const due = h.today.scheduled || flexible;

  return (
    <article className="card hb-card" style={{ ['--h' as string]: color, ['--i' as string]: 4 + index } as CSSProperties}>
      <header className="hb-card-head">
        <button className="hb-id" onClick={onDetail} aria-label={`${h.name}: ver detalhes`}>
          <span className="icon-tile lg" style={tile(color)}>
            <HabitIcon name={h.icon} size={20} />
          </span>
          <span className="hb-id-text">
            <span className="title3">{h.name}</span>
            <span className="meta">
              {frequencyText(h)}
              {h.targetMinutes ? ` · ${h.targetMinutes} min` : ''}
              {h.reminderTime ? ` · lembrar às ${h.reminderTime}` : ''}
            </span>
          </span>
          <ChevronRight size={16} className="hb-id-chev" aria-hidden />
        </button>
        <div className="hb-card-actions">
          <button className="icon-btn glass" onClick={onLog} aria-label={`Registrar minutos ou nota em ${h.name}`} title="Registrar minutos ou nota">
            <NotebookPen size={16} />
          </button>
          <div className="hc-check">
            {burst > 0 && <Burst key={burst} color={color} count={14} />}
            <Check
              on={h.today.done}
              color={color}
              disabled={toggle.isPending}
              label={h.today.done ? `Desmarcar ${h.name} hoje` : `Marcar ${h.name} como feito hoje`}
              onChange={(v) => {
                if (v && week.done + 1 >= week.target) setBurst(Date.now());
                toggle.mutate(v);
              }}
            />
            <span className="caption secondary">{h.today.done ? 'Feito hoje' : due ? 'Hoje' : 'Folga'}</span>
          </div>
        </div>
      </header>

      <ul className="hb-stats" aria-label="Números do hábito">
        <li>
          <Flame size={16} aria-hidden className="hb-flame" />
          <b className="num">{h.stats.currentStreak}</b> <span>{unit}</span>
        </li>
        <li>
          <Trophy size={16} aria-hidden className="hb-trophy" />
          <b className="num">{h.stats.longestStreak}</b> <span>recorde</span>
        </li>
        <li>
          <MiniRing value={h.stats.completionRate30d} color={color} size={20} stroke={4} />
          <b className="num">{h.stats.completionRate30d}%</b> <span>em 30 dias</span>
        </li>
      </ul>

      <div className="hb-week">
        <div className="hb-week-head">
          <span className="footnote secondary">Esta semana</span>
          <span className="num footnote">
            <b>{week.done}</b>/{week.target} · {week.percent}%
          </span>
        </div>
        {history.data ? <WeekDots days={history.data.days} today={today} startDate={h.startDate} flexible={flexible} /> : <Skeleton h={34} r={10} />}
        <Bar value={week.percent} color={color} />
      </div>

      {history.isError ? (
        <SectionError text="Não deu para carregar o histórico." onRetry={() => void history.refetch()} />
      ) : !history.data ? (
        <Skeleton h={fresh ? 92 : 128} r={12} />
      ) : fresh ? (
        <FreshDays days={history.data.days} today={today} startDate={h.startDate} flexible={flexible} color={color} />
      ) : (
        <Heatmap
          days={history.data.days}
          from={from}
          today={today}
          startDate={h.startDate}
          targetMinutes={h.targetMinutes}
          flexible={flexible}
          color={color}
          name={h.name}
          period={`nas últimas ${weeks} semanas`}
        />
      )}
    </article>
  );
}

// --------------------------------------------------------------------- detalhe

function HabitDetailSheet({ habit: h, today, weekly, onClose, onEdit, onLog }: { habit: Habit; today: string; weekly: HabitWeekly | undefined; onClose: () => void; onEdit: () => void; onLog: () => void }) {
  const color = colorOf(h);
  const flexible = isFlexible(h);
  const yr = yearRange(today);
  const history = useApi<HabitHistory>(`/habits/${h.id}/history?from=${yr.from}&to=${yr.to}`);
  const r90 = lastDays(today, 90);
  const hours = useApi<CheckinTimes>(`/habits/checkin-times?from=${r90.from}&to=${r90.to}&habitId=${h.id}`);
  const mine = weekly?.habits.find((x) => x.habitId === h.id);
  const notes = history.data ? recentNotes(history.data.days) : [];
  const fresh = isNewHabit(h.startDate, today);
  const unit = h.stats.streakUnit === 'weeks' ? 'semanas seguidas' : 'dias seguidos';

  return (
    <Sheet
      title={h.name}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onEdit}>
            Editar
          </button>
          <button className="btn primary" onClick={onLog}>
            <NotebookPen size={16} /> Registrar
          </button>
        </>
      }
    >
      <div className="hb-detail" style={{ ['--h' as string]: color } as CSSProperties}>
        <p className="hb-detail-meta">
          <span className="icon-tile" style={tile(color)}>
            <HabitIcon name={h.icon} size={16} />
          </span>
          <span>
            {frequencyText(h)}
            {h.targetMinutes ? ` · meta de ${h.targetMinutes} min` : ''} · desde {shortDate(h.startDate)}
          </span>
        </p>
        <dl className="hb-detail-stats">
          <div>
            <dt>{unit}</dt>
            <dd className="num">{h.stats.currentStreak}</dd>
          </div>
          <div>
            <dt>recorde</dt>
            <dd className="num">{h.stats.longestStreak}</dd>
          </div>
          <div>
            <dt>em 30 dias</dt>
            <dd className="num">{h.stats.completionRate30d}%</dd>
          </div>
          <div>
            <dt>check-ins</dt>
            <dd className="num">{h.stats.totalCheckins}</dd>
          </div>
        </dl>

        <section className="hb-detail-block" aria-labelledby="hbd-year">
          <h3 id="hbd-year">{fresh ? 'Primeiros dias' : 'Último ano'}</h3>
          {history.isError ? (
            <SectionError text="Não deu para carregar o histórico." onRetry={() => void history.refetch()} />
          ) : !history.data ? (
            <Skeleton h={130} r={12} />
          ) : fresh ? (
            <FreshDays days={history.data.days} today={today} startDate={h.startDate} flexible={flexible} color={color} />
          ) : (
            <Heatmap
              days={history.data.days}
              from={yr.from}
              today={today}
              startDate={h.startDate}
              targetMinutes={h.targetMinutes}
              flexible={flexible}
              color={color}
              name={h.name}
              period="no último ano"
            />
          )}
        </section>

        <section className="hb-detail-block" aria-labelledby="hbd-weeks">
          <h3 id="hbd-weeks">Últimas 12 semanas</h3>
          {mine ? <WeekBars weeks={mine.weeks} startDate={h.startDate} today={today} color={color} /> : <Skeleton h={96} r={12} />}
        </section>

        <section className="hb-detail-block" aria-labelledby="hbd-hours">
          <h3 id="hbd-hours">Horários (90 dias)</h3>
          <HoursBlock data={hours.data} error={hours.isError} onRetry={() => void hours.refetch()} />
        </section>

        <section className="hb-detail-block" aria-labelledby="hbd-notes">
          <h3 id="hbd-notes">Notas recentes</h3>
          {!history.data ? (
            <Skeleton h={40} r={12} />
          ) : notes.length === 0 ? (
            <p className="footnote secondary">Nenhuma nota no último ano. Use Registrar para anotar como foi o dia.</p>
          ) : (
            <ul className="hb-notes">
              {notes.map((n) => (
                <li key={n.date}>
                  <span className="caption secondary">{relativeLabel(n.date, today)}</span>
                  <span>{n.note}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Sheet>
  );
}

// --------------------------------------------------------------------- registrar (check-in com minutos e nota)

function CheckinSheet({ habit: h, today, onClose }: { habit: Habit; today: string; onClose: () => void }) {
  const dates = checkinDays(today, h.startDate);
  const [date, setDate] = useState(dates[0] ?? today);
  const history = useApi<HabitHistory>(dates.length ? `/habits/${h.id}/history?from=${dates[dates.length - 1]}&to=${today}` : null);
  const info = history.data?.days.find((d) => d.date === date);
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  // ao trocar de dia (ou quando o histórico chega), preenche com o que já foi registrado
  useEffect(() => {
    setMinutes(info?.value != null ? String(info.value) : '');
    setNote(info?.note ?? '');
    setError('');
  }, [date, info?.value, info?.note]);

  const save = useAction(
    (body: { value?: number; note?: string }) => api(`/habits/${h.id}/checkins/${date}`, { method: 'PUT', body }),
    { success: info?.done ? 'Registro atualizado' : 'Marcado como feito', onSuccess: onClose, silentError: true },
  );
  const undo = useAction(() => api(`/habits/${h.id}/checkins/${date}`, { method: 'DELETE' }), { success: 'Dia desmarcado', onSuccess: onClose });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const body: { value?: number; note?: string } = {};
    if (minutes.trim() !== '') {
      const v = Number(minutes);
      if (!Number.isInteger(v) || v < 0 || v > 1440) return setError('Minutos: um número inteiro de 0 a 1440.');
      body.value = v;
    }
    if (note.trim() !== (info?.note ?? '').trim()) body.note = note.trim();
    save.mutate(body, { onError: (err) => setError((err as Error).message) });
  }

  const busy = save.isPending || undo.isPending;
  const status = !history.data ? 'Carregando…' : info?.done ? (info.time ? `Marcado às ${info.time}.` : 'Marcado (sem horário: foi registrado depois do dia).') : date === today ? 'Ainda não marcado hoje.' : 'Não marcado. Marcar um dia que passou não entra no mapa de horários.';

  return (
    <Sheet
      title={`Registrar · ${h.name}`}
      onClose={onClose}
      dismissible={!busy}
      footer={
        dates.length ? (
          <>
            {info?.done && (
              <button type="button" className="btn ghost left" onClick={() => undo.mutate(undefined)} disabled={busy}>
                Desmarcar o dia
              </button>
            )}
            <button type="button" className="btn" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button type="submit" form="hb-log-form" className="btn primary" disabled={busy || !history.data}>
              {save.isPending ? <span className="spinner" /> : info?.done ? 'Salvar' : 'Marcar como feito'}
            </button>
          </>
        ) : undefined
      }
    >
      {dates.length === 0 ? (
        <p>Este hábito começa {shortDate(h.startDate)}. Dá para registrar a partir desse dia.</p>
      ) : (
        <form id="hb-log-form" className="form" onSubmit={submit}>
          <div className="field">
            <span id="hb-log-day">Dia</span>
            <div className="hb-daypick" role="group" aria-labelledby="hb-log-day">
              {dates.map((d) => {
                const done = history.data?.days.find((x) => x.date === d)?.done;
                return (
                  <button key={d} type="button" aria-pressed={d === date} className={done ? 'done' : undefined} onClick={() => setDate(d)} aria-label={`${relativeLabel(d, today)}${done ? ', feito' : ''}`}>
                    <i aria-hidden />
                    {relativeLabel(d, today)}
                  </button>
                );
              })}
            </div>
            <span className="hint" aria-live="polite">
              {status}
            </span>
          </div>
          <label className="field">
            <span>Minutos {h.targetMinutes ? `(meta: ${h.targetMinutes})` : '(opcional)'}</span>
            <input type="number" inputMode="numeric" min={0} max={1440} value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder={h.targetMinutes ? String(h.targetMinutes) : 'opcional'} />
            {info?.value != null && <span className="hint">Deixar em branco mantém os {info.value} min já registrados.</span>}
          </label>
          <label className="field">
            <span>Nota</span>
            <textarea value={note} maxLength={500} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="Como foi? (opcional)" />
            <span className="hint num">{note.length}/500</span>
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Sheet>
  );
}

// --------------------------------------------------------------------- arquivados

function ArchivedSection({ onDelete }: { onDelete: (h: Habit) => void }) {
  const [show, setShow] = useState(false);
  const all = useApi<Habit[]>(show ? '/habits?archived=true' : null);
  const archived = (all.data ?? []).filter((h) => h.archived);
  const restore = useAction((id: string) => api(`/habits/${id}`, { method: 'PATCH', body: { archived: false } }), { success: 'Hábito restaurado' });
  // restaurar tira a linha daqui: o foco vai para a linha seguinte (ou a primeira; sem linhas, o botão de mostrar/esconder)
  const listRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const markRemoved = useFocusAfterRemoval(listRef, archived.map((h) => h.id), () => toggleRef.current);
  return (
    <div className="hb-archived">
      <button ref={toggleRef} className="btn ghost sm" aria-expanded={show} aria-controls="hb-archived-list" onClick={() => setShow((s) => !s)}>
        <Archive size={14} /> {show ? 'Esconder arquivados' : 'Ver arquivados'}
      </button>
      {show && (
        <div id="hb-archived-list">
          {all.isError ? (
            <SectionError text="Não deu para carregar os arquivados." onRetry={() => void all.refetch()} />
          ) : !all.data ? (
            <Skeleton h={52} r={14} />
          ) : archived.length === 0 ? (
            <p className="footnote secondary hb-archived-empty">Nenhum hábito arquivado. Arquivar tira o hábito da lista sem apagar o histórico.</p>
          ) : (
            <div className="list" ref={listRef}>
              {archived.map((h, i) => (
                <div key={h.id} className="row">
                  <span className="icon-tile" style={tile(colorOf(h))}>
                    <HabitIcon name={h.icon} size={16} />
                  </span>
                  <div className="grow">
                    <span className="title">{h.name}</span>
                    <span className="meta">
                      {frequencyText(h)} · {plural(h.stats.totalCheckins, 'check-in', 'check-ins')}
                    </span>
                  </div>
                  <button
                    className="btn sm"
                    aria-label={`Restaurar ${h.name}`}
                    onClick={() => restore.mutate(h.id, { onSuccess: () => markRemoved(h.id, i) })}
                    disabled={restore.isPending}
                  >
                    <ArchiveRestore size={14} aria-hidden /> Restaurar
                  </button>
                  <button className="icon-btn ghost sm" aria-label={`Excluir ${h.name}`} onClick={() => onDelete(h)}>
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DeleteHabitSheet({ habit, onClose }: { habit: Habit; onClose: () => void }) {
  const del = useAction(() => api(`/habits/${habit.id}`, { method: 'DELETE' }), { success: 'Hábito excluído', onSuccess: onClose });
  return (
    <Sheet
      title="Excluir hábito"
      onClose={onClose}
      dismissible={!del.isPending}
      footer={
        <>
          <button className="btn" onClick={onClose} disabled={del.isPending}>
            Cancelar
          </button>
          <button className="btn destructive" onClick={() => del.mutate(undefined)} disabled={del.isPending}>
            {del.isPending ? <span className="spinner" /> : 'Excluir hábito'}
          </button>
        </>
      }
    >
      <p>
        <b>{habit.name}</b> e todo o histórico ({plural(habit.stats.totalCheckins, 'check-in', 'check-ins')}) saem do app
        {habit.linkedEventId ? ', junto com o bloco dele na agenda' : ''}. Isso não pode ser desfeito.
      </p>
      {!habit.archived && <p className="footnote secondary">Se quiser só tirar da lista, use Arquivar: o histórico fica guardado.</p>}
    </Sheet>
  );
}

// --------------------------------------------------------------------- adicionar

function AddHabitSheet({ onClose, existing }: { onClose: () => void; existing: string[] }) {
  const templates = useApi<HabitTemplate[]>('/habits/templates');
  const [picked, setPicked] = useState<HabitTemplate | 'custom' | null>(null);
  // Com os modelos ainda carregando, o único botão da folha era "Personalizado" (o último item) e o foco caía nele
  // (BUG-QA-N3). Agora a folha abre com o foco no título e, quando os modelos chegam, ele passa ao primeiro modelo.
  const gridRef = useRef<HTMLDivElement>(null);
  const loaded = !!templates.data;
  const [startLoaded] = useState(loaded);
  useEffect(() => {
    if (!loaded || picked) return;
    const a = document.activeElement;
    if (a instanceof HTMLElement && a.matches('.sheet-head h2')) gridRef.current?.querySelector<HTMLElement>('.tpl')?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  return (
    <Sheet
      title={picked ? (picked === 'custom' ? 'Hábito personalizado' : picked.name) : 'Adicionar hábito'}
      onClose={onClose}
      wide
      initialFocus={startLoaded ? '.tpl' : '.sheet-head h2'}
    >
      {!picked ? (
        templates.isError ? (
          <SectionError text="Não deu para carregar os modelos." onRetry={() => void templates.refetch()} />
        ) : (
          <div className="tpl-grid" ref={gridRef}>
            {!templates.data && [0, 1, 2, 3].map((i) => <Skeleton key={i} h={64} r={14} />)}
            {(templates.data ?? []).map((t) => (
              <button key={t.key} className="tpl" onClick={() => setPicked(t)} style={{ ['--h' as string]: t.color }}>
                <span className="icon-tile lg" style={tile(t.color)}>
                  <HabitIcon name={t.icon} size={20} />
                </span>
                <span className="grow">
                  <span className="title">{t.name}</span>
                  <span className="meta">
                    {frequencyText(t)}
                    {t.targetMinutes ? ` · ${t.targetMinutes} min` : ''}
                  </span>
                </span>
                {existing.includes(t.key) && <span className="pill green">Adicionado</span>}
              </button>
            ))}
            <button className="tpl custom" onClick={() => setPicked('custom')}>
              <span className="icon-tile lg" style={tile('var(--label-2)')}>
                <Plus size={20} />
              </span>
              <span className="grow">
                <span className="title">Personalizado</span>
                <span className="meta">Crie do seu jeito</span>
              </span>
            </button>
          </div>
        )
      ) : (
        <HabitForm template={picked === 'custom' ? null : picked} onDone={onClose} onBack={() => setPicked(null)} />
      )}
    </Sheet>
  );
}

interface HabitFormState {
  name: string;
  icon: string;
  color: string;
  frequencyType: FrequencyType;
  weekdays: number[];
  timesPerWeek: number;
  targetMinutes: string;
  reminderTime: string;
  schedule: boolean;
  startTime: string;
  endTime: string;
}

const ICON_NAMES_PT: Record<string, string> = {
  languages: 'idiomas',
  dumbbell: 'haltere',
  code: 'código',
  'book-open': 'livro',
  brain: 'cérebro',
  droplet: 'gota',
  moon: 'lua',
  footprints: 'passos',
  activity: 'atividade',
  'notebook-pen': 'caderno',
  wallet: 'carteira',
  star: 'estrela',
};
const COLOR_NAMES = ['índigo', 'azul', 'azul-claro', 'turquesa', 'verde', 'amarelo', 'laranja', 'vermelho', 'rosa', 'roxo', 'marrom', 'cinza'];

function HabitForm({ template, habit, onDone, onBack }: { template?: HabitTemplate | null; habit?: Habit; onDone: () => void; onBack?: () => void }) {
  const base = habit ?? template;
  const [f, setF] = useState<HabitFormState>({
    name: base?.name ?? '',
    icon: base?.icon ?? 'star',
    color: base?.color ?? COLOR_CHOICES[4]!,
    frequencyType: base?.frequencyType ?? 'daily',
    weekdays: (habit?.weekdays ?? template?.weekdays) ?? [1, 2, 3, 4, 5],
    timesPerWeek: (habit?.timesPerWeek ?? template?.timesPerWeek) ?? 3,
    targetMinutes: String(base?.targetMinutes ?? ''),
    reminderTime: habit?.reminderTime ?? '',
    schedule: false,
    startTime: template?.suggestedTime ?? '07:00',
    endTime: '',
  });
  const [error, setError] = useState('');
  const set = <K extends keyof HabitFormState>(k: K, v: HabitFormState[K]) => setF((x) => ({ ...x, [k]: v }));

  const endDefault = () => {
    const [h, m] = f.startTime.split(':').map(Number) as [number, number];
    const total = Math.min(h * 60 + m + (Number(f.targetMinutes) || 30), 23 * 60 + 59);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  };

  const save = useAction(
    () => {
      const body = {
        name: f.name.trim(),
        icon: f.icon,
        color: f.color,
        frequencyType: f.frequencyType,
        weekdays: f.frequencyType === 'weekdays' ? f.weekdays : null,
        timesPerWeek: f.frequencyType === 'times_per_week' ? f.timesPerWeek : null,
        targetMinutes: f.targetMinutes ? Number(f.targetMinutes) : null,
        reminderTime: f.reminderTime || null,
      };
      if (habit) return api(`/habits/${habit.id}`, { method: 'PATCH', body });
      return api('/habits', {
        body: {
          ...body,
          ...(template ? { templateKey: template.key } : {}),
          ...(f.schedule ? { schedule: { startTime: f.startTime, endTime: f.endTime || endDefault(), weekdays: f.frequencyType === 'times_per_week' ? f.weekdays : undefined } } : {}),
        },
      });
    },
    { success: habit ? 'Hábito atualizado' : 'Hábito adicionado', onSuccess: onDone, silentError: true },
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!f.name.trim()) return setError('Dê um nome ao hábito.');
    if ((f.frequencyType === 'weekdays' || (f.schedule && f.frequencyType === 'times_per_week')) && f.weekdays.length === 0) return setError('Escolha os dias.');
    if (f.frequencyType === 'times_per_week' && !(Number.isInteger(f.timesPerWeek) && f.timesPerWeek >= 1 && f.timesPerWeek <= 7)) return setError('Vezes por semana: de 1 a 7.');
    save.mutate(undefined, { onError: (err) => setError((err as Error).message) });
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>Nome</span>
        <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex.: Estudar inglês" maxLength={120} />
      </label>
      <div className="form-row">
        <div className="field">
          <span id="hb-icon-label">Ícone</span>
          <div className="color-row" role="group" aria-labelledby="hb-icon-label">
            {HABIT_ICON_NAMES.map((n) => (
              <button key={n} type="button" className={`icon-pick${f.icon === n ? ' on' : ''}`} onClick={() => set('icon', n)} aria-label={ICON_NAMES_PT[n] ?? n} aria-pressed={f.icon === n} style={{ ['--h' as string]: f.color }}>
                <HabitIcon name={n} size={16} />
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span id="hb-color-label">Cor</span>
          <div className="color-row" role="radiogroup" aria-labelledby="hb-color-label">
            {COLOR_CHOICES.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={f.color === c} className="swatch" style={{ background: c }} onClick={() => set('color', c)} aria-label={COLOR_NAMES[i] ?? c} />
            ))}
          </div>
        </div>
      </div>
      <div className="field">
        <span>Frequência</span>
        <Segmented<FrequencyType>
          label="Frequência"
          value={f.frequencyType}
          onChange={(v) => set('frequencyType', v)}
          options={[
            { value: 'daily', label: 'Todo dia' },
            { value: 'weekdays', label: 'Dias da semana' },
            { value: 'times_per_week', label: 'Vezes por semana' },
          ]}
        />
        {f.frequencyType === 'weekdays' && <DayPicker value={f.weekdays} onChange={(v) => set('weekdays', v)} />}
        {f.frequencyType === 'times_per_week' && (
          <div className="hstack">
            <input className="input" type="number" min={1} max={7} value={f.timesPerWeek} onChange={(e) => set('timesPerWeek', Number(e.target.value))} style={{ width: 80 }} aria-label="Vezes por semana" />
            <span className="secondary">vezes por semana</span>
          </div>
        )}
      </div>
      <div className="form-row">
        <label className="field">
          <span>Meta diária (min)</span>
          <input type="number" min={1} max={1440} value={f.targetMinutes} onChange={(e) => set('targetMinutes', e.target.value)} placeholder="opcional" />
          <span className="hint">Com meta, o mapa mostra 5 tons: mais escuro = mais minutos.</span>
        </label>
        <label className="field">
          <span>Lembrar às</span>
          <input type="time" value={f.reminderTime} onChange={(e) => set('reminderTime', e.target.value)} />
          <span className="hint">Sem horário, o aviso vem às 20:00.</span>
        </label>
      </div>

      {!habit && (
        <div className="scope-box stack">
          <div className="spread">
            <span>
              <b>Reservar na agenda</b>
              <span className="footnote secondary"> · cria um bloco recorrente na Rotina</span>
            </span>
            <Switch checked={f.schedule} onChange={(v) => set('schedule', v)} label="Reservar na agenda" />
          </div>
          {f.schedule && (
            <>
              <div className="form-row">
                <label className="field">
                  <span>Das</span>
                  <input type="time" value={f.startTime} onChange={(e) => set('startTime', e.target.value)} />
                </label>
                <label className="field">
                  <span>Até</span>
                  <input type="time" value={f.endTime || endDefault()} onChange={(e) => set('endTime', e.target.value)} />
                </label>
              </div>
              {f.frequencyType === 'times_per_week' && (
                <div className="field">
                  <span>Em quais dias?</span>
                  <DayPicker value={f.weekdays} onChange={(v) => set('weekdays', v)} />
                </div>
              )}
            </>
          )}
        </div>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="sheet-foot" style={{ padding: 0 }}>
        {onBack && (
          <button type="button" className="btn left" onClick={onBack}>
            Voltar
          </button>
        )}
        <button className="btn primary" disabled={save.isPending}>
          {save.isPending ? <span className="spinner" /> : habit ? 'Salvar' : 'Adicionar'}
        </button>
      </div>
    </form>
  );
}

function EditHabitSheet({ habit, onClose, onDelete, onArchived }: { habit: Habit; onClose: () => void; onDelete: () => void; onArchived?: () => void }) {
  const archive = useAction(() => api(`/habits/${habit.id}`, { method: 'PATCH', body: { archived: true } }), {
    success: 'Hábito arquivado. Ele fica em “Ver arquivados”.',
    onSuccess: () => {
      onArchived?.();
      onClose();
    },
  });
  return (
    <Sheet title="Editar hábito" onClose={onClose} wide dismissible={!archive.isPending}>
      <HabitForm habit={habit} onDone={onClose} />
      <div className="danger-zone">
        <button className="btn sm" onClick={() => archive.mutate(undefined)} disabled={archive.isPending}>
          <Archive size={14} /> Arquivar
        </button>
        <button className="btn destructive sm" onClick={onDelete}>
          <Trash2 size={14} /> Excluir
        </button>
      </div>
    </Sheet>
  );
}

/** Comparação semanal sem nenhum check-in no período: diz o porquê em vez de uma grade toda apagada. */
function WeeklyEmpty({ state, weeks }: { state: 'new' | 'idle'; weeks: number }) {
  const period = weeks >= 53 ? 'no último ano' : `nas últimas ${weeks} semanas`;
  return (
    <Empty icon={<HabitsIcon size={22} />} title={state === 'new' ? 'Ainda não há semanas registradas' : `Nenhum check-in ${period}`}>
      {state === 'new'
        ? 'Marque um hábito como feito e a comparação semana a semana começa a aparecer aqui.'
        : 'Marque um hábito como feito nesta semana para a comparação voltar a aparecer, ou aumente o período.'}
    </Empty>
  );
}
