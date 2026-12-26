import { CalendarRange, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api/client';
import { useAction, useApi } from '../api/hooks';
import type { Occurrence, PlanDetail } from '../api/types';
import { diffDays, relativeDay, shortDate } from '../lib/format';
import { planProgressText, planSessionGroups } from '../lib/routine-calc';
import { canQuiz } from '../lib/study-quiz';
import { useFlag } from '../lib/useAppInfo';
import { StudyQuizSheet } from './StudyQuizSheet';
import { Bar, Check, Sheet, Skeleton } from './ui';

const PAGE = 8;
const COLOR = 'var(--c-recurring-ring)';

/**
 * Folha do plano de estudos: andamento, sessões para marcar como feitas (mesma rota da agenda) e edição de
 * nome e descrição. Abre ao tocar no plano em Rotina.
 */
export function PlanSheet({ planId, today, onClose, onDelete }: { planId: string; today: string; onClose: () => void; onDelete: () => void }) {
  const q = useApi<PlanDetail>(`/routine/plans/${planId}`);
  const [editing, setEditing] = useState(false);
  // Sessão aberta nas perguntas da IA (a folha do plano dá lugar à do quiz e volta ao fechar).
  const [quizFor, setQuizFor] = useState<Occurrence | null>(null);
  const aiOn = useFlag('assistente_ia');
  const plan = q.data;
  const onQuiz = aiOn && plan && canQuiz({ kind: 'study', planId: plan.id }, plan.kind) ? setQuizFor : undefined;

  if (quizFor) return <StudyQuizSheet occ={quizFor} onClose={() => setQuizFor(null)} onBack={() => setQuizFor(null)} />;

  return (
    <Sheet
      wide
      title={plan?.title ?? 'Plano de estudos'}
      onClose={onClose}
      footer={
        <>
          <button className="btn plain danger" onClick={onDelete} disabled={!plan}>
            <Trash2 size={16} /> Excluir plano
          </button>
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Fechar
          </button>
        </>
      }
    >
      {q.isError ? (
        <div className="card rt-error" role="alert">
          <span className="grow">Não deu para carregar o plano.</span>
          <button className="btn sm" onClick={() => void q.refetch()}>
            Tentar de novo
          </button>
        </div>
      ) : !plan ? (
        <div className="stack" aria-busy="true">
          <Skeleton h={72} r={16} />
          <Skeleton h={220} r={16} />
        </div>
      ) : (
        <div className="stack plan-sheet">
          <section className="plan-head" aria-label="Andamento">
            <div className="spread">
              <span className="footnote secondary">
                {shortDate(plan.startDate)} – {shortDate(plan.endDate)}
                {plan.source === 'ai' && ' · criado pelo assistente'}
              </span>
              <b className="num">{planProgressText(plan.stats.completedSessions, plan.stats.totalSessions)}</b>
            </div>
            <Bar value={plan.stats.progress} color={COLOR} />
            {editing ? (
              <PlanEditForm plan={plan} onDone={() => setEditing(false)} />
            ) : (
              <div className="spread plan-desc">
                <p className="secondary callout">{plan.description || 'Sem descrição.'}</p>
                <button className="btn plain sm" onClick={() => setEditing(true)}>
                  <Pencil size={14} /> Editar
                </button>
              </div>
            )}
          </section>
          <Sessions sessions={plan.sessions} today={today} onQuiz={onQuiz} />
        </div>
      )}
    </Sheet>
  );
}

function PlanEditForm({ plan, onDone }: { plan: PlanDetail; onDone: () => void }) {
  const [title, setTitle] = useState(plan.title);
  const [description, setDescription] = useState(plan.description ?? '');
  const changed = title.trim() !== plan.title || description.trim() !== (plan.description ?? '');
  const save = useAction(
    () => api(`/routine/plans/${plan.id}`, { method: 'PATCH', body: { title: title.trim(), description: description.trim() || null } }),
    { success: 'Plano atualizado', onSuccess: onDone },
  );
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && title.trim()) save.mutate(undefined);
      }}
    >
      <label className="field">
        <span>Nome do plano</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required />
      </label>
      <label className="field">
        <span>Descrição</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000} />
      </label>
      <p className="footnote secondary">Sessões com o nome antigo do plano passam a usar o novo nome na agenda.</p>
      <div className="hstack">
        <button type="button" className="btn" onClick={onDone}>
          Cancelar
        </button>
        <button type="submit" className="btn primary" disabled={!changed || !title.trim() || save.isPending}>
          {save.isPending ? <span className="spinner" /> : 'Salvar'}
        </button>
      </div>
    </form>
  );
}

