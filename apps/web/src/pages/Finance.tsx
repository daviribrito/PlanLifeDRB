import { ArrowDownLeft, ArrowUpRight, Calculator, ChartPie, PiggyBank, ReceiptText, Plus, Target, Trash2, TriangleAlert, Wallet } from 'lucide-react';
import { useEffect, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { Account, FinanceSummary, Goal, GoalStatus, MonthReport, Transaction } from '../api/types';
import { SpendDonut } from '../components/home/charts';
import { CountUp } from '../components/home/kpi';
import { PageHeader } from '../components/PageHeader';
import { Rings } from '../components/Rings';
import { Bar, Empty, MiniRing, Segmented, Sheet, Skeleton } from '../components/ui';
import { cashflowAxis, cashflowBars, goalMeterText, goalProgress, kpiTiles, type CashflowMonth, type KpiTile } from '../lib/finance-calc';
import { GOALS_ANCHOR } from '../lib/notification-link';
import { brDate, centsToInput, monthName, money, moneyEcho, moneyRound, parseMoney, shortDate } from '../lib/format';
import { topSlices } from '../lib/home-calc';

const ACCOUNT_LABEL: Record<Account['type'], string> = {
  checking: 'Conta corrente',
  savings: 'Poupança',
  investment: 'Investimentos',
  reserve: 'Reserva',
  cash: 'Dinheiro',
};
const GOAL_KINDS: Record<string, string> = {
  emergency_reserve: 'Reserva de emergência',
  purchase: 'Compra',
  investment: 'Investimento',
  travel: 'Viagem',
  debt: 'Quitar dívida',
  education: 'Educação',
  other: 'Outro',
};
const STATUS: Record<GoalStatus, { label: string; cls: string }> = {
  completed: { label: 'Concluída', cls: 'green' },
  on_track: { label: 'No ritmo', cls: 'green' },
  behind: { label: 'Atrasada', cls: 'amber' },
  overdue: { label: 'Prazo vencido', cls: 'red' },
  no_deadline: { label: 'Sem prazo', cls: '' },
};

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type SheetState =
  | { kind: 'tx'; tx?: Transaction; type?: 'income' | 'expense' }
  | { kind: 'account'; account?: Account }
  | { kind: 'goal'; goal?: Goal }
  | { kind: 'contrib'; goal: Goal }
  | { kind: 'budget'; month: string; category?: string; limitCents?: number | null }
  | null;

export function FinancePage() {
  const summary = useApi<FinanceSummary>('/finance/summary');
  const cashflow = useApi<CashflowMonth[]>('/finance/reports/cashflow?months=6');
  const goals = useApi<Goal[]>('/finance/goals');
  const [txType, setTxType] = useState<'all' | 'income' | 'expense'>('all');
  const txs = useApi<Transaction[]>(`/finance/transactions?limit=40${txType !== 'all' ? `&type=${txType}` : ''}`);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [showAll, setShowAll] = useState(false);
  const s = summary.data;
  // Link dos avisos de meta (/financas#metas): rola até "Metas e objetivos" quando a seção aparece.
  const { hash } = useLocation();
  const goalsReady = !!s && goals.data !== undefined;
  useEffect(() => {
    if (hash !== `#${GOALS_ANCHOR}` || !goalsReady) return;
    document.getElementById(GOALS_ANCHOR)?.scrollIntoView({ block: 'start' });
  }, [hash, goalsReady]);

  return (
    <main className="page finance fin">
      <PageHeader
        title="Finanças"
        sub={<span className="cap">{s ? monthName(s.month.month) : ' '}</span>}
        actions={
          <>
            <button className="btn glass" onClick={() => setSheet({ kind: 'goal' })}>
              <Target size={16} /> Nova meta
            </button>
            <button className="btn ink" onClick={() => setSheet({ kind: 'tx', type: 'expense' })}>
              <Plus size={16} /> Lançamento
            </button>
          </>
        }
      />

      {summary.isError && !s ? (
        <section className="card rt-error" role="alert">
          <TriangleAlert size={18} aria-hidden />
          <span className="grow">Não deu para carregar suas finanças agora.</span>
          <button className="btn sm" onClick={() => void summary.refetch()}>
            Tentar de novo
          </button>
        </section>
      ) : !s ? (
        <div aria-busy="true" aria-label="Carregando finanças">
          <div className="kpi-band fin-kpi">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="kpi kpi-skeleton" style={{ ['--i' as string]: i } as CSSProperties}>
                <Skeleton h={14} w="55%" />
                <Skeleton h={34} w="60%" />
                <Skeleton h={12} w="40%" />
              </div>
            ))}
          </div>
          <div className="fin-top">
            <Skeleton h={220} r={22} />
            <Skeleton h={220} r={22} />
            <Skeleton h={220} r={22} />
          </div>
        </div>
      ) : (
        <>
          <section className="kpi-band fin-kpi" aria-label="Resumo das finanças">
            {kpiTiles(s).map((t, i) => (
              <FinTile key={t.key} tile={t} index={i} />
            ))}
          </section>

          <section className="fin-top">
            {/* Saldo + contas */}
            <article className="card fin-card" style={{ ['--i' as string]: 4 } as CSSProperties}>
              <div className="card-head">
                <h3>
                  <span className="module" style={{ color: 'var(--c-finance)' }}>
                    <Wallet size={14} /> Saldo total
                  </span>
                </h3>
                <button className="btn plain sm" onClick={() => setSheet({ kind: 'account' })}>
                  <Plus size={14} /> Conta
                </button>
              </div>
              <strong className="big-money num">{money(s.totalBalanceCents)}</strong>
              {s.accounts.length === 0 ? (
                <p className="secondary callout" style={{ marginTop: 12 }}>
                  Cadastre suas contas para ver o saldo consolidado.
                </p>
              ) : (
                <ul className="acc-list">
                  {s.accounts.map((a) => (
                    <li key={a.id}>
                      <button onClick={() => setSheet({ kind: 'account', account: a })}>
                        <span className="grow">
                          <span className="title">{a.name}</span>
                          <span className="meta">{ACCOUNT_LABEL[a.type]}</span>
                        </span>
                        <span className={`num ${a.balanceCents < 0 ? 'danger-text' : ''}`}>{money(a.balanceCents)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            {/* Reserva */}
            <article className="card fin-card reserve-card" style={{ ['--i' as string]: 5 } as CSSProperties}>
              <div className="card-head">
                <h3>
                  <span className="module" style={{ color: 'var(--c-finance)' }}>
                    <PiggyBank size={14} /> Reserva de emergência
                  </span>
                </h3>
              </div>
              <div className="reserve-body">
                <Rings size={128} stroke={14} rings={[{ value: s.reserve.percentOfRecommended ?? 0, color: 'var(--c-finance-ring)', label: 'Reserva' }]} />
                <div className="ring-legend">
                  <div className="item">
                    <span className="label">Guardado</span>
                    <span className="value num">{moneyRound(s.reserve.reserveCents)}</span>
                  </div>
                  <div className="item">
                    <span className="label">Cobertura</span>
                    <span className="value num">{s.reserve.coverageMonths !== null ? `${s.reserve.coverageMonths.toLocaleString('pt-BR')} meses` : '—'}</span>
                  </div>
                </div>
              </div>
              <p className="footnote secondary">
                {s.reserve.avgMonthlyExpenseCents > 0
                  ? `Recomendado: ${s.reserve.recommendedMonths} meses de despesas (${moneyRound(s.reserve.recommendedCents)}), com base no seu gasto médio de ${moneyRound(s.reserve.avgMonthlyExpenseCents)}/mês.`
                  : 'Lance suas despesas para calcular quantos meses sua reserva cobre. Crie uma meta do tipo “Reserva de emergência” para acompanhar.'}
              </p>
            </article>

            {/* Mês */}
            <article className="card fin-card" style={{ ['--i' as string]: 6 } as CSSProperties}>
              <div className="card-head">
                <h3>Este mês</h3>
                {s.month.savingsRate !== null && <span className={`pill ${s.month.savingsRate >= 0 ? 'green' : 'red'} num`}>poupou {s.month.savingsRate}%</span>}
              </div>
              <div className="io-rows">
                <div>
                  <span className="io-ic in">
                    <ArrowDownLeft size={16} />
                  </span>
                  <span className="grow secondary">Entradas</span>
                  <b className="num">{money(s.month.incomeCents)}</b>
                </div>
                <div>
                  <span className="io-ic out">
                    <ArrowUpRight size={16} />
                  </span>
                  <span className="grow secondary">Saídas</span>
                  <b className="num">{money(s.month.expenseCents)}</b>
                </div>
                <div className="net">
                  <span className="grow">Resultado</span>
                  <b className={`num ${s.month.netCents < 0 ? 'danger-text' : ''}`}>{money(s.month.netCents)}</b>
                </div>
              </div>
            </article>
          </section>

          <section className="fin-mid">
            <article className="card fin-card" aria-labelledby="fin-cf-title">
              <div className="card-head">
                <h3 id="fin-cf-title">Fluxo de caixa</h3>
                <span className="footnote tertiary">últimos 6 meses</span>
              </div>
              {cashflow.isError ? (
                <InlineError onRetry={() => void cashflow.refetch()} />
              ) : cashflow.data ? (
                <CashflowBars data={cashflow.data} />
              ) : (
                <Skeleton h={236} r={14} />
              )}
            </article>
          </section>

          <section className="fin-cats">
            <SpendCard report={s.month} />
            <BudgetCard report={s.month} onEdit={(category, limitCents) => setSheet({ kind: 'budget', month: s.month.month, category, limitCents })} />
          </section>

          {/* Metas */}
          <div className="section-title" id={GOALS_ANCHOR}>
            <h2>Metas e objetivos</h2>
            <button className="btn plain sm" onClick={() => setSheet({ kind: 'goal' })}>
              Nova meta
            </button>
          </div>
          {(goals.data ?? []).length === 0 ? (
            <div className="card">
              <Empty icon={<Target size={24} />} title="Nenhuma meta ainda" action={<button className="btn tinted sm" onClick={() => setSheet({ kind: 'goal' })}>Criar meta</button>}>
                Defina um objetivo (reserva, viagem, notebook…) e veja quanto guardar por mês para chegar lá no prazo.
              </Empty>
            </div>
          ) : (
            <div className="goal-cards">
              {goals.data!.map((g) => (
                <GoalCard key={g.id} goal={g} onContribute={() => setSheet({ kind: 'contrib', goal: g })} onEdit={() => setSheet({ kind: 'goal', goal: g })} />
              ))}
            </div>
          )}

          {/* Lançamentos + simulador */}
          <section className="fin-bottom">
            <div>
              <div className="section-title">
                <h2>Lançamentos</h2>
                <Segmented
                  label="Filtrar lançamentos"
                  value={txType}
                  onChange={setTxType}
                  options={[
                    { value: 'all', label: 'Todos' },
                    { value: 'income', label: 'Entradas' },
                    { value: 'expense', label: 'Saídas' },
                  ]}
                />
              </div>
              {(txs.data ?? []).length === 0 ? (
                <div className="card">
                  <Empty icon={<ReceiptText size={24} />} title="Sem lançamentos">
                    Registre entradas e saídas para alimentar o resumo, o orçamento e a reserva.
                  </Empty>
                </div>
              ) : (
                <div className="list fin-tx">
                  {txs.data!.slice(0, showAll ? undefined : 10).map((t) => (
                    <button key={t.id} className="row" onClick={() => setSheet({ kind: 'tx', tx: t })}>
                      <span className={`io-ic ${t.type === 'income' ? 'in' : 'out'}`}>{t.type === 'income' ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</span>
                      <span className="grow">
                        <span className="title" style={{ display: 'block' }}>
                          {t.description || t.category}
                        </span>
                        <span className="meta">
                          {t.category} · {shortDate(t.date)}
                        </span>
                      </span>
                      <span className={`trail ${t.type === 'income' ? 'pos' : ''}`}>
                        {t.type === 'income' ? '+' : '−'}
                        {money(t.amountCents)}
                      </span>
                    </button>
                  ))}
                  {txs.data!.length > 10 && (
                    <button className="row show-more" onClick={() => setShowAll(!showAll)}>
                      {showAll ? 'Mostrar menos' : `Ver mais ${txs.data!.length - 10} lançamentos`}
                    </button>
                  )}
                </div>
              )}
            </div>
            <Simulator />
          </section>
        </>
      )}

      {sheet?.kind === 'tx' && <TxSheet tx={sheet.tx} type={sheet.type} accounts={s?.accounts ?? []} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'account' && <AccountSheet account={sheet.account} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'goal' && <GoalSheet goal={sheet.goal} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'contrib' && <ContribSheet goal={sheet.goal} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'budget' && <BudgetSheet month={sheet.month} category={sheet.category} limitCents={sheet.limitCents} onClose={() => setSheet(null)} />}
    </main>
  );
}

// --------------------------------------------------------------------- faixa KPI

const TILE_ICON = { balance: Wallet, income: ArrowDownLeft, expense: ArrowUpRight, reserve: PiggyBank } as const;

/** Tile da faixa KPI (mesma base visual do `.kpi` do Início; tom pastel por significado, saldo em vidro neutro). */
function FinTile({ tile: t, index }: { tile: KpiTile; index: number }) {
  const Icon = TILE_ICON[t.key];
  return (
    <article className="kpi fin-tile" data-tone={t.tone} style={{ ['--i' as string]: index } as CSSProperties}>
      <h3 className="kpi-label fin-tile-label">
        <Icon size={14} aria-hidden /> {t.label}
      </h3>
      <p className={`kpi-num num${t.sign ? ` fin-${t.sign}` : ''}`}>
        {t.cents !== null ? <CountUp value={t.cents} format={(n) => moneyRound(Math.round(n))} /> : t.value}
      </p>
      <p className="kpi-caption">{t.secondary}</p>
    </article>
  );
}

function InlineError({ onRetry }: { onRetry: () => void }) {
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

// --------------------------------------------------------------------- fluxo de caixa

/**
 * Entradas × saídas por mês: barras hachuradas nas cores das séries; a "lente" (coluna em foco) deixa as barras
 * sólidas e mostra a pílula de tinta com mês, entradas e saídas. Uma parada no Tab; setas, Home e End trocam de mês
 * (aria-live). Tabela sr-only com os 6 meses. Mesmo padrão do Saldo mensal do Início e dos gráficos de Hábitos.
 */
function CashflowBars({ data }: { data: CashflowMonth[] }) {
  const { top, ticks } = cashflowAxis(data);
  const bars = cashflowBars(data, top);
  const n = bars.length;
  const [focus, setFocus] = useState(n - 1);
  const [said, setSaid] = useState('');
  const f = Math.max(0, Math.min(n - 1, focus));
  const active = bars[f];
  if (!active) return null;
  const allEmpty = bars.every((b) => b.empty);
  const go = (i: number) => {
    const next = Math.max(0, Math.min(n - 1, i));
    setFocus(next);
    setSaid(bars[next]!.describe);
  };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, number> = { ArrowLeft: f - 1, ArrowRight: f + 1, ArrowDown: f - 1, ArrowUp: f + 1, Home: 0, End: n - 1 };
    if (!(e.key in map)) return;
    e.preventDefault();
    go(map[e.key]!);
  };
  const pct = (v: number) => `${v.toFixed(2)}%`;
  const tipAt = Math.min(78, Math.max(active.inPct, active.outPct));
  const edge = f === 0 ? ' start' : f === n - 1 ? ' end' : '';

  return (
    <div className="cf-chart">
      <div className="cf-legend" aria-hidden>
        <span>
          <i className="in" /> Entradas
        </span>
        <span>
          <i className="out" /> Saídas
        </span>
      </div>
      <div className="cf-frame">
        <div className="cf-y" aria-hidden>
          {ticks.map((t) => (
            <span key={t} style={{ bottom: pct((t / top) * 100) }}>
              {moneyRound(t)}
            </span>
          ))}
        </div>
        <div
          className="cf-plot"
          tabIndex={0}
          role="group"
          aria-roledescription="gráfico de barras"
          aria-label={`Fluxo de caixa dos últimos ${n} meses. Em foco: ${active.describe}. Use as setas para trocar de mês.`}
          onKeyDown={onKey}
          onMouseLeave={() => setFocus(n - 1)}
        >
          <div className="cf-area">
            {ticks.map((t) => (
              <span key={t} className={`cf-grid${t === 0 ? ' zero' : ''}`} style={{ bottom: pct((t / top) * 100) }} aria-hidden />
            ))}
            <span className="cf-lens" style={{ left: pct((f / n) * 100), width: pct(100 / n) }} aria-hidden />
            {bars.map((b, i) => (
              <span
                key={b.month}
                className={`cf-col${i === f ? ' on' : ''}${b.empty ? ' empty' : ''}`}
                style={{ left: pct((i / n) * 100), width: pct(100 / n), animationDelay: `${160 + i * 45}ms` } as CSSProperties}
                onMouseEnter={() => setFocus(i)}
                onClick={() => go(i)}
                aria-hidden
              >
                <i className="in" style={{ ['--h' as string]: pct(Math.max(b.incomeCents > 0 ? 1.5 : 0, b.inPct)) } as CSSProperties} />
                <i className="out" style={{ ['--h' as string]: pct(Math.max(b.expenseCents > 0 ? 1.5 : 0, b.outPct)) } as CSSProperties} />
              </span>
            ))}
            {!allEmpty && (
              <span className={`cf-tip${edge}`} style={{ left: pct(((f + 0.5) / n) * 100), bottom: `calc(${pct(tipAt)} + 10px)` }} aria-hidden>
                <b className="cap">{monthName(active.month)}</b>
                {active.empty ? (
                  <span>sem lançamentos</span>
                ) : (
                  <>
                    <span>
                      <i className="in" /> <span className="num">{moneyRound(active.incomeCents)}</span>
                    </span>
                    <span>
                      <i className="out" /> <span className="num">{moneyRound(active.expenseCents)}</span>
                    </span>
                  </>
                )}
              </span>
            )}
            {allEmpty && <p className="cf-empty footnote secondary">Sem lançamentos nos últimos meses.</p>}
          </div>
          <div className="cf-labels" aria-hidden>
            {bars.map((b, i) => (
              <span key={b.month} className={i === f ? 'on' : undefined}>
                {b.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      <div className="sr-only">
        <table>
          <caption>Fluxo de caixa dos últimos {n} meses</caption>
          <thead>
            <tr>
              <th>Mês</th>
              <th>Entradas</th>
              <th>Saídas</th>
              <th>Saldo</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.month}>
                <th>{monthName(b.month)}</th>
                <td>{moneyRound(b.incomeCents)}</td>
                <td>{moneyRound(b.expenseCents)}</td>
                <td>{moneyRound(b.netCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------- gastos por categoria

function SpendCard({ report }: { report: MonthReport }) {
  const slices = topSlices(report.categories.filter((c) => c.spentCents > 0).map((c) => ({ label: c.category, cents: c.spentCents })));
  return (
    <article className="card fin-card">
      <div className="card-head">
        <h3>
          <span className="module" style={{ color: 'var(--c-finance)' }}>
            <ChartPie size={14} /> Gastos por categoria
          </span>
        </h3>
        <span className="footnote tertiary cap">{monthName(report.month)}</span>
      </div>
      {slices.length === 0 ? (
        <Empty icon={<ChartPie size={24} />} title="Nenhum gasto neste mês">
          As saídas que você lançar aparecem aqui divididas por categoria.
        </Empty>
      ) : (
        <SpendDonut slices={slices} />
      )}
    </article>
  );
}

// --------------------------------------------------------------------- orçamento

function BudgetCard({ report, onEdit }: { report: MonthReport; onEdit: (category?: string, limit?: number | null) => void }) {
  return (
    <article className="card fin-card">
      <div className="card-head">
        <h3>Orçamento do mês</h3>
        <button className="btn plain sm" onClick={() => onEdit()}>
          <Plus size={14} /> Limite
        </button>
      </div>
      {report.categories.length === 0 ? (
        <p className="secondary callout">Defina limites por categoria (Alimentação, Lazer…) e acompanhe quanto já foi usado.</p>
      ) : (
        <ul className="budget-list">
          {report.categories.map((c) => (
            <li key={c.category}>
              <button onClick={() => onEdit(c.category, c.limitCents)}>
                <div className="spread">
                  <span className="title">{c.category}</span>
                  <span className="num footnote">
                    <b>{moneyRound(c.spentCents)}</b>
                    <span className="secondary">{c.limitCents ? ` de ${moneyRound(c.limitCents)}` : ' · sem limite'}</span>
                  </span>
                </div>
                {c.limitCents ? (
                  <Bar value={c.percentUsed ?? 0} color={c.status === 'over' ? 'var(--c-red-ring)' : c.status === 'warning' ? 'var(--c-vault-ring)' : 'var(--c-finance-ring)'} />
                ) : null}
                {c.status === 'over' && <span className="caption danger-text">Estourou em {moneyRound(c.spentCents - (c.limitCents ?? 0))}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

// --------------------------------------------------------------------- metas

function GoalCard({ goal: g, onContribute, onEdit }: { goal: Goal; onContribute: () => void; onEdit: () => void }) {
  const st = STATUS[g.progress.status];
  const color = g.progress.status === 'behind' || g.progress.status === 'overdue' ? 'var(--c-vault-ring)' : 'var(--c-finance-ring)';
  const m = goalProgress(g);
  return (
    <article className="card goal-card fin-card">
      <button className="gc-head" onClick={onEdit} aria-label={`Editar meta ${g.name}`}>
        <MiniRing value={g.progress.percent} color={color} size={52} stroke={7} />
        <span className="grow">
          <span className="title3">{g.name}</span>
          <span className="meta gc-meta">
            {st.label && <span className={`pill ${st.cls}`}>{st.label}</span>}
            {GOAL_KINDS[g.kind] ?? g.kind}
            {g.deadline && ` · até ${brDate(g.deadline)}`}
          </span>
        </span>
      </button>
      <div className="gc-nums">
        <div>
          <span>Guardado</span>
          <b className="num">{moneyRound(g.progress.savedCents)}</b>
        </div>
        <div>
          <span>Falta</span>
          <b className="num">{moneyRound(g.progress.remainingCents)}</b>
        </div>
        <div>
          <span>{g.progress.requiredMonthlyCents !== null ? 'Por mês' : 'Ritmo atual'}</span>
          <b className="num">{moneyRound(g.progress.requiredMonthlyCents ?? g.progress.avgMonthlyCents)}</b>
        </div>
      </div>
      <div className="fin-meter" style={{ ['--m' as string]: color, ['--p' as string]: `${m.percent}%` } as CSSProperties}>
        <div className="fin-meter-head">
          <span className="footnote secondary">{goalMeterText(m)}</span>
          <b className="num">{m.percent}%</b>
        </div>
        <div className="fin-meter-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.percent} aria-valuetext={`${m.percent}% da meta. ${goalMeterText(m)}`} aria-label={`Progresso de ${g.name}`}>
          <i />
        </div>
      </div>
      <div className="spread">
        <span className="footnote secondary">
          {g.progress.status === 'completed'
            ? 'Meta alcançada'
            : g.progress.projectedCompletion
              ? `No ritmo atual, chega em ${shortDate(g.progress.projectedCompletion)}`
              : 'Faça um aporte para projetar a data'}
        </span>
        <button className="btn tinted sm" onClick={onContribute}>
          <Plus size={14} /> Aporte
        </button>
      </div>
    </article>
  );
}

// --------------------------------------------------------------------- simulador

function Simulator() {
  const [f, setF] = useState({ initial: '0', monthly: '500', rate: '10', target: '20000' });
  const [res, setRes] = useState<{ monthsToTarget: number | null; finalCents: number; totalInterestCents: number } | null>(null);
  const run = useAction(
    () =>
      api<{ monthsToTarget: number | null; finalCents: number; totalInterestCents: number }>('/finance/simulate', {
        body: {
          initialCents: parseMoney(f.initial) ?? 0,
          monthlyCents: parseMoney(f.monthly) ?? 0,
          annualRatePercent: Number(f.rate.replace(',', '.')) || 0,
          targetCents: parseMoney(f.target) ?? undefined,
        },
      }),
    { onSuccess: setRes },
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const years = res?.monthsToTarget ? Math.floor(res.monthsToTarget / 12) : 0;
  const months = res?.monthsToTarget ? res.monthsToTarget % 12 : 0;
  return (
    <div>
      <div className="section-title">
        <h2>Simulador</h2>
      </div>
      <form
        className="card fin-card form fin-sim"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate(undefined);
        }}
      >
        <p className="footnote secondary">Quanto tempo até chegar a um valor, guardando todo mês com rendimento.</p>
        <div className="form-row">
          <SimField label="Tenho hoje" unit="R$" value={f.initial} onChange={set('initial')} />
          <SimField label="Guardo por mês" unit="R$" value={f.monthly} onChange={set('monthly')} />
        </div>
        <div className="form-row">
          <SimField label="Rende ao ano" unit="%" after value={f.rate} onChange={set('rate')} />
          <SimField label="Quero chegar a" unit="R$" value={f.target} onChange={set('target')} />
        </div>
        <button className="btn ink" disabled={run.isPending}>
          <Calculator size={16} /> Calcular
        </button>
        {res && (
          <div className="sim-result" aria-live="polite">
            {res.monthsToTarget !== null ? (
              <>
                <strong className="title2">
                  {years > 0 && `${years} ano${years > 1 ? 's' : ''}`}
                  {years > 0 && months > 0 && ' e '}
                  {months > 0 && `${months} ${months > 1 ? 'meses' : 'mês'}`}
                  {res.monthsToTarget === 0 && 'Você já tem esse valor'}
                </strong>
                <span className="footnote secondary">
                  para chegar a {money(parseMoney(f.target) ?? 0)}, sendo {moneyRound(res.totalInterestCents)} de rendimento.
                </span>
              </>
            ) : (
              <span className="secondary">Com esse aporte não chega à meta em 50 anos. Aumente o valor mensal.</span>
            )}
          </div>
        )}
      </form>
    </div>
  );
}

/** Campo do simulador: input do design system (44px, raio 14) com a unidade dentro do campo. */
function SimField({ label, unit, after, value, onChange }: { label: string; unit: string; after?: boolean; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className={`fin-sim-input${after ? ' after' : ''}`}>
        <span className="unit" aria-hidden>
          {unit}
        </span>
        <input className="input num" inputMode="decimal" value={value} onChange={onChange} aria-label={`${label} (${unit === '%' ? 'percentual' : 'reais'})`} />
      </span>
      {unit === 'R$' && <MoneyEcho value={value} />}
    </label>
  );
}

// --------------------------------------------------------------------- folhas

function MoneyField({ label, value, onChange, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <div className="money-input">
        <span>R$</span>
        <input inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} placeholder="0,00" autoFocus={autoFocus} />
      </div>
      <MoneyEcho value={value} />
    </label>
  );
}

/** Mostra embaixo do campo como o valor será gravado ("1.500" → R$ 1.500,00) ou avisa que não entendeu. */
function MoneyEcho({ value }: { value: string }) {
  const echo = moneyEcho(value);
  if (!echo) return null;
  return (
    <span className={`hint${echo.invalid ? ' danger' : ''}`} aria-live="polite">
      {echo.text}
    </span>
  );
}

function TxSheet({ tx, type, accounts, onClose }: { tx?: Transaction; type?: 'income' | 'expense'; accounts: Account[]; onClose: () => void }) {
  const cats = useApi<{ expense: string[]; income: string[] }>('/finance/categories');
  const [f, setF] = useState({
    type: tx?.type ?? type ?? 'expense',
    amount: tx ? centsToInput(tx.amountCents) : '',
    category: tx?.category ?? '',
    description: tx?.description ?? '',
    date: tx?.date ?? todayLocal(),
    accountId: tx?.accountId ?? accounts[0]?.id ?? '',
  });
  const [error, setError] = useState('');
  const options = cats.data?.[f.type] ?? [];
  const save = useAction(
    () => {
      const body = {
        type: f.type,
        amountCents: parseMoney(f.amount),
        category: f.category || options[0] || 'Outros',
        description: f.description || null,
        date: f.date,
        accountId: f.accountId || null,
      };
      return tx ? api(`/finance/transactions/${tx.id}`, { method: 'PATCH', body }) : api('/finance/transactions', { body });
    },
    { success: tx ? 'Lançamento atualizado' : 'Lançamento registrado', onSuccess: onClose, silentError: true },
  );
  const del = useAction(() => api(`/finance/transactions/${tx!.id}`, { method: 'DELETE' }), { success: 'Lançamento excluído', onSuccess: onClose });

  return (
    <Sheet
      title={tx ? 'Lançamento' : 'Novo lançamento'}
      onClose={onClose}
      footer={
        <>
          {tx && (
            <button className="btn destructive left" onClick={() => del.mutate(undefined)}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn primary"
            disabled={save.isPending}
            onClick={() => {
              setError('');
              if (!parseMoney(f.amount) || parseMoney(f.amount)! <= 0) return setError('Informe um valor maior que zero.');
              save.mutate(undefined, { onError: (e) => setError(e.message) });
            }}
          >
            Salvar
          </button>
        </>
      }
    >
      <div className="form">
        <Segmented
          label="Tipo"
          value={f.type}
          onChange={(v) => setF({ ...f, type: v, category: '' })}
          options={[
            { value: 'expense', label: 'Saída' },
            { value: 'income', label: 'Entrada' },
          ]}
        />
        <MoneyField label="Valor" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} autoFocus />
        <div className="form-row">
          <label className="field">
            <span>Categoria</span>
            <select value={f.category || options[0] || ''} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {[...new Set([...(f.category ? [f.category] : []), ...options])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Data</span>
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>Descrição</span>
          <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Ex.: Mercado, Salário" />
        </label>
        {accounts.length > 0 && (
          <label className="field">
            <span>Conta</span>
            <select value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })}>
              <option value="">Nenhuma</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && <p className="form-error">{error}</p>}
      </div>
    </Sheet>
  );
}

function AccountSheet({ account, onClose }: { account?: Account; onClose: () => void }) {
  const [f, setF] = useState({ name: account?.name ?? '', type: account?.type ?? 'checking', initial: account ? centsToInput(account.initialBalanceCents) : '' });
  const save = useAction(
    () => {
      const body = { name: f.name, type: f.type, initialBalanceCents: parseMoney(f.initial) ?? 0 };
      return account ? api(`/finance/accounts/${account.id}`, { method: 'PATCH', body }) : api('/finance/accounts', { body });
    },
    { success: 'Conta salva', onSuccess: onClose },
  );
  const del = useAction(() => api(`/finance/accounts/${account!.id}`, { method: 'DELETE' }), { success: 'Conta excluída', onSuccess: onClose });
  return (
    <Sheet
      title={account ? 'Conta' : 'Nova conta'}
      onClose={onClose}
      footer={
        <>
          {account && (
            <button className="btn destructive left" onClick={() => confirm('Excluir a conta? Os lançamentos ficam sem conta.') && del.mutate(undefined)}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={!f.name.trim() || save.isPending} onClick={() => save.mutate(undefined)}>
            Salvar
          </button>
        </>
      }
    >
      <div className="form">
        <label className="field">
          <span>Nome</span>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Nubank, Carteira" />
        </label>
        <label className="field">
          <span>Tipo</span>
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Account['type'] })}>
            {Object.entries(ACCOUNT_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <MoneyField label="Saldo inicial" value={f.initial} onChange={(v) => setF({ ...f, initial: v })} />
      </div>
    </Sheet>
  );
}

function GoalSheet({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const [f, setF] = useState({
    name: goal?.name ?? '',
    kind: goal?.kind ?? 'emergency_reserve',
    target: goal ? centsToInput(goal.targetCents) : '',
    deadline: goal?.deadline ?? '',
    initial: '',
  });
  const [error, setError] = useState('');
  const save = useAction(
    () => {
      const body = { name: f.name, kind: f.kind, targetCents: parseMoney(f.target), deadline: f.deadline || null };
      return goal
        ? api(`/finance/goals/${goal.id}`, { method: 'PATCH', body })
        : api('/finance/goals', { body: { ...body, ...(parseMoney(f.initial) ? { initialCents: parseMoney(f.initial) } : {}) } });
    },
    { success: 'Meta salva', onSuccess: onClose, silentError: true },
  );
  const del = useAction(() => api(`/finance/goals/${goal!.id}`, { method: 'DELETE' }), { success: 'Meta excluída', onSuccess: onClose });
  return (
    <Sheet
      title={goal ? 'Editar meta' : 'Nova meta'}
      onClose={onClose}
      footer={
        <>
          {goal && (
            <button className="btn destructive left" onClick={() => confirm(`Excluir a meta "${goal.name}" e os aportes?`) && del.mutate(undefined)}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setError('');
              if (!f.name.trim()) return setError('Dê um nome à meta.');
              if (!parseMoney(f.target)) return setError('Informe o valor da meta.');
              save.mutate(undefined, { onError: (e) => setError(e.message) });
            }}
          >
            Salvar
          </button>
        </>
      }
    >
      <div className="form">
        <label className="field">
          <span>Nome</span>
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Ex.: Reserva de 6 meses, Notebook novo" />
        </label>
        <div className="form-row">
          <label className="field">
            <span>Tipo</span>
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              {Object.entries(GOAL_KINDS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Prazo (opcional)</span>
            <input type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
          </label>
        </div>
        <div className="form-row">
          <MoneyField label="Valor da meta" value={f.target} onChange={(v) => setF({ ...f, target: v })} />
          {!goal && <MoneyField label="Já tenho guardado" value={f.initial} onChange={(v) => setF({ ...f, initial: v })} />}
        </div>
        {error && <p className="form-error">{error}</p>}
      </div>
    </Sheet>
  );
}

function ContribSheet({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const [f, setF] = useState({ amount: goal.progress.requiredMonthlyCents ? centsToInput(goal.progress.requiredMonthlyCents) : '', withdraw: false, note: '', date: todayLocal() });
  const [error, setError] = useState('');
  const save = useAction(
    () => {
      const v = parseMoney(f.amount) ?? 0;
      return api(`/finance/goals/${goal.id}/contributions`, { body: { amountCents: f.withdraw ? -v : v, note: f.note || null, date: f.date } });
    },
    { success: (r: unknown) => ((r as Goal).progress.status === 'completed' ? 'Meta alcançada!' : 'Aporte registrado'), onSuccess: onClose, silentError: true },
  );
  const delC = useAction((cid: string) => api(`/finance/goals/${goal.id}/contributions/${cid}`, { method: 'DELETE' }), { success: 'Aporte removido' });
  return (
    <Sheet
      title={goal.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setError('');
              if (!parseMoney(f.amount)) return setError('Informe um valor.');
              save.mutate(undefined, { onError: (e) => setError(e.message) });
            }}
          >
            {f.withdraw ? 'Registrar retirada' : 'Registrar aporte'}
          </button>
        </>
      }
    >
      <div className="form">
        <Segmented
          label="Tipo de movimento"
          value={f.withdraw ? 'out' : 'in'}
          onChange={(v) => setF({ ...f, withdraw: v === 'out' })}
          options={[
            { value: 'in', label: 'Aporte' },
            { value: 'out', label: 'Retirada' },
          ]}
        />
        <div className="form-row">
          <MoneyField label="Valor" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} autoFocus />
          <label className="field">
            <span>Data</span>
            <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>Observação</span>
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </label>
        {error && <p className="form-error">{error}</p>}
        {goal.contributions.length > 0 && (
          <div>
            <p className="list-group-head" style={{ padding: '8px 0' }}>
              Histórico
            </p>
            <ul className="contrib-list">
              {goal.contributions.slice(0, 8).map((c) => (
                <li key={c.id}>
                  <span className="num secondary">{brDate(c.date)}</span>
                  <span className="grow">{c.note}</span>
                  <b className={`num ${c.amountCents < 0 ? 'danger-text' : ''}`}>{money(c.amountCents)}</b>
                  <button className="icon-btn ghost sm" aria-label="Remover aporte" onClick={() => delC.mutate(c.id)}>
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function BudgetSheet({ month, category, limitCents, onClose }: { month: string; category?: string; limitCents?: number | null; onClose: () => void }) {
  const cats = useApi<{ expense: string[] }>('/finance/categories');
  const [f, setF] = useState({ category: category ?? '', limit: limitCents ? centsToInput(limitCents) : '' });
  const save = useAction(() => api('/finance/budgets', { method: 'PUT', body: { month, category: f.category || cats.data?.expense[0], limitCents: parseMoney(f.limit) } }), {
    success: 'Limite salvo',
    onSuccess: onClose,
  });
  const del = useAction(() => api(`/finance/budgets/${month}/${encodeURIComponent(category!)}`, { method: 'DELETE' }), { success: 'Limite removido', onSuccess: onClose });
  return (
    <Sheet
      title={`Limite · ${monthName(month)}`}
      onClose={onClose}
      footer={
        <>
          {limitCents ? (
            <button className="btn destructive left" onClick={() => del.mutate(undefined)}>
              Remover limite
            </button>
          ) : null}
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" disabled={!parseMoney(f.limit)} onClick={() => save.mutate(undefined)}>
            Salvar
          </button>
        </>
      }
    >
      <div className="form">
        <label className="field">
          <span>Categoria</span>
          <select value={f.category || cats.data?.expense[0] || ''} onChange={(e) => setF({ ...f, category: e.target.value })} disabled={!!category}>
            {[...new Set([...(category ? [category] : []), ...(cats.data?.expense ?? [])])].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <MoneyField label="Limite mensal" value={f.limit} onChange={(v) => setF({ ...f, limit: v })} autoFocus />
      </div>
    </Sheet>
  );
}
