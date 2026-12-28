/**
 * Quiz de estudo com IA (sessão do plano de estudos): tipos, rótulos e o rascunho guardado no aparelho.
 *
 * A API não grava o quiz: as perguntas (com gabarito) e as respostas ficam no localStorage até a
 * sessão ser concluída. Assim dá para fechar a folha, voltar depois ou passar a sessão para amanhã
 * sem perder o que já foi respondido.
 */
import type { Occurrence } from '../api/types';

export type QuizLevel = 'facil' | 'media' | 'dificil';
export type Verdict = 'certa' | 'parcial' | 'errada';

export const QUIZ_LEVELS: QuizLevel[] = ['facil', 'media', 'dificil'];
export const LEVEL_LABEL: Record<QuizLevel, string> = { facil: 'Fáceis', media: 'Médias', dificil: 'Difíceis' };
export const VERDICT_LABEL: Record<Verdict, string> = { certa: 'Certa', parcial: 'Parcial', errada: 'Errada' };

export interface QuizQuestion {
  id: number;
  level: QuizLevel;
  question: string;
  answerKey: string;
}

export interface QuizModel {
  provider: string;
  providerName: string;
  model: string;
  note: string;
}

export interface QuizResponse {
  eventId: string;
  date: string;
  topic: string;
  plan: string | null;
  questions: QuizQuestion[];
  model: QuizModel;
}

export interface QuizGrade {
  results: { id: number; level: QuizLevel; verdict: Verdict; feedback: string }[];
  summary: string;
  score: number;
  total: number;
  hardScore: number;
  hardTotal: number;
  passScore: number;
  passHard: number;
  approved: boolean;
  /** Perguntas a revisar (erradas e parciais). */
  review: number[];
  model: QuizModel | null;
}

export interface QuizDraft {
  topic: string;
  plan: string | null;
  questions: QuizQuestion[];
  answers: Record<number, string>;
  grade: QuizGrade | null;
  model: QuizModel | null;
}

/** Sessões que ganham o botão das perguntas: tipo Estudo ou parte de um plano de estudos. */
export function canQuiz(o: Pick<Occurrence, 'kind' | 'planId'>, planKind?: string | null): boolean {
  return o.kind === 'study' || (!!o.planId && planKind === 'study');
}

export const quizKey = (eventId: string, date: string) => `plan.quiz.${eventId}.${date}`;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): Store | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

/** Lê o rascunho; qualquer coisa estranha vira "sem rascunho". */
export function loadQuiz(eventId: string, date: string, s: Store | null = store()): QuizDraft | null {
  try {
    const raw = s?.getItem(quizKey(eventId, date));
    if (!raw) return null;
    const d = JSON.parse(raw) as QuizDraft;
    if (!d || !Array.isArray(d.questions) || d.questions.length === 0 || typeof d.answers !== 'object' || d.answers === null) return null;
    return { topic: String(d.topic ?? ''), plan: d.plan ?? null, questions: d.questions, answers: d.answers, grade: d.grade ?? null, model: d.model ?? null };
  } catch {
    return null;
  }
}

export function saveQuiz(eventId: string, date: string, d: QuizDraft, s: Store | null = store()): void {
  try {
    s?.setItem(quizKey(eventId, date), JSON.stringify(d));
  } catch {
    // aparelho sem espaço ou modo privado: o quiz segue só na tela
  }
}

export function clearQuiz(eventId: string, date: string, s: Store | null = store()): void {
  try {
    s?.removeItem(quizKey(eventId, date));
  } catch {
    // nada a fazer
  }
}

/** A sessão foi para outro dia (e às vezes virou outro evento): o rascunho vai junto. */
export function moveQuiz(from: { eventId: string; date: string }, to: { eventId: string; date: string }, s: Store | null = store()): void {
  const d = loadQuiz(from.eventId, from.date, s);
  if (!d) return;
  saveQuiz(to.eventId, to.date, d, s);
  if (quizKey(from.eventId, from.date) !== quizKey(to.eventId, to.date)) clearQuiz(from.eventId, from.date, s);
}

export function groupByLevel(questions: QuizQuestion[]): { level: QuizLevel; items: QuizQuestion[] }[] {
  return QUIZ_LEVELS.map((level) => ({ level, items: questions.filter((q) => q.level === level) })).filter((g) => g.items.length > 0);
}

/** "Revisar e responder de novo": apaga só as respostas das perguntas a revisar e a correção. */
export function retryReview(d: QuizDraft): QuizDraft {
  const review = new Set(d.grade?.review ?? []);
  const answers: Record<number, string> = {};
  for (const [id, a] of Object.entries(d.answers)) if (!review.has(Number(id))) answers[Number(id)] = a;
  return { ...d, answers, grade: null };
}

export const answeredCount = (d: Pick<QuizDraft, 'questions' | 'answers'>) => d.questions.filter((q) => (d.answers[q.id] ?? '').trim() !== '').length;

/** Nota com meia pontuação: 10,5 em vez de 10.5. */
export const scoreText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