type OnQuiz = ((s: Occurrence) => void) | undefined;

function Sessions({ sessions, today, onQuiz }: { sessions: Occurrence[]; today: string; onQuiz: OnQuiz }) {
  const g = planSessionGroups(sessions, today);
  const [showAll, setShowAll] = useState(false);
  const upcoming = showAll ? g.upcoming : g.upcoming.slice(0, PAGE);
  if (sessions.length === 0) return <p className="secondary callout">Este plano não tem sessões na agenda.</p>;
  return (
    <>
      {g.late.length > 0 && (
        <SessionGroup title="Atrasadas" hint="Sessões que já passaram e não foram marcadas." items={g.late} today={today} late onQuiz={onQuiz} />
      )}
      <SessionGroup title="Próximas" items={upcoming} today={today} empty="Nenhuma sessão pela frente: o plano chegou ao fim." onQuiz={onQuiz} />
      {g.upcoming.length > PAGE && (
        <button className="btn plain sm" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Mostrar menos' : `Ver todas as ${g.upcoming.length} próximas`}
        </button>
      )}
      {g.done.length > 0 && (
        <details className="plan-done">
          <summary>
            Feitas <span className="num secondary">({g.done.length})</span>
          </summary>
          <SessionGroup items={g.done} today={today} />
        </details>
      )}
    </>
  );
}

function SessionGroup({
  title,
  hint,
  items,
  today,
  late,
  empty,
  onQuiz,
}: {
  title?: string;
  hint?: string;
  items: Occurrence[];
  today: string;
  late?: boolean;
  empty?: string;
  onQuiz?: OnQuiz;
}) {
  return (
    <section className="plan-sessions" aria-label={title}>
      {title && (
        <div className="section-title">
          <h3>{title}</h3>
          {hint && <span className="footnote secondary">{hint}</span>}
        </div>
      )}
      {items.length === 0 ? (
        <p className="secondary callout">{empty}</p>
      ) : (
        <ul className="list">
          {items.map((s) => (
            <SessionRow key={`${s.eventId}|${s.date}`} s={s} today={today} late={late} onQuiz={onQuiz} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SessionRow({ s, today, late, onQuiz }: { s: Occurrence; today: string; late?: boolean; onQuiz?: OnQuiz }) {
  const toggle = useAction((on: boolean) => api(`/routine/events/${s.eventId}/occurrences/${s.date}/complete`, { method: on ? 'POST' : 'DELETE' }), {
    success: 'Andamento atualizado',
  });
  const near = Math.abs(diffDays(today, s.date)) <= 1;
  return (
    <li className={`row plan-session${s.completed ? ' done' : ''}${late ? ' late' : ''}`}>
      <Check on={s.completed} onChange={(on) => toggle.mutate(on)} color={COLOR} disabled={toggle.isPending} label={`${s.completed ? 'Desmarcar' : 'Marcar como feita'}: ${s.title}, ${shortDate(s.date)}`} />
      <span className="icon-tile sm" aria-hidden>
        <CalendarRange size={14} />
      </span>
      <span className="grow">
        <span className="title">{s.title}</span>
        <span className="meta">
          {near ? relativeDay(s.date, today) : shortDate(s.date)}
          {s.startTime && ` · ${s.startTime}${s.endTime ? `–${s.endTime}` : ''}`}
        </span>
      </span>
      {onQuiz && !s.completed && s.date <= today && (
        <button type="button" className="btn plain sm quiz-open" onClick={() => onQuiz(s)} aria-label={`Perguntas da IA: ${s.title}`}>
          <Sparkles size={14} /> Perguntas
        </button>
      )}
    </li>
  );
}
