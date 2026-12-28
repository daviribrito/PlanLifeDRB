import { CalendarClock, CheckCircle2, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { api, errorMessage } from '../api/client';
import { useAction } from '../api/hooks';
import type { Occurrence } from '../api/types';
import { shortDate } from '../lib/format';
import {
  LEVEL_LABEL,
  type QuizDraft,
  type QuizGrade,
  type QuizResponse,
  VERDICT_LABEL,
  answeredCount,
  clearQuiz,
  groupByLevel,
  loadQuiz,
  moveQuiz,
  retryReview,
  saveQuiz,
  scoreText,
} from '../lib/study-quiz';
import { Notice, Sheet } from './ui';

const VERDICT_TONE = { certa: 'green', parcial: 'amber', errada: 'red' } as const;
const topicOf = (title: string) => title.replace(/\s\(\d+\/\d+\)$/, '').trim();

/**
 * Perguntas da IA sobre o tema da sessão de estudo: 5 fáceis, 5 médias e 5 difíceis; a IA corrige,
 * aponta o que revisar e a sessão pode ser concluída ou passada para amanhã. Abre pela folha do
 * evento (sessão de estudo) e pela folha do plano.
 */
export function StudyQuizSheet({ occ, onClose, onBack }: { occ: Occurrence; onClose: () => void; onBack?: () => void }) {
  const [draft, setDraftState] = useState<QuizDraft | null>(() => loadQuiz(occ.eventId, occ.date));
  const [error, setError] = useState('');
  const setDraft = (d: QuizDraft | null) => {
    setDraftState(d);
    if (d) saveQuiz(occ.eventId, occ.date, d);
    else clearQuiz(occ.eventId, occ.date);
  };
  const where = { eventId: occ.eventId, date: occ.date };

  const generate = useAction(() => api<QuizResponse>('/ai/study-quiz', { method: 'POST', body: where }), {
    silentError: true,
    onSuccess: (r) => setDraft({ topic: r.topic, plan: r.plan, questions: r.questions, answers: {}, grade: null, model: r.model }),
  });

  const grade = useAction(
    (d: QuizDraft) =>
      api<QuizGrade>('/ai/study-quiz/grade', {
        method: 'POST',
        body: { ...where, topic: d.topic, questions: d.questions.map((q) => ({ ...q, answer: d.answers[q.id] ?? '' })) },
      }),
    { silentError: true },
  );

  const complete = useAction(() => api(`/routine/events/${occ.eventId}/occurrences/${occ.date}/complete`, { method: 'POST' }), {
    success: 'Sessão concluída',
    silentError: true,
    onSuccess: () => {
      clearQuiz(occ.eventId, occ.date);
      onClose();
    },
  });

  const postpone = useAction(() => api<Occurrence>(`/routine/events/${occ.eventId}/occurrences/${occ.date}/postpone`, { method: 'POST', body: {} }), {
    success: (o) => `Sessão passada para ${shortDate(o.date)}. As perguntas e respostas vão junto.`,
    silentError: true,
    onSuccess: (o) => {
      moveQuiz(where, { eventId: o.eventId, date: o.date });
      onClose();
    },
  });

  const busy = generate.isPending || grade.isPending || complete.isPending || postpone.isPending;
  const onError = (e: Error) => setError(errorMessage(e));
  const doGenerate = () => {
    setError('');
    generate.mutate(undefined, { onError });
  };
  const doComplete = () => {
    setError('');
    complete.mutate(undefined, { onError });
  };
  const doPostpone = () => {
    setError('');
    postpone.mutate(undefined, { onError });
  };

  function newQuestions() {
    if (draft && answeredCount(draft) > 0 && !window.confirm('Trocar as perguntas apaga as respostas que você já escreveu. Continuar?')) return;
    doGenerate();
  }

  function submit() {
    if (!draft) return;
    setError('');
    grade.mutate(draft, {
      onSuccess: (g) => setDraft({ ...draft, grade: g }),
      onError,
    });
  }

  const topic = draft?.topic || topicOf(occ.title);
  const g = draft?.grade ?? null;

  return (
    <Sheet
      wide
      title="Perguntas da IA"
      onClose={onClose}
      dismissible={!busy}
      stackedFooter
      footer={
        <>
          {onBack && (
            <button type="button" className="btn plain left" onClick={onBack} disabled={busy}>
              Voltar
            </button>
          )}
          {!occ.completed && (
            <>
              <button type="button" className={`btn${g && !g.approved ? ' primary' : ''}`} onClick={doPostpone} disabled={busy}>
                {postpone.isPending ? <span className="spinner" /> : <CalendarClock size={16} />} Deixar para amanhã
              </button>
              <button type="button" className={`btn${g?.approved ? ' primary' : ''}`} onClick={doComplete} disabled={busy}>
                {complete.isPending ? <span className="spinner" /> : <CheckCircle2 size={16} />} Concluir sessão
              </button>
            </>
          )}
          {draft && !g && (
            <button type="button" className="btn primary" onClick={submit} disabled={busy || answeredCount(draft) === 0}>
              {grade.isPending ? <span className="spinner" /> : 'Corrigir respostas'}
            </button>
          )}
        </>
      }
    >
      <div className="stack quiz">
        <section className="quiz-head" aria-label="Tema">
          <span className="footnote secondary">
            {shortDate(occ.date)}
            {draft?.plan && ` · ${draft.plan}`}
          </span>
          <h3 className="quiz-topic">{topic}</h3>
          {occ.completed && <p className="footnote secondary">Esta sessão já está concluída. As perguntas servem só para treinar.</p>}
        </section>

        {error && (
          <Notice tone="danger" icon={<TriangleAlert size={18} />} role="alert">
            {error}
          </Notice>
        )}

        {!draft ? (
          <section className="card quiz-intro">
            <p className="callout">
              A IA conectada cria <b>5 perguntas fáceis, 5 médias e 5 difíceis</b> sobre o tema desta sessão e depois corrige as suas respostas.
            </p>
            <p className="footnote secondary">Para passar: 11 de 15 certas e pelo menos 3 das 5 difíceis (parcial vale meia). Se preferir, conclua sem as perguntas ou passe a sessão para amanhã.</p>
            <button type="button" className="btn primary" onClick={doGenerate} disabled={busy}>
              {generate.isPending ? <span className="spinner" /> : <Sparkles size={16} />} {generate.isPending ? 'Criando as perguntas…' : 'Gerar perguntas'}
            </button>
            {generate.isPending && <p className="footnote secondary" aria-live="polite">Pode levar até um minuto.</p>}
          </section>
        ) : (
          <>
            {g && <QuizScoreCard g={g} />}
            {groupByLevel(draft.questions).map((grp) => (
              <section key={grp.level} className="quiz-level" aria-label={`Perguntas ${LEVEL_LABEL[grp.level].toLowerCase()}`}>
                <div className="section-title">
                  <h3>{LEVEL_LABEL[grp.level]}</h3>
                </div>
                <ol className="quiz-list">
                  {grp.items.map((q) => {
                    const r = g?.results.find((x) => x.id === q.id);
                    return (
                      <li key={q.id} className={`quiz-q${r ? ` ${r.verdict}` : ''}`}>
                        <div className="spread">
                          <span className="quiz-num num">{q.id}.</span>
                          <p className="grow quiz-text">{q.question}</p>
                          {r && <span className={`pill ${VERDICT_TONE[r.verdict]}`}>{VERDICT_LABEL[r.verdict]}</span>}
                        </div>
                        {g ? (
                          <>
                            <p className="quiz-answer">
                              <span className="footnote secondary">Sua resposta: </span>
                              {draft.answers[q.id]?.trim() || <i className="secondary">sem resposta</i>}
                            </p>
                            {r?.feedback && <p className="quiz-feedback">{r.feedback}</p>}
                            <details className="quiz-key">
                              <summary>Ver gabarito</summary>
                              <p>{q.answerKey}</p>
                            </details>
                          </>
                        ) : (
                          <textarea
                            aria-label={`Resposta da pergunta ${q.id}`}
                            rows={2}
                            maxLength={4000}
                            value={draft.answers[q.id] ?? ''}
                            onChange={(e) => setDraft({ ...draft, answers: { ...draft.answers, [q.id]: e.target.value } })}
                            disabled={grade.isPending}
                            placeholder="Sua resposta"
                          />
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
            <div className="hstack quiz-tools">
              {g && g.review.length > 0 && (
                <button type="button" className="btn sm" onClick={() => setDraft(retryReview(draft))} disabled={busy}>
                  <RotateCcw size={14} /> Responder de novo as que errei
                </button>
              )}
              <button type="button" className="btn plain sm" onClick={newQuestions} disabled={busy}>
                <Sparkles size={14} /> Novas perguntas
              </button>
              {!g && <span className="footnote secondary">{answeredCount(draft)} de {draft.questions.length} respondidas</span>}
            </div>
            {(g?.model ?? draft.model) && <p className="footnote secondary">{(g?.model ?? draft.model)!.note}</p>}
          </>
        )}
      </div>
    </Sheet>
  );
}

function QuizScoreCard({ g }: { g: QuizGrade }) {
  const review = g.review.length;
  return (
    <Notice
      tone={g.approved ? 'success' : 'warning'}
      icon={g.approved ? <CheckCircle2 size={18} /> : <TriangleAlert size={18} />}
      title={`${g.approved ? 'Passou' : 'Vale revisar'}: ${scoreText(g.score)} de ${g.total} · difíceis ${scoreText(g.hardScore)} de ${g.hardTotal}`}
    >
      {g.summary && <span>{g.summary}</span>}
      {review > 0 && (
        <span className="footnote">
          Revise {review === 1 ? 'a pergunta' : 'as perguntas'} {listIds(g.review)}.{' '}
          {g.approved ? 'Pode concluir a sessão.' : 'Dá para concluir assim mesmo ou deixar a sessão para amanhã e revisar antes.'}
        </span>
      )}
    </Notice>
  );
}

const listIds = (ids: number[]) => (ids.length === 1 ? String(ids[0]) : `${ids.slice(0, -1).join(', ')} e ${ids[ids.length - 1]}`);
