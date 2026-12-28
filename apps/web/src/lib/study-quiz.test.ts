import { describe, expect, it } from 'vitest';
import { type QuizDraft, answeredCount, canQuiz, groupByLevel, loadQuiz, moveQuiz, quizKey, retryReview, saveQuiz, scoreText } from './study-quiz';

/** localStorage em memória para os testes. */
function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

const draft = (): QuizDraft => ({
  topic: 'Servidor SQL',
  plan: 'Banco de dados',
  questions: [
    { id: 1, level: 'facil', question: 'O que é SQL?', answerKey: 'Linguagem' },
    { id: 2, level: 'media', question: 'Como filtrar?', answerKey: 'WHERE' },
    { id: 3, level: 'dificil', question: 'Por que índice?', answerKey: 'Busca rápida' },
  ],
  answers: { 1: 'Linguagem de consulta', 2: 'ORDER BY', 3: '' },
  grade: {
    results: [],
    summary: '',
    score: 1,
    total: 3,
    hardScore: 0,
    hardTotal: 1,
    passScore: 3,
    passHard: 1,
    approved: false,
    review: [2, 3],
    model: null,
  },
  model: null,
});

describe('quiz de estudo no aparelho', () => {
  it('só sessões de estudo ganham o botão', () => {
    expect(canQuiz({ kind: 'study', planId: null })).toBe(true);
    expect(canQuiz({ kind: 'task', planId: 'p1' }, 'study')).toBe(true);
    expect(canQuiz({ kind: 'task', planId: 'p1' }, 'habit')).toBe(false);
    expect(canQuiz({ kind: 'event', planId: null })).toBe(false);
  });

  it('salva, lê e ignora rascunho estragado', () => {
    const s = memStore();
    expect(loadQuiz('e1', '2026-12-28', s)).toBeNull();
    saveQuiz('e1', '2026-12-28', draft(), s);
    expect(loadQuiz('e1', '2026-12-28', s)?.answers[1]).toBe('Linguagem de consulta');
    s.setItem(quizKey('e2', '2026-12-28'), '{oops');
    expect(loadQuiz('e2', '2026-12-28', s)).toBeNull();
    s.setItem(quizKey('e3', '2026-12-28'), JSON.stringify({ questions: [] }));
    expect(loadQuiz('e3', '2026-12-28', s)).toBeNull();
  });

  it('passar para amanhã leva o rascunho para a nova sessão', () => {
    const s = memStore();
    saveQuiz('e1', '2026-12-28', draft(), s);
    moveQuiz({ eventId: 'e1', date: '2026-12-28' }, { eventId: 'e9', date: '2026-12-29' }, s);
    expect(loadQuiz('e1', '2026-12-28', s)).toBeNull();
    expect(loadQuiz('e9', '2026-12-29', s)?.topic).toBe('Servidor SQL');
  });

  it('responder de novo apaga só as respostas a revisar e a correção', () => {
    const r = retryReview(draft());
    expect(r.grade).toBeNull();
    expect(r.answers).toEqual({ 1: 'Linguagem de consulta' });
    expect(answeredCount(draft())).toBe(2);
  });

  it('agrupa por nível na ordem fácil, média, difícil e escreve meia nota com vírgula', () => {
    expect(groupByLevel(draft().questions).map((g) => g.level)).toEqual(['facil', 'media', 'dificil']);
    expect(scoreText(10.5)).toBe('10,5');
    expect(scoreText(11)).toBe('11');
  });
});
